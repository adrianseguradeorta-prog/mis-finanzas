const STORE = {
  apiUrl: 'cf_api_url', token: 'cf_api_token', cache: 'cf_cache_v1', queue: 'cf_queue_v1'
};

const state = {
  view: 'dashboard', month: monthKey(new Date()), movements: [], fixedExpenses: [],
  categories: [], subcategories: [], payments: [], statuses: [], dashboard: null
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const money = new Intl.NumberFormat('es-ES', {style:'currency', currency:'EUR'});
const shortDate = new Intl.DateTimeFormat('es-ES', {day:'2-digit', month:'short'});

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', init);
  window.addEventListener('online', () => { showToast('Conexión recuperada'); syncQueue(); });
  window.addEventListener('offline', updateConnectionBanner);
}

async function init() {
  registerServiceWorker();
  bindEvents();
  const today = new Date().toISOString().slice(0,10);
  $('#movementForm [name=date]').value = today;
  $('#fixedForm [name=startDate]').value = today;
  $('#dashboardMonth').value = state.month;
  $('#apiUrl').value = localStorage.getItem(STORE.apiUrl) || '';
  $('#apiToken').value = localStorage.getItem(STORE.token) || '';
  loadCachedData();
  updateQueueCount();
  updateConnectionBanner();
  if (isConfigured()) await refreshAll(); else navigate('settings');
}

function bindEvents() {
  $$('.nav-button').forEach(b => b.addEventListener('click', () => navigate(b.dataset.view)));
  $$('[data-go]').forEach(b => b.addEventListener('click', () => navigate(b.dataset.go)));
  $$('[data-close]').forEach(b => b.addEventListener('click', () => document.getElementById(b.dataset.close).close()));
  $('#syncButton').addEventListener('click', refreshAll);
  $('#dashboardMonth').addEventListener('change', e => { state.month = e.target.value; refreshAll(); });
  $('#previousMonth').addEventListener('click', () => changeMonth(-1));
  $('#nextMonth').addEventListener('click', () => changeMonth(1));
  $('#movementSearch').addEventListener('input', renderMovements);
  $('#movementTypeFilter').addEventListener('change', renderMovements);
  $('#addMovementButton').addEventListener('click', () => $('#movementDialog').showModal());
  $('#addFixedButton').addEventListener('click', () => $('#fixedDialog').showModal());
  $('#movementForm').addEventListener('submit', submitMovement);
  $('#fixedForm').addEventListener('submit', submitFixedExpense);
  $('#generateFixedButton').addEventListener('click', generateFixedExpenses);
  $('#saveConnection').addEventListener('click', saveConnection);
  $('#syncQueueButton').addEventListener('click', syncQueue);
  $('#exportCsvButton').addEventListener('click', exportCsv);
}

function navigate(view) {
  state.view = view;
  const titles = {dashboard:'Resumen', movements:'Movimientos', fixed:'Gastos fijos', settings:'Ajustes'};
  $('#pageTitle').textContent = titles[view];
  $$('.view').forEach(v => v.classList.toggle('active', v.id === `${view}View`));
  $$('.nav-button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  window.scrollTo({top:0, behavior:'smooth'});
}

function changeMonth(delta) {
  const [y,m] = state.month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  state.month = monthKey(d); $('#dashboardMonth').value = state.month; refreshAll();
}

function isConfigured() { return Boolean(localStorage.getItem(STORE.apiUrl) && localStorage.getItem(STORE.token)); }

async function saveConnection() {
  const url = $('#apiUrl').value.trim().replace(/\/+$/, '');
  const token = $('#apiToken').value.trim();
  if (!url || !token) return showStatus('Introduzca la URL y el token.', true);
  localStorage.setItem(STORE.apiUrl, url); localStorage.setItem(STORE.token, token);
  try {
    const result = await api('ping');
    showStatus(`Conectado: ${result.spreadsheetName}`, false);
    showToast('Conexión guardada');
    await refreshAll(); navigate('dashboard');
  } catch (error) { showStatus(error.message, true); }
}

async function refreshAll() {
  if (!isConfigured()) return;
  $('#syncButton').disabled = true;
  try {
    const data = await api('bootstrap', {month: state.month});
    Object.assign(state, data);
    state.month = data.month || state.month;
    localStorage.setItem(STORE.cache, JSON.stringify(data));
    populateForms(); renderAll();
    updateConnectionBanner();
    await syncQueue(false);
  } catch (error) {
    updateConnectionBanner(error.message);
    showToast('Se muestran los últimos datos guardados');
  } finally { $('#syncButton').disabled = false; }
}

function loadCachedData() {
  try {
    const cached = JSON.parse(localStorage.getItem(STORE.cache) || 'null');
    if (cached) { Object.assign(state, cached); populateForms(); renderAll(); }
  } catch (_) {}
}

function renderAll() { renderDashboard(); renderMovements(); renderFixed(); }

function renderDashboard() {
  const d = state.dashboard || {income:0, expense:0, freedom:0, creditCommitment:0, byCategory:{}};
  $('#kpiIncome').textContent = money.format(d.income || 0);
  $('#kpiExpense').textContent = money.format(d.expense || 0);
  $('#kpiFreedom').textContent = money.format(d.freedom || 0);
  $('#kpiFreedom').style.color = d.freedom < 0 ? 'var(--red)' : 'var(--green)';
  $('#kpiCredit').textContent = money.format(d.creditCommitment || 0);
  $('#expenseTotalLabel').textContent = money.format(d.expense || 0);
  renderCategoryChart(d.byCategory || {});
  renderMovementList($('#recentMovements'), state.movements.slice(0,5));
}

function renderCategoryChart(data) {
  const root = $('#categoryChart'); const entries = Object.entries(data).sort((a,b)=>b[1]-a[1]).slice(0,8);
  if (!entries.length) { root.className='bar-chart empty-state'; root.textContent='Sin datos para este mes.'; return; }
  const max = Math.max(...entries.map(x=>x[1]),1);
  root.className='bar-chart';
  root.innerHTML = entries.map(([name,value]) => `<div class="bar-row"><span>${escapeHtml(name)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(3,value/max*100)}%"></div></div><strong>${money.format(value)}</strong></div>`).join('');
}

function renderMovements() {
  const term = ($('#movementSearch')?.value || '').toLowerCase();
  const type = $('#movementTypeFilter')?.value || '';
  const list = state.movements.filter(m => (!type || m.type===type) && (!term || `${m.description} ${m.category} ${m.subcategory} ${m.account}`.toLowerCase().includes(term)));
  renderMovementList($('#movementsList'), list, true);
}

function renderMovementList(root, list, allowDelete=false) {
  if (!root) return;
  if (!list.length) { root.innerHTML='<div class="empty-state">No hay movimientos.</div>'; return; }
  root.innerHTML = list.map(m => {
    const sign=m.type==='Gasto' ? '-' : '+'; const cls=m.type==='Gasto'?'expense':'income';
    return `<div class="movement-item"><div class="movement-icon">${m.type==='Gasto'?'−':'+'}</div><div class="movement-main"><strong>${escapeHtml(m.description)}</strong><small>${escapeHtml(m.category)} · ${formatDate(m.operationDate)}${m.paymentMethod==='Tarjeta de crédito'?' · crédito':''}</small></div><div><div class="amount ${cls}">${sign}${money.format(m.amount)}</div>${allowDelete?`<button class="text-button" onclick="deleteMovement('${m.id}')">Eliminar</button>`:''}</div></div>`;
  }).join('');
}

function renderFixed() {
  const root=$('#fixedList'); if (!root) return;
  if (!state.fixedExpenses.length) { root.innerHTML='<div class="empty-state">No hay gastos fijos configurados.</div>'; return; }
  root.innerHTML=state.fixedExpenses.map(f=>`<div class="movement-item"><div class="movement-icon">⟳</div><div class="movement-main"><strong>${escapeHtml(f.description)}</strong><small>${escapeHtml(f.category)} · día ${f.chargeDay} · ${escapeHtml(f.durationType)}</small></div><div class="amount expense">${money.format(f.amount)}</div></div>`).join('');
}

function populateForms() {
  fillSelect('#movementForm [name=category]', state.categories);
  fillSelect('#movementForm [name=subcategory]', [''].concat(state.subcategories));
  fillSelect('#movementForm [name=paymentMethod]', state.payments);
  fillSelect('#movementForm [name=status]', state.statuses);
  fillSelect('#fixedForm [name=category]', state.categories.filter(c=>!['Nómina','Autónomo / Negocio','Inversiones','Alquileres','Reembolsos','Otros ingresos'].includes(c)));
  fillSelect('#fixedForm [name=subcategory]', [''].concat(state.subcategories));
  fillSelect('#fixedForm [name=paymentMethod]', state.payments);
}
function fillSelect(selector, values) { const el=$(selector); if(!el)return; el.innerHTML=values.map(v=>`<option value="${escapeHtml(v)}">${escapeHtml(v||'—')}</option>`).join(''); }

async function submitMovement(event) {
  event.preventDefault(); const form=new FormData(event.target);
  const payload=Object.fromEntries(form.entries()); payload.amount=Number(payload.amount);
  const optimistic={...payload,id:`local-${crypto.randomUUID()}`,operationDate:payload.date,imputationMonth:calculateImputation(payload.date,payload.paymentMethod),isFixed:false,createdAt:new Date().toISOString()};
  try {
    if (!navigator.onLine) throw new Error('offline');
    await api('addMovement',{payload:encodePayload(payload)});
    event.target.reset(); $('#movementDialog').close(); await refreshAll(); showToast('Movimiento guardado');
  } catch (error) {
    queueAction({action:'addMovement',payload}); state.movements.unshift(optimistic); renderAll(); event.target.reset(); $('#movementDialog').close(); showToast('Guardado sin conexión; se sincronizará después');
  }
}

async function submitFixedExpense(event) {
  event.preventDefault(); const payload=Object.fromEntries(new FormData(event.target).entries()); payload.amount=Number(payload.amount); payload.chargeDay=Number(payload.chargeDay); payload.numberOfMonths=payload.numberOfMonths?Number(payload.numberOfMonths):null;
  try { await api('saveFixedExpense',{payload:encodePayload(payload)}); event.target.reset(); $('#fixedDialog').close(); await refreshAll(); showToast('Gasto fijo guardado'); }
  catch(error){ showToast(error.message); }
}

async function generateFixedExpenses() {
  if (!confirm(`Se generarán los gastos fijos de ${state.month}. Los duplicados se omitirán.`)) return;
  try { const r=await api('generateFixedExpenses',{month:state.month}); await refreshAll(); showToast(`Creados: ${r.created}; omitidos: ${r.skipped}`); }
  catch(error){ showToast(error.message); }
}

async function deleteMovement(id) {
  if (!confirm('¿Eliminar este movimiento?')) return;
  try { await api('deleteMovement',{id}); await refreshAll(); showToast('Movimiento eliminado'); }
  catch(error){ showToast(error.message); }
}
if (typeof window !== 'undefined') window.deleteMovement = deleteMovement;

function queueAction(item) { const q=getQueue(); q.push({...item,queuedAt:new Date().toISOString()}); localStorage.setItem(STORE.queue,JSON.stringify(q)); updateQueueCount(); }
function getQueue(){ try{return JSON.parse(localStorage.getItem(STORE.queue)||'[]')}catch(_){return[]}}
async function syncQueue(showResult=true) {
  if (!isConfigured() || !navigator.onLine) return;
  const queue=getQueue(); if(!queue.length){if(showResult)showToast('No hay elementos pendientes');return}
  const remaining=[]; let sent=0;
  for(const item of queue){ try{ await api(item.action,{payload:encodePayload(item.payload)}); sent++; }catch(_){ remaining.push(item); } }
  localStorage.setItem(STORE.queue,JSON.stringify(remaining)); updateQueueCount();
  if(sent) await refreshAll(); if(showResult)showToast(`Sincronizados: ${sent}; pendientes: ${remaining.length}`);
}
function updateQueueCount(){ $('#queueCount').textContent=getQueue().length; }

function api(action, params={}) {
  const base=localStorage.getItem(STORE.apiUrl); const token=localStorage.getItem(STORE.token);
  if(!base||!token) return Promise.reject(new Error('La conexión no está configurada.'));
  return new Promise((resolve,reject)=>{
    const callback=`__cf_${Date.now()}_${Math.random().toString(36).slice(2)}`; const script=document.createElement('script');
    const timeout=setTimeout(()=>cleanup(new Error('Tiempo de espera agotado.')),20000);
    function cleanup(error,data){clearTimeout(timeout);delete window[callback];script.remove();error?reject(error):resolve(data)}
    window[callback]=(response)=>{ if(response&&response.ok)cleanup(null,response.data); else cleanup(new Error(response?.error||'Error del servidor.')); };
    const query=new URLSearchParams({action,token,callback,...params,ts:Date.now()}); script.src=`${base}?${query}`; script.onerror=()=>cleanup(new Error('No se pudo contactar con Apps Script.')); document.head.appendChild(script);
  });
}

function encodePayload(value){ return btoa(unescape(encodeURIComponent(JSON.stringify(value)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); }
function calculateImputation(dateString,method){ const d=new Date(`${dateString}T12:00:00`); if(method==='Tarjeta de crédito')d.setMonth(d.getMonth()+1); return monthKey(d); }
function monthKey(date){return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`}
function formatDate(value){ const d=new Date(value); return Number.isNaN(d.getTime())?'—':shortDate.format(d); }
function escapeHtml(v=''){ return String(v).replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#039;','"':'&quot;'}[c])); }
function showToast(message){ const t=$('#toast');t.textContent=message;t.classList.add('show');clearTimeout(showToast.timer);showToast.timer=setTimeout(()=>t.classList.remove('show'),2800); }
function showStatus(message,isError){ const el=$('#connectionStatus');el.textContent=message;el.style.color=isError?'var(--red)':'var(--green)'; }
function updateConnectionBanner(error='') { const b=$('#connectionBanner'); if(!navigator.onLine){b.textContent='Sin conexión. Puede registrar movimientos; quedarán pendientes de sincronizar.';b.classList.remove('hidden');return} if(error){b.textContent=error;b.classList.remove('hidden');return} b.classList.add('hidden'); }
function exportCsv(){ const headers=['ID','Fecha','Descripción','Tipo','Categoría','Subcategoría','Importe','Medio de pago','Mes imputación','Estado','Cuenta','Notas']; const rows=state.movements.map(m=>[m.id,m.operationDate,m.description,m.type,m.category,m.subcategory,m.amount,m.paymentMethod,m.imputationMonth,m.status,m.account,m.notes]); const csv=[headers,...rows].map(r=>r.map(csvCell).join(';')).join('\n'); const blob=new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}); const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`movimientos-${state.month}.csv`;a.click();URL.revokeObjectURL(a.href); }
function csvCell(v){ const s=String(v??''); return /[;"\n]/.test(s)?`"${s.replace(/"/g,'""')}"`:s; }
async function registerServiceWorker(){ if('serviceWorker'in navigator){try{await navigator.serviceWorker.register('./sw.js')}catch(_){}} }

if (typeof module !== 'undefined') {
  module.exports = { calculateImputation, monthKey, csvCell, encodePayload };
}
