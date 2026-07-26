const APP_VERSION = '3.3.0';
const STORE = {
  apiUrl: 'cf_api_url',
  token: 'cf_api_token',
  cache: 'cf_cache_v3',
  queue: 'cf_queue_v3'
};

const state = {
  view: 'dashboard',
  month: monthKey(new Date()),
  movements: [],
  movementTotal: 0,
  movementsTruncated: false,
  fixedExpenses: [],
  catalogEntries: [],
  categories: [],
  subcategories: [],
  payments: [],
  statuses: [],
  accounts: [],
  budgets: [],
  savingsGoals: [],
  dashboard: null,
  importCandidate: null,
  importSession: null
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const money = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const percent = new Intl.NumberFormat('es-ES', { style: 'percent', maximumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', init);
  window.addEventListener('online', async () => {
    showToast('Conexión recuperada');
    await syncQueue(false);
    await refreshAll();
  });
  window.addEventListener('offline', () => updateConnectionBanner());
}

async function init() {
  await registerServiceWorker();
  bindEvents();
  setInitialFormValues();
  loadCachedData();
  updateQueueCount();
  updateConnectionBanner();
  $('#appVersion').textContent = APP_VERSION;
  if (isConfigured()) {
    await syncQueue(false);
    await refreshAll();
  } else {
    navigate('settings');
  }
  const action = new URLSearchParams(location.search).get('action');
  if (action === 'new') openNewMovement();
}

function setInitialFormValues() {
  const today = localDateString(new Date());
  $('#movementForm [name=date]').value = today;
  const currentMonth = monthKey(new Date());
  const firstCurrentDay = `${currentMonth}-01`;
  $('#fixedForm [name=startDate]').value = today;
  $('#fixedForm [name=startDate]').min = firstCurrentDay;
  $('#fixedForm [name=applyFromMonth]').value = currentMonth;
  $('#fixedForm [name=applyFromMonth]').min = currentMonth;
  $('#deactivateForm [name=effectiveMonth]').value = currentMonth;
  $('#deactivateForm [name=effectiveMonth]').min = currentMonth;
  $('#savingsGoalForm [name=startDate]').value = today;
  $('#dashboardMonth').value = state.month;
  $('#movementMonthFilter').value = state.month;
  $('#apiUrl').value = localStorage.getItem(STORE.apiUrl) || '';
  $('#apiToken').value = localStorage.getItem(STORE.token) || '';
  updateDurationFields();
}

function bindEvents() {
  $$('.nav-button').forEach(button => button.addEventListener('click', () => navigate(button.dataset.view)));
  $$('[data-go]').forEach(button => button.addEventListener('click', () => navigate(button.dataset.go)));
  $$('[data-close]').forEach(button => button.addEventListener('click', () => closeDialog(button.dataset.close)));

  $('#syncButton').addEventListener('click', refreshAll);
  $('#dashboardMonth').addEventListener('change', event => {
    state.month = event.target.value || monthKey(new Date());
    $('#movementMonthFilter').value = state.month;
    refreshAll();
  });
  $('#previousMonth').addEventListener('click', () => changeMonth(-1));
  $('#nextMonth').addEventListener('click', () => changeMonth(1));

  $('#movementSearch').addEventListener('input', renderMovements);
  $('#movementMonthFilter').addEventListener('change', renderMovements);
  $('#movementTypeFilter').addEventListener('change', renderMovements);
  $('#movementStatusFilter').addEventListener('change', renderMovements);
  $('#clearMovementMonth').addEventListener('click', () => {
    $('#movementMonthFilter').value = '';
    renderMovements();
  });
  $('#movementsList').addEventListener('click', handleMovementListClick);
  $('#addMovementButton').addEventListener('click', openNewMovement);
  $('#movementForm').addEventListener('submit', submitMovement);
  $('#movementForm [name=type]').addEventListener('change', () => {
    updateMovementCategories();
    refreshMovementImputation();
  });
  $('#movementForm [name=category]').addEventListener('change', () => {
    updateMovementSubcategories();
    refreshMovementImputation();
  });
  $('#movementForm [name=date]').addEventListener('change', refreshMovementImputation);
  $('#movementForm [name=paymentMethod]').addEventListener('change', refreshMovementImputation);
  $('#autoImputation').addEventListener('change', () => refreshMovementImputation(true));

  $('#fixedList').addEventListener('click', handleFixedListClick);
  $('#showInactiveFixed').addEventListener('change', renderFixed);
  $('#addFixedButton').addEventListener('click', openNewFixedExpense);
  $('#fixedForm').addEventListener('submit', submitFixedExpense);
  $('#fixedForm [name=category]').addEventListener('change', updateFixedSubcategories);
  $('#fixedForm [name=durationType]').addEventListener('change', updateDurationFields);
  $('#generateFixedButton').addEventListener('click', generateFixedExpenses);
  $('#deactivateForm').addEventListener('submit', submitDeactivateFixedExpense);

  $('#budgetForm').addEventListener('submit', submitBudgets);
  $('#savingsGoalsList').addEventListener('click', handleSavingsGoalClick);
  $('#showCompletedGoals').addEventListener('change', renderSavingsGoals);
  $('#addSavingsGoalButton').addEventListener('click', openNewSavingsGoal);
  $('#savingsGoalForm').addEventListener('submit', submitSavingsGoal);
  $('#contributionForm').addEventListener('submit', submitSavingsContribution);
  $('#saveConnection').addEventListener('click', saveConnection);
  $('#syncQueueButton').addEventListener('click', () => syncQueue(true));
  $('#exportBackupButton').addEventListener('click', exportFullBackup);
  $('#driveBackupButton').addEventListener('click', createDriveBackup);
  $('#exportCsvButton').addEventListener('click', exportCsv);
  $('#importFile').addEventListener('change', previewImportFile);
  $('#mergeImportButton').addEventListener('click', () => startImport('merge'));
  $('#replaceImportButton').addEventListener('click', () => startImport('replace'));
  $('#applySalaryRuleButton').addEventListener('click', applySalaryRule);
  $('#clearLocalButton').addEventListener('click', clearLocalConfiguration);
}

function navigate(view) {
  state.view = view;
  const titles = {
    dashboard: 'Resumen',
    movements: 'Movimientos',
    fixed: 'Gastos fijos',
    budgets: 'Planificación',
    settings: 'Ajustes'
  };
  $('#pageTitle').textContent = titles[view] || 'Control financiero';
  $$('.view').forEach(section => section.classList.toggle('active', section.id === `${view}View`));
  $$('.nav-button').forEach(button => button.classList.toggle('active', button.dataset.view === view));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function changeMonth(delta) {
  const [year, month] = state.month.split('-').map(Number);
  const date = new Date(year, month - 1 + delta, 1);
  state.month = monthKey(date);
  $('#dashboardMonth').value = state.month;
  $('#movementMonthFilter').value = state.month;
  refreshAll();
}

function isConfigured() {
  return Boolean(localStorage.getItem(STORE.apiUrl) && localStorage.getItem(STORE.token));
}

async function saveConnection() {
  const url = $('#apiUrl').value.trim().replace(/\/+$/, '');
  const token = $('#apiToken').value.trim();
  if (!url || !token) return showStatus('Introduzca la URL y el token.', true);
  if (!/\/exec$/i.test(url)) return showStatus('La URL debe terminar exactamente en /exec.', true);
  localStorage.setItem(STORE.apiUrl, url);
  localStorage.setItem(STORE.token, token);
  try {
    const result = await api('ping', {}, 30000);
    if (compareVersions(result.version || '0.0.0', APP_VERSION) < 0) {
      showStatus(`Conectado, pero Apps Script es antiguo (${result.version || 'sin versión'}). Actualice WebAppBackend.gs.`, true);
      return;
    }
    showStatus(`Conectado: ${result.spreadsheetName} · backend ${result.version}`, false);
    showToast('Conexión guardada');
    await refreshAll();
    navigate('dashboard');
  } catch (error) {
    showStatus(error.message, true);
  }
}

async function refreshAll() {
  if (!isConfigured()) return;
  $('#syncButton').disabled = true;
  try {
    const data = await api('bootstrap', { month: state.month }, 45000);
    Object.assign(state, data);
    state.month = data.month || state.month;
    localStorage.setItem(STORE.cache, JSON.stringify(data));
    populateForms();
    renderAll();
    updateConnectionBanner();
  } catch (error) {
    updateConnectionBanner(error.message);
    showToast('Se muestran los últimos datos guardados');
  } finally {
    $('#syncButton').disabled = false;
  }
}

function loadCachedData() {
  try {
    const cached = JSON.parse(localStorage.getItem(STORE.cache) || 'null');
    if (cached) {
      Object.assign(state, cached);
      populateForms();
      renderAll();
    }
  } catch (_) {}
}

function renderAll() {
  renderDashboard();
  renderMovements();
  renderFixed();
  renderBudgets();
  renderSavingsGoals();
}

function renderDashboard() {
  const d = state.dashboard || {
    income: 0,
    expense: 0,
    freedom: 0,
    savingsRate: 0,
    creditCommitment: 0,
    byCategory: {},
    bySubcategory: {},
    budgetTotal: 0,
    budgetSpent: 0,
    budgetRemaining: 0
  };
  $('#kpiIncome').textContent = money.format(d.income || 0);
  $('#kpiExpense').textContent = money.format(d.expense || 0);
  $('#kpiFreedom').textContent = money.format(d.freedom || 0);
  $('#kpiFreedom').style.color = d.freedom < 0 ? 'var(--red)' : 'var(--green)';
  $('#kpiSavingsRate').textContent = d.income > 0 ? `Ahorro: ${percent.format((d.savingsRate || 0) / 100)}` : 'Sin ingresos en el mes';
  $('#kpiCredit').textContent = money.format(d.creditCommitment || 0);
  $('#expenseTotalLabel').textContent = money.format(d.expense || 0);
  $('#comparisonBalanceLabel').textContent = `Balance: ${money.format(d.freedom || 0)}`;
  $('#budgetTotal').textContent = money.format(d.budgetTotal || 0);
  $('#budgetSpent').textContent = money.format(d.budgetSpent || 0);
  $('#budgetRemaining').textContent = money.format(d.budgetRemaining || 0);
  $('#budgetRemaining').style.color = d.budgetRemaining < 0 ? 'var(--red)' : 'var(--green)';
  const ratio = d.budgetTotal > 0 ? (d.budgetSpent / d.budgetTotal) * 100 : 0;
  $('#budgetProgress').style.width = `${Math.min(Math.max(ratio, 0), 100)}%`;
  $('#budgetProgress').classList.toggle('over', ratio > 100);
  renderIncomeExpenseChart(d.income || 0, d.expense || 0);
  renderBarChart($('#categoryChart'), d.byCategory || {}, 'Sin gastos por categoría para este mes.');
  renderBarChart($('#subcategoryChart'), d.bySubcategory || {}, 'Sin gastos por subcategoría para este mes.');
  renderDashboardGoals();
  renderMovementList($('#recentMovements'), state.movements.slice(0, 5), false);
}

function renderIncomeExpenseChart(income, expense) {
  const root = $('#incomeExpenseChart');
  const max = Math.max(Number(income || 0), Number(expense || 0));
  if (!(max > 0)) {
    root.className = 'comparison-chart empty-state';
    root.textContent = 'Sin datos para este mes.';
    return;
  }
  root.className = 'comparison-chart';
  const rows = [
    ['Ingresos', income, 'income'],
    ['Gastos', expense, 'expense']
  ];
  root.innerHTML = rows.map(([label, value, cls]) => `
    <div class="comparison-row">
      <span>${label}</span>
      <div class="comparison-track"><div class="comparison-fill ${cls}" style="width:${Math.max(2, Number(value || 0) / max * 100)}%"></div></div>
      <strong>${money.format(Number(value || 0))}</strong>
    </div>`).join('');
}

function renderBarChart(root, data, emptyText) {
  if (!root) return;
  const entries = Object.entries(data || {}).sort((a, b) => b[1] - a[1]).slice(0, 10);
  if (!entries.length) {
    root.className = 'bar-chart empty-state';
    root.textContent = emptyText || 'Sin datos para este mes.';
    return;
  }
  const max = Math.max(...entries.map(item => Number(item[1]) || 0), 1);
  root.className = 'bar-chart';
  root.innerHTML = entries.map(([name, value]) => `
    <div class="bar-row">
      <span>${escapeHtml(name)}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.max(3, Number(value || 0) / max * 100)}%"></div></div>
      <strong>${money.format(Number(value || 0))}</strong>
    </div>`).join('');
}

function renderDashboardGoals() {
  const root = $('#dashboardGoals');
  const active = (state.savingsGoals || []).filter(goal => goal.active).slice(0, 4);
  if (!active.length) {
    root.innerHTML = '<div class="empty-state">Todavía no hay objetivos de ahorro activos.</div>';
    return;
  }
  root.innerHTML = active.map(goal => savingsGoalCardHtml(goal, false)).join('');
}

function renderMovements() {
  const term = ($('#movementSearch')?.value || '').trim().toLowerCase();
  const month = $('#movementMonthFilter')?.value || '';
  const type = $('#movementTypeFilter')?.value || '';
  const status = $('#movementStatusFilter')?.value || '';
  const list = state.movements.filter(movement => {
    const imputationMonth = String(movement.imputationMonth || '').slice(0, 7);
    const haystack = `${movement.description} ${movement.category} ${movement.subcategory} ${movement.account} ${movement.notes}`.toLowerCase();
    return (!month || imputationMonth === month) &&
      (!type || movement.type === type) &&
      (!status || movement.status === status) &&
      (!term || haystack.includes(term));
  });
  renderMovementList($('#movementsList'), list, true);
  const notice = $('#movementLoadNotice');
  if (state.movementsTruncated) {
    notice.textContent = `Se muestran los ${state.movements.length} movimientos más recientes de ${state.movementTotal}. La copia JSON y el CSV incluyen todos.`;
    notice.classList.remove('hidden');
  } else {
    notice.classList.add('hidden');
  }
}

function renderMovementList(root, list, allowActions) {
  if (!root) return;
  if (!list.length) {
    root.innerHTML = '<div class="empty-state">No hay movimientos con estos filtros.</div>';
    return;
  }
  root.innerHTML = list.map(movement => {
    const sign = movement.type === 'Gasto' ? '-' : '+';
    const cls = movement.type === 'Gasto' ? 'expense' : 'income';
    const fixedBadge = movement.isFixed ? '<span class="badge fixed">Fijo</span>' : '';
    const statusBadge = movement.status === 'Anulado' ? '<span class="badge inactive">Anulado</span>' : '';
    const deleteLabel = movement.isFixed ? 'Anular' : 'Eliminar';
    return `
      <div class="movement-item" data-id="${escapeHtml(movement.id)}">
        <div class="movement-icon">${movement.type === 'Gasto' ? '−' : '+'}</div>
        <div class="movement-main">
          <strong>${escapeHtml(movement.description)} ${fixedBadge} ${statusBadge}</strong>
          <small>${escapeHtml(movement.category)} · ${formatDate(movement.operationDate)} · imputado ${formatMonth(movement.imputationMonth)}</small>
          <small>${escapeHtml(movement.paymentMethod || '')}${movement.account ? ` · ${escapeHtml(movement.account)}` : ''}</small>
        </div>
        <div>
          <div class="amount ${cls}">${sign}${money.format(movement.amount)}</div>
          ${allowActions ? `<div class="item-actions"><button class="text-button" data-action="edit-movement">Editar</button><button class="text-button danger" data-action="delete-movement">${deleteLabel}</button></div>` : ''}
        </div>
      </div>`;
  }).join('');
}

function handleMovementListClick(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const item = button.closest('[data-id]');
  if (!item) return;
  if (button.dataset.action === 'edit-movement') openEditMovement(item.dataset.id);
  if (button.dataset.action === 'delete-movement') deleteMovement(item.dataset.id);
}

function openNewMovement() {
  const form = $('#movementForm');
  form.reset();
  form.elements.id.value = '';
  form.elements.date.value = localDateString(new Date());
  form.elements.type.value = 'Gasto';
  $('#movementDialogTitle').textContent = 'Nuevo movimiento';
  $('#movementSubmitButton').textContent = 'Guardar movimiento';
  $('#movementFixedNotice').classList.add('hidden');
  updateMovementCategories();
  setSelectValue(form.elements.paymentMethod, state.payments[0] || 'Tarjeta de débito');
  setSelectValue(form.elements.status, 'Pagado');
  $('#autoImputation').checked = true;
  refreshMovementImputation(true);
  $('#movementDialog').showModal();
}

function openEditMovement(id) {
  const movement = state.movements.find(item => item.id === id);
  if (!movement) return showToast('Movimiento no encontrado');
  const form = $('#movementForm');
  form.elements.id.value = movement.id;
  form.elements.date.value = movement.operationDate;
  form.elements.type.value = movement.type;
  updateMovementCategories(movement.category, movement.subcategory);
  form.elements.description.value = movement.description;
  form.elements.amount.value = movement.amount;
  setSelectValue(form.elements.paymentMethod, movement.paymentMethod);
  setSelectValue(form.elements.status, movement.status);
  form.elements.account.value = movement.account || '';
  form.elements.notes.value = movement.notes || '';
  const currentImputation = String(movement.imputationMonth || '').slice(0, 7);
  const automaticImputation = calculateImputation(movement.operationDate, movement.paymentMethod, movement.type, movement.category);
  form.elements.imputationMonth.value = currentImputation || automaticImputation;
  $('#autoImputation').checked = !currentImputation || currentImputation === automaticImputation;
  refreshMovementImputation(false);
  $('#movementDialogTitle').textContent = 'Modificar movimiento';
  $('#movementSubmitButton').textContent = 'Guardar cambios';
  $('#movementFixedNotice').classList.toggle('hidden', !movement.isFixed);
  $('#movementDialog').showModal();
}

async function submitMovement(event) {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.target).entries());
  payload.amount = Number(payload.amount);
  const isEdit = Boolean(payload.id);
  if (isEdit && !navigator.onLine) return showToast('Necesitas conexión para modificar movimientos.');
  try {
    if (!navigator.onLine) throw networkError('Sin conexión');
    await api(isEdit ? 'updateMovement' : 'addMovement', { payload: encodePayload(payload) });
    event.target.reset();
    closeDialog('movementDialog');
    await refreshAll();
    showToast(isEdit ? 'Movimiento actualizado' : 'Movimiento guardado');
  } catch (error) {
    if (!isEdit && (error.isNetwork || !navigator.onLine)) {
      queueAction({ action: 'addMovement', payload });
      const optimistic = {
        ...payload,
        id: `local-${crypto.randomUUID ? crypto.randomUUID() : Date.now()}`,
        operationDate: payload.date,
        imputationMonth: payload.imputationMonth || calculateImputation(payload.date, payload.paymentMethod, payload.type, payload.category),
        isFixed: false,
        createdAt: new Date().toISOString()
      };
      state.movements.unshift(optimistic);
      renderAll();
      event.target.reset();
      closeDialog('movementDialog');
      showToast('Guardado sin conexión; se sincronizará después');
    } else {
      showToast(error.message);
    }
  }
}

async function deleteMovement(id) {
  const movement = state.movements.find(item => item.id === id);
  if (!movement) return;
  const message = movement.isFixed
    ? 'Este cargo fijo se marcará como Anulado y no volverá a generarse. ¿Continuar?'
    : `¿Eliminar definitivamente “${movement.description}”?`;
  if (!confirm(message)) return;
  try {
    const result = await api('deleteMovement', { id });
    await refreshAll();
    showToast(result.annulled ? 'Cargo fijo anulado' : 'Movimiento eliminado');
  } catch (error) {
    showToast(error.message);
  }
}

function renderFixed() {
  const root = $('#fixedList');
  if (!root) return;
  const showInactive = $('#showInactiveFixed')?.checked;
  const list = state.fixedExpenses.filter(item => showInactive || item.active);
  if (!list.length) {
    root.innerHTML = '<div class="empty-state">No hay gastos fijos para mostrar.</div>';
    return;
  }
  root.innerHTML = list.map(fixed => {
    const status = fixed.active ? '' : '<span class="badge inactive">Dado de baja</span>';
    const end = fixed.endDate ? ` · termina ${formatDate(fixed.endDate)}` : '';
    return `
      <div class="movement-item" data-id="${escapeHtml(fixed.id)}">
        <div class="movement-icon ${fixed.active ? '' : 'inactive'}">⟳</div>
        <div class="movement-main">
          <strong>${escapeHtml(fixed.description)} ${status}</strong>
          <small>${escapeHtml(fixed.category)} · día ${fixed.chargeDay} · ${escapeHtml(fixed.durationType)}${end}</small>
          <small>Inicio ${formatDate(fixed.startDate)}${fixed.account ? ` · ${escapeHtml(fixed.account)}` : ''}</small>
        </div>
        <div>
          <div class="amount expense">${money.format(fixed.amount)}</div>
          <div class="item-actions">
            ${fixed.active ? `<button class="text-button" data-action="edit-fixed">Editar</button><button class="text-button danger" data-action="deactivate-fixed">Dar de baja</button>` : ''}
          </div>
        </div>
      </div>`;
  }).join('');
}

function handleFixedListClick(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const item = button.closest('[data-id]');
  if (!item) return;
  if (button.dataset.action === 'edit-fixed') openEditFixedExpense(item.dataset.id);
  if (button.dataset.action === 'deactivate-fixed') openDeactivateFixedExpense(item.dataset.id);
}

function openNewFixedExpense() {
  const form = $('#fixedForm');
  form.reset();
  form.elements.id.value = '';
  const currentMonth = monthKey(new Date());
  form.elements.startDate.disabled = false;
  form.elements.startDate.min = `${currentMonth}-01`;
  form.elements.startDate.value = localDateString(new Date());
  form.elements.durationType.value = 'Indefinido';
  form.elements.chargeDay.value = '1';
  form.elements.applyFromMonth.value = currentMonth;
  form.elements.applyFromMonth.min = currentMonth;
  $('#fixedDialogTitle').textContent = 'Nuevo gasto fijo';
  $('#fixedSubmitButton').textContent = 'Guardar gasto fijo';
  $('#applyFromField').classList.add('hidden');
  updateFixedCategories();
  setSelectValue(form.elements.paymentMethod, 'Domiciliación');
  updateDurationFields();
  $('#fixedDialog').showModal();
}

function openEditFixedExpense(id) {
  const fixed = state.fixedExpenses.find(item => item.id === id);
  if (!fixed) return showToast('Gasto fijo no encontrado');
  const form = $('#fixedForm');
  form.elements.id.value = fixed.id;
  form.elements.description.value = fixed.description;
  updateFixedCategories(fixed.category, fixed.subcategory);
  form.elements.amount.value = fixed.amount;
  setSelectValue(form.elements.paymentMethod, fixed.paymentMethod);
  form.elements.chargeDay.value = fixed.chargeDay;
  form.elements.startDate.value = fixed.startDate;
  form.elements.startDate.disabled = true;
  form.elements.durationType.value = fixed.durationType;
  form.elements.numberOfMonths.value = fixed.numberOfMonths ?? '';
  form.elements.endDate.value = fixed.endDate || '';
  form.elements.account.value = fixed.account || '';
  form.elements.notes.value = fixed.notes || '';
  const currentMonth = monthKey(new Date());
  form.elements.applyFromMonth.value = currentMonth;
  form.elements.applyFromMonth.min = currentMonth;
  $('#fixedDialogTitle').textContent = 'Modificar gasto fijo';
  $('#fixedSubmitButton').textContent = 'Guardar cambios';
  $('#applyFromField').classList.remove('hidden');
  updateDurationFields();
  $('#fixedDialog').showModal();
}

async function submitFixedExpense(event) {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.target).entries());
  payload.amount = Number(payload.amount);
  payload.chargeDay = Number(payload.chargeDay);
  payload.numberOfMonths = payload.numberOfMonths ? Number(payload.numberOfMonths) : null;
  const isEdit = Boolean(payload.id);
  const currentMonth = monthKey(new Date());
  if (!isEdit && String(payload.startDate || '').slice(0, 7) < currentMonth) return showToast('El gasto fijo no puede comenzar antes del mes actual.');
  if (isEdit && !isCurrentOrFutureMonth(payload.applyFromMonth)) return showToast('Los cambios solo pueden aplicarse desde el mes actual.');
  const confirmation = isEdit
    ? `Los cambios se aplicarán desde ${formatMonth(payload.applyFromMonth)}. Los meses anteriores no cambiarán. ¿Continuar?`
    : '';
  if (isEdit && !confirm(confirmation)) return;
  try {
    const result = await api(isEdit ? 'updateFixedExpense' : 'saveFixedExpense', { payload: encodePayload(payload) }, 45000);
    event.target.reset();
    closeDialog('fixedDialog');
    await refreshAll();
    if (isEdit) {
      showToast(`Actualizado. Cargos futuros modificados: ${result.futureUpdated}; eliminados: ${result.futureDeleted}`);
    } else {
      showToast('Gasto fijo guardado');
    }
  } catch (error) {
    showToast(error.message);
  }
}

function openDeactivateFixedExpense(id) {
  const fixed = state.fixedExpenses.find(item => item.id === id);
  if (!fixed) return;
  const form = $('#deactivateForm');
  form.reset();
  form.elements.id.value = fixed.id;
  const startMonth = String(fixed.startDate || '').slice(0, 7);
  const currentMonth = monthKey(new Date());
  const minimumMonth = startMonth > currentMonth ? startMonth : currentMonth;
  form.elements.effectiveMonth.min = minimumMonth;
  form.elements.effectiveMonth.value = minimumMonth;
  $('#deactivateDescription').textContent = `${fixed.description} · ${money.format(fixed.amount)} al mes`;
  $('#deactivateDialog').showModal();
}

async function submitDeactivateFixedExpense(event) {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.target).entries());
  if (!isCurrentOrFutureMonth(payload.effectiveMonth)) return showToast('La baja solo puede aplicarse desde el mes actual.');
  const message = `Se conservará todo lo anterior a ${formatMonth(payload.effectiveMonth)} y se eliminarán los cargos generados desde ese mes en adelante. ¿Confirmar?`;
  if (!confirm(message)) return;
  try {
    const result = await api('deactivateFixedExpense', { payload: encodePayload(payload) }, 45000);
    closeDialog('deactivateDialog');
    await refreshAll();
    showToast(`Gasto dado de baja. Cargos futuros eliminados: ${result.deletedFutureMovements}. Copia: ${result.safetyBackup}`);
  } catch (error) {
    showToast(error.message);
  }
}

async function generateFixedExpenses() {
  if (!isCurrentOrFutureMonth(state.month)) return showToast('Solo se pueden generar gastos fijos desde el mes actual.');
  if (!confirm(`Se generarán los gastos fijos de ${formatMonth(state.month)}. Los duplicados y cargos anulados se omitirán.`)) return;
  try {
    const result = await api('generateFixedExpenses', { month: state.month }, 45000);
    await refreshAll();
    showToast(`Creados: ${result.created}; omitidos: ${result.skipped}`);
  } catch (error) {
    showToast(error.message);
  }
}

function renderBudgets() {
  const root = $('#budgetList');
  if (!root) return;
  const budgets = [...state.budgets].sort((a, b) => a.category.localeCompare(b.category, 'es'));
  if (!budgets.length) {
    root.innerHTML = '<div class="empty-state">No hay categorías de gasto configuradas.</div>';
    return;
  }
  root.innerHTML = budgets.map(item => `
    <div class="budget-row">
      <label for="budget-${slug(item.category)}">${escapeHtml(item.category)}</label>
      <input id="budget-${slug(item.category)}" name="budget" data-category="${escapeHtml(item.category)}" type="number" min="0" step="0.01" inputmode="decimal" value="${Number(item.amount || 0)}">
    </div>`).join('');
}

async function submitBudgets(event) {
  event.preventDefault();
  const budgets = $$('#budgetList input[data-category]').map(input => ({
    category: input.dataset.category,
    amount: Number(input.value || 0)
  }));
  try {
    const result = await api('saveBudgets', { payload: encodePayload({ budgets }) }, 45000);
    await refreshAll();
    showToast(`Presupuestos actualizados: ${result.updated}`);
  } catch (error) {
    showToast(error.message);
  }
}

function renderSavingsGoals() {
  const root = $('#savingsGoalsList');
  if (!root) return;
  const showCompleted = $('#showCompletedGoals')?.checked;
  const goals = (state.savingsGoals || []).filter(goal => showCompleted || goal.active);
  if (!goals.length) {
    root.innerHTML = '<div class="empty-state">No hay objetivos de ahorro para mostrar.</div>';
    return;
  }
  root.innerHTML = goals.map(goal => savingsGoalCardHtml(goal, true)).join('');
}

function savingsGoalCardHtml(goal, allowActions) {
  const progress = goalProgressPercent(goal.savedAmount, goal.targetAmount);
  const remaining = Math.max(Number(goal.targetAmount || 0) - Number(goal.savedAmount || 0), 0);
  const completedBadge = goal.active ? '' : '<span class="badge completed">Completado</span>';
  const targetDate = goal.targetDate ? `Fecha objetivo: ${formatDate(goal.targetDate)}` : 'Sin fecha límite';
  const actions = !allowActions ? '' : `
    <div class="goal-actions">
      ${goal.active ? `<button class="text-button" data-action="contribute-goal">Aportar</button><button class="text-button" data-action="edit-goal">Editar</button><button class="text-button" data-action="complete-goal">Completar</button>` : `<button class="text-button" data-action="reopen-goal">Reabrir</button>`}
    </div>`;
  return `
    <div class="goal-card ${goal.active ? '' : 'completed'} ${allowActions ? '' : 'compact-goal'}" data-id="${escapeHtml(goal.id)}">
      <div class="goal-header">
        <div><strong>${escapeHtml(goal.name)} ${completedBadge}</strong><small>${escapeHtml(goal.account || targetDate)}</small></div>
        <div class="goal-amount">${money.format(goal.savedAmount || 0)}<small> de ${money.format(goal.targetAmount || 0)}</small></div>
      </div>
      <div class="progress-track"><div class="progress-fill" style="width:${Math.min(progress, 100)}%"></div></div>
      <div class="goal-meta"><span>${percent.format(Math.min(progress, 100) / 100)} completado</span><span>Faltan ${money.format(remaining)} · ${targetDate}</span></div>
      ${actions}
    </div>`;
}

function handleSavingsGoalClick(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const item = button.closest('[data-id]');
  if (!item) return;
  const id = item.dataset.id;
  if (button.dataset.action === 'edit-goal') openEditSavingsGoal(id);
  if (button.dataset.action === 'contribute-goal') openSavingsContribution(id);
  if (button.dataset.action === 'complete-goal') setSavingsGoalStatus(id, false);
  if (button.dataset.action === 'reopen-goal') setSavingsGoalStatus(id, true);
}

function openNewSavingsGoal() {
  const form = $('#savingsGoalForm');
  form.reset();
  form.elements.id.value = '';
  form.elements.savedAmount.value = '0';
  form.elements.startDate.value = localDateString(new Date());
  $('#savingsGoalDialogTitle').textContent = 'Nuevo objetivo de ahorro';
  $('#savingsGoalSubmitButton').textContent = 'Guardar objetivo';
  $('#savingsGoalDialog').showModal();
}

function openEditSavingsGoal(id) {
  const goal = (state.savingsGoals || []).find(item => item.id === id);
  if (!goal) return showToast('Objetivo no encontrado');
  const form = $('#savingsGoalForm');
  form.elements.id.value = goal.id;
  form.elements.name.value = goal.name;
  form.elements.targetAmount.value = goal.targetAmount;
  form.elements.savedAmount.value = goal.savedAmount;
  form.elements.startDate.value = goal.startDate;
  form.elements.targetDate.value = goal.targetDate || '';
  form.elements.account.value = goal.account || '';
  form.elements.notes.value = goal.notes || '';
  $('#savingsGoalDialogTitle').textContent = 'Modificar objetivo de ahorro';
  $('#savingsGoalSubmitButton').textContent = 'Guardar cambios';
  $('#savingsGoalDialog').showModal();
}

async function submitSavingsGoal(event) {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.target).entries());
  payload.targetAmount = Number(payload.targetAmount);
  payload.savedAmount = Number(payload.savedAmount || 0);
  const isEdit = Boolean(payload.id);
  try {
    await api(isEdit ? 'updateSavingsGoal' : 'saveSavingsGoal', { payload: encodePayload(payload) }, 45000);
    closeDialog('savingsGoalDialog');
    await refreshAll();
    showToast(isEdit ? 'Objetivo actualizado' : 'Objetivo creado');
  } catch (error) {
    showToast(error.message);
  }
}

function openSavingsContribution(id) {
  const goal = (state.savingsGoals || []).find(item => item.id === id);
  if (!goal) return showToast('Objetivo no encontrado');
  const form = $('#contributionForm');
  form.reset();
  form.elements.id.value = goal.id;
  $('#contributionDescription').textContent = `${goal.name}: ${money.format(goal.savedAmount)} de ${money.format(goal.targetAmount)}`;
  $('#contributionDialog').showModal();
}

async function submitSavingsContribution(event) {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.target).entries());
  payload.amount = Number(payload.amount);
  try {
    const result = await api('addSavingsContribution', { payload: encodePayload(payload) }, 45000);
    closeDialog('contributionDialog');
    await refreshAll();
    showToast(result.reachedTarget ? 'Aportación guardada. El objetivo ya ha alcanzado su importe.' : 'Aportación guardada');
  } catch (error) {
    showToast(error.message);
  }
}

async function setSavingsGoalStatus(id, active) {
  const goal = (state.savingsGoals || []).find(item => item.id === id);
  if (!goal) return;
  const message = active
    ? `¿Reabrir el objetivo “${goal.name}”?`
    : `¿Marcar “${goal.name}” como completado? El objetivo se conservará en el historial.`;
  if (!confirm(message)) return;
  try {
    await api('setSavingsGoalStatus', { payload: encodePayload({ id, active }) }, 45000);
    await refreshAll();
    showToast(active ? 'Objetivo reabierto' : 'Objetivo completado');
  } catch (error) {
    showToast(error.message);
  }
}

function populateForms() {
  fillSelect('#movementStatusFilter', [''].concat(state.statuses), 'Todos los estados');
  fillSelect('#movementForm [name=paymentMethod]', state.payments);
  fillSelect('#movementForm [name=status]', state.statuses);
  fillSelect('#fixedForm [name=paymentMethod]', state.payments);
  updateMovementCategories();
  updateFixedCategories();
  $('#accountOptions').innerHTML = state.accounts.map(account => `<option value="${escapeHtml(account)}"></option>`).join('');
}

function catalogCategories(type) {
  return unique(state.catalogEntries.filter(item => item.type === type).map(item => item.category));
}

function catalogSubcategories(type, category) {
  return unique(state.catalogEntries
    .filter(item => item.type === type && item.category === category)
    .map(item => item.subcategory));
}

function updateMovementCategories(selectedCategory, selectedSubcategory) {
  const form = $('#movementForm');
  if (!form) return;
  const type = form.elements.type.value || 'Gasto';
  const currentCategory = selectedCategory ?? form.elements.category.value;
  fillSelectElement(form.elements.category, catalogCategories(type), null, currentCategory);
  updateMovementSubcategories(selectedSubcategory);
}

function updateMovementSubcategories(selectedSubcategory) {
  const form = $('#movementForm');
  if (!form) return;
  const type = form.elements.type.value || 'Gasto';
  const category = form.elements.category.value;
  const current = selectedSubcategory ?? form.elements.subcategory.value;
  fillSelectElement(form.elements.subcategory, [''].concat(catalogSubcategories(type, category)), '—', current);
}

function refreshMovementImputation(force = false) {
  const form = $('#movementForm');
  if (!form) return;
  const auto = $('#autoImputation');
  const field = form.elements.imputationMonth;
  if (!field || !auto) return;
  field.readOnly = auto.checked;
  const automatic = calculateImputation(
    form.elements.date.value,
    form.elements.paymentMethod.value,
    form.elements.type.value,
    form.elements.category.value
  );
  if ((auto.checked || force) && automatic) field.value = automatic;
  const payroll = isPayrollCategory(form.elements.type.value, form.elements.category.value);
  const credit = form.elements.paymentMethod.value === 'Tarjeta de crédito';
  const help = $('#imputationRuleHelp');
  if (help) {
    help.textContent = payroll
      ? 'Nómina a mes vencido: se asigna automáticamente al mes siguiente.'
      : credit
        ? 'La tarjeta de crédito se asigna automáticamente al mes siguiente.'
        : 'Normalmente coincide con el mes de la fecha. Desactive el cálculo automático para cambiarlo.';
  }
}

function updateFixedCategories(selectedCategory, selectedSubcategory) {
  const form = $('#fixedForm');
  if (!form) return;
  const currentCategory = selectedCategory ?? form.elements.category.value;
  fillSelectElement(form.elements.category, catalogCategories('Gasto'), null, currentCategory);
  updateFixedSubcategories(selectedSubcategory);
}

function updateFixedSubcategories(selectedSubcategory) {
  const form = $('#fixedForm');
  if (!form) return;
  const category = form.elements.category.value;
  const current = selectedSubcategory ?? form.elements.subcategory.value;
  fillSelectElement(form.elements.subcategory, [''].concat(catalogSubcategories('Gasto', category)), '—', current);
}

function updateDurationFields() {
  const duration = $('#fixedForm [name=durationType]')?.value || 'Indefinido';
  $('#numberOfMonthsField').classList.toggle('hidden', duration !== 'Nº de meses');
  $('#endDateField').classList.toggle('hidden', duration !== 'Hasta fecha');
  $('#fixedForm [name=numberOfMonths]').required = duration === 'Nº de meses';
  $('#fixedForm [name=endDate]').required = duration === 'Hasta fecha';
}

function fillSelect(selector, values, placeholder) {
  const element = $(selector);
  if (!element) return;
  fillSelectElement(element, values, placeholder, element.value);
}

function fillSelectElement(element, values, placeholder, selected) {
  const normalized = [];
  const seen = new Set();
  values.map(value => String(value ?? '').trim()).forEach(value => {
    if (!seen.has(value)) {
      seen.add(value);
      normalized.push(value);
    }
  });
  element.innerHTML = normalized.map(value => `<option value="${escapeHtml(value)}">${escapeHtml(value || placeholder || '—')}</option>`).join('');
  if (selected != null && normalized.includes(String(selected))) element.value = String(selected);
}

function setSelectValue(select, value) {
  if (!select) return;
  if (![...select.options].some(option => option.value === String(value))) {
    const option = document.createElement('option');
    option.value = String(value || '');
    option.textContent = String(value || '—');
    select.appendChild(option);
  }
  select.value = String(value || '');
}

function queueAction(item) {
  const queue = getQueue();
  queue.push({ ...item, queuedAt: new Date().toISOString() });
  localStorage.setItem(STORE.queue, JSON.stringify(queue));
  updateQueueCount();
}

function getQueue() {
  try {
    return JSON.parse(localStorage.getItem(STORE.queue) || '[]');
  } catch (_) {
    return [];
  }
}

async function syncQueue(showResult = true) {
  if (!isConfigured() || !navigator.onLine) return;
  const queue = getQueue();
  if (!queue.length) {
    if (showResult) showToast('No hay elementos pendientes');
    return;
  }
  const remaining = [];
  let sent = 0;
  for (const item of queue) {
    try {
      await api(item.action, { payload: encodePayload(item.payload) });
      sent++;
    } catch (error) {
      remaining.push(item);
    }
  }
  localStorage.setItem(STORE.queue, JSON.stringify(remaining));
  updateQueueCount();
  if (showResult) showToast(`Sincronizados: ${sent}; pendientes: ${remaining.length}`);
}

function updateQueueCount() {
  $('#queueCount').textContent = getQueue().length;
}

async function exportFullBackup() {
  try {
    showToast('Preparando copia completa…');
    const result = await api('exportDatabase', {}, 90000);
    const text = JSON.stringify(result.backup, null, 2);
    await shareOrDownload(text, result.filename, 'application/json', 'Copia completa de Control Financiero');
    showToast(`Copia preparada: ${result.counts.movements} movimientos`);
  } catch (error) {
    showToast(error.message);
  }
}

async function createDriveBackup() {
  try {
    showToast('Guardando copia en Drive…');
    const result = await api('createDriveBackup', {}, 90000);
    showToast(`Copia guardada: ${result.filename}`);
    if (result.url && confirm('La copia se guardó en Google Drive. ¿Abrirla ahora?')) window.open(result.url, '_blank', 'noopener');
  } catch (error) {
    showToast(error.message);
  }
}

async function exportCsv() {
  try {
    showToast('Preparando CSV completo…');
    const result = await api('exportDatabase', {}, 90000);
    const movements = result.backup.data.movements || [];
    const headers = ['ID', 'Fecha', 'Descripción', 'Tipo', 'Categoría', 'Subcategoría', 'Importe', 'Medio de pago', 'Mes imputación', 'Gasto fijo', 'ID gasto fijo', 'Estado', 'Cuenta', 'Fecha registro', 'Notas', 'Clave generación'];
    const rows = movements.map(m => [m.id, m.operationDate, m.description, m.type, m.category, m.subcategory, m.amount, m.paymentMethod, m.imputationMonth, m.isFixed ? 'Sí' : 'No', m.fixedExpenseID, m.status, m.account, m.createdAt, m.notes, m.generationKey]);
    const csv = [headers, ...rows].map(row => row.map(csvCell).join(';')).join('\n');
    await shareOrDownload('\ufeff' + csv, `movimientos-completos-${localDateString(new Date())}.csv`, 'text/csv;charset=utf-8', 'Movimientos de Control Financiero');
  } catch (error) {
    showToast(error.message);
  }
}

async function previewImportFile(event) {
  resetImportPreview();
  const file = event.target.files?.[0];
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) return showToast('La copia supera el límite de 10 MB.');
  try {
    const text = await file.text();
    const backup = JSON.parse(text);
    validateBackupClient(backup);
    const counts = backupCountsClient(backup);
    state.importCandidate = { file, text, backup, counts };
    $('#importPreview').innerHTML = `
      <strong>Copia válida</strong>
      <ul>
        <li>${counts.movements} movimientos (ingresos y gastos)</li>
        <li>${counts.fixedExpenses} gastos fijos</li>
        <li>${counts.catalogEntries} entradas de categorías</li>
        <li>${counts.budgets} presupuestos</li>
        <li>${counts.savingsGoals} objetivos de ahorro</li>
      </ul>
      <small>Creada: ${escapeHtml(formatDateTime(backup.exportedAt))} · versión ${escapeHtml(String(backup.appVersion || 'desconocida'))}</small>`;
    $('#importPreview').classList.remove('hidden');
    $('#importActions').classList.remove('hidden');
  } catch (error) {
    state.importCandidate = null;
    $('#importPreview').textContent = `Archivo no válido: ${error.message}`;
    $('#importPreview').classList.remove('hidden');
    $('#importActions').classList.add('hidden');
  }
}

async function startImport(mode) {
  if (!state.importCandidate) return showToast('Seleccione primero una copia JSON.');
  const counts = state.importCandidate.counts;
  const warning = mode === 'replace'
    ? `REEMPLAZAR eliminará la base actual y restaurará ${counts.movements} movimientos, ${counts.fixedExpenses} gastos fijos y ${counts.savingsGoals} objetivos de ahorro. Se creará antes una copia automática en Drive. ¿Continuar?`
    : `COMBINAR añadirá ${counts.movements} movimientos, ${counts.fixedExpenses} gastos fijos y ${counts.savingsGoals} objetivos que todavía no existan. No borra ni modifica registros actuales y omite IDs duplicados. ¿Continuar?`;
  if (!confirm(warning)) return;

  const mergeButton = $('#mergeImportButton');
  const replaceButton = $('#replaceImportButton');
  mergeButton.disabled = true;
  replaceButton.disabled = true;
  try {
    setImportProgress(mode === 'replace'
      ? 'Preparando copia de seguridad e iniciando la restauración…'
      : 'Enviando la base y comprobando los registros existentes…');
    const checksum = await sha256HexBrowser(state.importCandidate.text);
    const result = await postImportDatabase({
      mode,
      checksum,
      payload: base64UrlEncodeText(state.importCandidate.text),
      onProgress: status => {
        if (status.state === 'waiting') setImportProgress('Archivo enviado. Esperando a que Apps Script inicie la importación…');
        if (status.state === 'processing') {
          const seconds = Math.max(1, Math.round((Date.now() - status.startedAtMs) / 1000));
          setImportProgress(`Importación en curso en Google Sheets… ${seconds} s. No cierre esta pantalla.`);
        }
      }
    });
    const backupText = result.automaticBackup?.filename
      ? ` Copia previa: ${result.automaticBackup.filename}.`
      : '';
    setImportProgress(`Importación terminada. Movimientos añadidos: ${result.movementsAdded}; omitidos por duplicado: ${result.movementsSkipped || 0}; gastos fijos añadidos: ${result.fixedAdded}; objetivos añadidos: ${result.goalsAdded || 0}.${backupText}`);
    showToast('Importación terminada correctamente');
    $('#importFile').value = '';
    state.importCandidate = null;
    $('#importActions').classList.add('hidden');
    await refreshAll();
  } catch (error) {
    setImportProgress(`Error: ${error.message}`, true);
    showToast(error.message);
  } finally {
    mergeButton.disabled = false;
    replaceButton.disabled = false;
  }
}

function postImportDatabase({ mode, checksum, payload, onProgress }) {
  const base = localStorage.getItem(STORE.apiUrl);
  const token = localStorage.getItem(STORE.token);
  if (!base || !token) return Promise.reject(new Error('La conexión no está configurada.'));
  return new Promise((resolve, reject) => {
    const requestId = `import-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const frameName = `cf_import_frame_${Date.now()}`;
    const iframe = document.createElement('iframe');
    iframe.name = frameName;
    iframe.hidden = true;
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = base;
    form.target = frameName;
    form.hidden = true;
    const fields = {
      action: 'importDatabase',
      token,
      requestId,
      callbackOrigin: location.origin,
      mode,
      checksum,
      payload
    };
    Object.entries(fields).forEach(([name, value]) => {
      const input = document.createElement('textarea');
      input.name = name;
      input.value = String(value ?? '');
      form.appendChild(input);
    });

    const startedAtMs = Date.now();
    let finished = false;
    let pollTimer = null;
    let consecutivePollErrors = 0;
    const timeout = setTimeout(() => finish(networkError('La importación sigue sin responder después de 10 minutos. Puede haber terminado en Google Sheets; sincronice y compruebe los movimientos antes de repetirla.')), 600000);

    function onMessage(event) {
      const message = event.data;
      if (!message || message.source !== 'cf-import' || message.requestId !== requestId) return;
      if (message.ok) finish(null, message.data);
      else finish(new Error(message.error || 'Error durante la importación.'));
    }

    async function pollStatus() {
      if (finished) return;
      try {
        const status = await api('importStatus', { requestId }, 20000);
        consecutivePollErrors = 0;
        const enriched = { ...status, startedAtMs };
        if (typeof onProgress === 'function') onProgress(enriched);
        if (status.state === 'done') return finish(null, status.data);
        if (status.state === 'error') return finish(new Error(status.error || 'Error durante la importación.'));
      } catch (_) {
        consecutivePollErrors += 1;
        if (consecutivePollErrors >= 5 && typeof onProgress === 'function') {
          onProgress({ state: 'waiting', startedAtMs });
        }
      }
      pollTimer = setTimeout(pollStatus, 2500);
    }

    function finish(error, data) {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      if (pollTimer) clearTimeout(pollTimer);
      window.removeEventListener('message', onMessage);
      form.remove();
      iframe.remove();
      api('clearImportStatus', { requestId }, 10000).catch(() => {});
      error ? reject(error) : resolve(data);
    }

    window.addEventListener('message', onMessage);
    document.body.append(iframe, form);
    form.submit();
    if (typeof onProgress === 'function') onProgress({ state: 'waiting', startedAtMs });
    pollTimer = setTimeout(pollStatus, 1500);
  });
}

function resetImportPreview() {
  state.importCandidate = null;
  $('#importPreview').classList.add('hidden');
  $('#importActions').classList.add('hidden');
  $('#importProgress').classList.add('hidden');
}

function setImportProgress(message, isError = false) {
  const element = $('#importProgress');
  element.textContent = message;
  element.classList.remove('hidden', 'success', 'error');
  element.classList.add(isError ? 'error' : 'success');
}

function validateBackupClient(backup) {
  if (!backup || backup.schema !== 'control-financiero-backup') throw new Error('No es una copia de Control Financiero.');
  if (!backup.data || !Array.isArray(backup.data.movements) || !Array.isArray(backup.data.fixedExpenses)) throw new Error('La copia está incompleta.');
  if (Number(backup.backupVersion || 0) < 1 || Number(backup.backupVersion) > 3) throw new Error('La versión de la copia no es compatible.');
  if (Number(backup.backupVersion) >= 3 && !Array.isArray(backup.data.savingsGoals)) throw new Error('La copia v3 no contiene los objetivos de ahorro.');
}

function backupCountsClient(backup) {
  const data = backup.data || {};
  return {
    movements: Array.isArray(data.movements) ? data.movements.length : 0,
    fixedExpenses: Array.isArray(data.fixedExpenses) ? data.fixedExpenses.length : 0,
    catalogEntries: Array.isArray(data.catalogEntries) ? data.catalogEntries.length : 0,
    budgets: Array.isArray(data.budgets) ? data.budgets.length : 0,
    savingsGoals: Array.isArray(data.savingsGoals) ? data.savingsGoals.length : 0
  };
}

async function shareOrDownload(text, filename, mime, title) {
  const file = new File([text], filename, { type: mime });
  if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
    await navigator.share({ title, files: [file] });
    return;
  }
  const url = URL.createObjectURL(file);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function applySalaryRule() {
  if (!confirm('Se asignarán al mes siguiente todas las entradas clasificadas como Ingreso · Nómina. La fecha bancaria no cambiará. ¿Continuar?')) return;
  const button = $('#applySalaryRuleButton');
  button.disabled = true;
  try {
    const result = await api('applySalaryRule', {}, 60000);
    await refreshAll();
    showToast(`Nóminas revisadas: ${result.reviewed}; actualizadas: ${result.updated}`);
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
}

function clearLocalConfiguration() {
  if (!confirm('Se borrarán de este iPhone la conexión, la caché y los movimientos pendientes. Los datos de Google Sheets no se tocarán. ¿Continuar?')) return;
  Object.values(STORE).forEach(key => localStorage.removeItem(key));
  state.movements = [];
  state.fixedExpenses = [];
  state.budgets = [];
  state.savingsGoals = [];
  state.catalogEntries = [];
  renderAll();
  $('#apiUrl').value = '';
  $('#apiToken').value = '';
  updateQueueCount();
  navigate('settings');
  showToast('Configuración local borrada');
}

function api(action, params = {}, timeoutMs = 30000) {
  const base = localStorage.getItem(STORE.apiUrl);
  const token = localStorage.getItem(STORE.token);
  if (!base || !token) return Promise.reject(new Error('La conexión no está configurada.'));
  return new Promise((resolve, reject) => {
    const callback = `__cf_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const script = document.createElement('script');
    let finished = false;
    const timeout = setTimeout(() => cleanup(networkError('Tiempo de espera agotado.')), timeoutMs);
    function cleanup(error, data) {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      try { delete window[callback]; } catch (_) { window[callback] = undefined; }
      script.remove();
      error ? reject(error) : resolve(data);
    }
    window[callback] = response => {
      if (response && response.ok) cleanup(null, response.data);
      else cleanup(new Error(response?.error || 'Error del servidor.'));
    };
    const query = new URLSearchParams({ action, token, callback, ...params, ts: Date.now() });
    script.src = `${base}?${query}`;
    script.onerror = () => cleanup(networkError('No se pudo contactar con Apps Script.'));
    document.head.appendChild(script);
  });
}

function networkError(message) {
  const error = new Error(message);
  error.isNetwork = true;
  return error;
}

function encodePayload(value) {
  return base64UrlEncodeText(JSON.stringify(value));
}

function base64UrlEncodeText(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function splitIntoChunks(value, size) {
  const chunks = [];
  for (let i = 0; i < value.length; i += size) chunks.push(value.slice(i, i + size));
  return chunks;
}

async function sha256HexBrowser(text) {
  if (!crypto.subtle) return '';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function normalizeLabel(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
}

function isPayrollCategory(type, category) {
  return String(type || '') === 'Ingreso' && normalizeLabel(category) === 'nomina';
}

function calculateImputation(dateString, method, type = '', category = '') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateString || ''))) return '';
  const date = new Date(`${dateString}T12:00:00`);
  if (method === 'Tarjeta de crédito' || isPayrollCategory(type, category)) date.setMonth(date.getMonth() + 1);
  return monthKey(date);
}

function goalProgressPercent(savedAmount, targetAmount) {
  const target = Number(targetAmount || 0);
  if (!(target > 0)) return 0;
  return Math.max(0, Number(savedAmount || 0) / target * 100);
}

function isCurrentOrFutureMonth(value, now = new Date()) {
  return /^\d{4}-\d{2}$/.test(String(value || '')) && String(value) >= monthKey(now);
}

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function localDateString(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? '—' : shortDate.format(date);
}

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function formatMonth(value) {
  if (!/^\d{4}-\d{2}/.test(String(value || ''))) return '—';
  const [year, month] = String(value).slice(0, 7).split('-').map(Number);
  return new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' }).format(new Date(year, month - 1, 1));
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[;"\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>'"]/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#039;', '"': '&quot;'
  }[character]));
}

function unique(values) {
  return [...new Set(values.map(value => String(value ?? '').trim()).filter(Boolean))];
}

function slug(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
}

function compareVersions(a, b) {
  const left = String(a).split('.').map(Number);
  const right = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] || 0) - (right[i] || 0);
    if (diff) return diff > 0 ? 1 : -1;
  }
  return 0;
}

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove('show'), 3600);
}

function showStatus(message, isError) {
  const element = $('#connectionStatus');
  element.textContent = message;
  element.style.color = isError ? 'var(--red)' : 'var(--green)';
}

function updateConnectionBanner(error = '') {
  const banner = $('#connectionBanner');
  if (!navigator.onLine) {
    banner.textContent = 'Sin conexión. Puede registrar movimientos nuevos; quedarán pendientes de sincronizar.';
    banner.classList.remove('hidden');
    return;
  }
  if (error) {
    banner.textContent = error;
    banner.classList.remove('hidden');
    return;
  }
  banner.classList.add('hidden');
}

function closeDialog(id) {
  const dialog = document.getElementById(id);
  if (dialog?.open) dialog.close();
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register('./sw.js');
    registration.update();
  } catch (_) {}
}

if (typeof module !== 'undefined') {
  module.exports = {
    calculateImputation,
    isPayrollCategory,
    monthKey,
    csvCell,
    base64UrlEncodeText,
    splitIntoChunks,
    validateBackupClient,
    backupCountsClient,
    compareVersions,
    goalProgressPercent,
    isCurrentOrFutureMonth
  };
}
