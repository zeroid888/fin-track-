// core.js — чистая логика без DOM. Классический скрипт: объявляет глобальные функции,
// грузится в index.html ДО основного <script>. state читается только внутри функций.

// ===== Утилиты и валюты =====
// AUDIT P0-2 [FIXED 2026-05-14] | Невалидный курс: алерт раз на валюту, сумма считается как ₽, а не 0.
function toRub(amount, currency) {
  if (!currency || currency === 'RUB') return amount;
  const rate = (state.rates && state.rates[currency]);
  if (typeof rate !== 'number' || !isFinite(rate) || rate <= 0) {
    if (!window.__RATE_WARN_SHOWN__) window.__RATE_WARN_SHOWN__ = {};
    if (!window.__RATE_WARN_SHOWN__[currency]) {
      window.__RATE_WARN_SHOWN__[currency] = true;
      setTimeout(() => alert(`⚠️ Курс ${currency} не задан или некорректен.\nОткрой вкладку «Балансы» и обнови. До этого ${currency}-суммы считаются как рубли — итоги неточны.`), 50);
    }
    return amount; // fallback: не теряем сумму, считаем как ₽
  }
  return amount * rate;
}
// Обратная конвертация из рублей в валюту
function fromRub(rubAmount, currency) {
  if (!currency || currency === 'RUB') return rubAmount;
  const rate = (state.rates && state.rates[currency]);
  if (typeof rate !== 'number' || !isFinite(rate) || rate <= 0) return rubAmount;
  return rubAmount / rate;
}
// Безопасный парсер числа: принимает "50 000", "50,000.50", "50000", "1 234,56"
function parseAmount(v) {
  if (v === null || v === undefined) return NaN;
  const s = String(v).trim();
  if (!s) return NaN;
  let c = s.replace(/[\s\u00A0]/g, '');
  // Есть и запятая, и точка — десятичный последний знак, другой разделяет тысячи.
  // Только запятые: несколько или «1,234» (ровно 3 цифры) — тысячи; «99,5», «1234,56» — десятичная.
  if (c.includes(',') && c.includes('.')) {
    c = c.lastIndexOf(',') > c.lastIndexOf('.') ? c.replace(/\./g, '').replace(',', '.') : c.replace(/,/g, '');
  } else if ((c.match(/,/g) || []).length > 1 || /^-?\d{1,3},\d{3}$/.test(c)) {
    c = c.replace(/,/g, '');
  } else {
    c = c.replace(',', '.');
  }
  const n = parseFloat(c);
  return isFinite(n) ? n : NaN;
}

// ===== Календарь =====
function daysInMonth() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
}
function daysLeftInMonth() {
  const now = new Date();
  return Math.max(1, new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1);
}
function monthKey(dateStr) {
  return (dateStr || '').slice(0, 7);
}
function todayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
}
function currentMonthKey() {
  return todayIso().slice(0, 7);
}
function daysPassedInMonth() {
  return new Date().getDate();
}
function ymdFromDaysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function normalizePayDays(freq, payDays) {
  let days = Array.isArray(payDays)
    ? payDays.map(d => Math.round(parseAmount(d))).filter(d => isFinite(d) && d >= 1 && d <= 31)
    : [];

  if (freq === 'semimonthly') {
    if (days.length === 0) days = [5, 20];
    if (days.length === 1) days = days[0] <= 10 ? [days[0], 20] : [5, days[0]];
    days = [...new Set(days.slice(0, 2))].sort((a, b) => a - b);
    if (days.length < 2) days = [5, 20];
  } else if (freq === 'monthly') {
    days = [days[0] || 5];
  } else if (freq === 'weekly') {
    days = [days[0] || 1];
  } else if (freq === 'yearly') {
    days = [days[0] || 1];
  } else {
    days = [];
  }

  return [...new Set(days)].sort((a, b) => a - b);
}
function clampToMonthDay(year, monthIndex, day) {
  const max = new Date(year, monthIndex + 1, 0).getDate();
  return Math.max(1, Math.min(max, day));
}
function incomeScheduleForMonth(income, year, monthIndex) {
  const freq = income.freq || 'monthly';
  const days = normalizePayDays(freq, income.payDays);
  const result = [];
  const pushEvent = (day) => {
    const safeDay = clampToMonthDay(year, monthIndex, day);
    const dateObj = new Date(year, monthIndex, safeDay);
    // amount хранится в рублях (для всего downstream: план, календарь, дневной бюджет),
    // rawAmount и currency остаются на случай, если где-то нужно показать в исходной валюте.
    result.push({
      incomeId: income.id,
      incomeName: income.name,
      amount: toRub(income.amount || 0, income.currency || 'RUB'),
      rawAmount: income.amount || 0,
      currency: income.currency || 'RUB',
      freq,
      dateObj,
      date: `${dateObj.getFullYear()}-${String(dateObj.getMonth()+1).padStart(2,'0')}-${String(dateObj.getDate()).padStart(2,'0')}`
    });
  };

  if (freq === 'monthly') {
    pushEvent(days[0] || 5);
  } else if (freq === 'semimonthly') {
    (days.length ? days : [5, 20]).slice(0, 2).forEach(pushEvent);
  } else if (freq === 'weekly') {
    for (let day = days[0] || 1; day <= new Date(year, monthIndex + 1, 0).getDate(); day += 7) pushEvent(day);
  } else if (freq === 'daily') {
    for (let day = 1; day <= new Date(year, monthIndex + 1, 0).getDate(); day += 1) pushEvent(day);
  } else if (freq === 'yearly') {
    if (monthIndex === 0) pushEvent(days[0] || 1);
  } else {
    pushEvent(days[0] || 5);
  }

  return result.sort((a, b) => a.date.localeCompare(b.date));
}
function isExpenseFinishedForDate(exp, dateObj) {
  if (!exp || !exp.endDate) return false;
  const [ey, em] = exp.endDate.split('-').map(Number);
  if (!ey || !em) return false;
  const endLast = new Date(ey, em, 0); // последний день месяца
  endLast.setHours(23, 59, 59, 999);
  return dateObj > endLast;
}
function isExpenseFinished(exp) {
  return isExpenseFinishedForDate(exp, new Date());
}
function clampDayToMonth(day, year, monthIndex) {
  const last = new Date(year, monthIndex + 1, 0).getDate();
  return Math.min(Math.max(1, day || 1), last);
}
// Генерирует даты списаний кредита в диапазоне [from, to]
function creditChargeDatesInRange(cr, from, to) {
  const freq = cr.freq || 'monthly';
  const result = [];
  if (freq === 'monthly' || freq === 'semimonthly') {
    const days = freq === 'semimonthly'
      ? (Array.isArray(cr.payDays) ? cr.payDays : [])
      : (cr.payDay ? [cr.payDay] : []);
    if (days.length === 0) return result;
    const iterMonths = [];
    const m0 = new Date(from.getFullYear(), from.getMonth(), 1);
    const m1 = new Date(to.getFullYear(), to.getMonth(), 1);
    let cur = m0;
    while (cur <= m1) {
      iterMonths.push(new Date(cur));
      cur = new Date(cur.getFullYear(), cur.getMonth() + 1, 1);
    }
    iterMonths.forEach(mDate => {
      const y = mDate.getFullYear();
      const mi = mDate.getMonth();
      days.forEach(pd => {
        const day = clampDayToMonth(pd, y, mi);
        const d = new Date(y, mi, day);
        d.setHours(0, 0, 0, 0);
        if (d >= from && d <= to) result.push(d);
      });
    });
    result.sort((a, b) => a - b);
  } else {
    // biweekly / weekly: нужен anchorDate
    if (!cr.anchorDate) return result;
    const step = freq === 'biweekly' ? 14 : 7;
    const anchor = new Date(cr.anchorDate + 'T00:00:00');
    if (isNaN(anchor.getTime())) return result;
    // Откатываемся назад от anchor до <= from
    let d = new Date(anchor);
    while (d > from) {
      d.setDate(d.getDate() - step);
    }
    // Теперь d <= from, идём вперёд шагами
    while (d < from) {
      d.setDate(d.getDate() + step);
    }
    while (d <= to) {
      result.push(new Date(d));
      d.setDate(d.getDate() + step);
    }
  }
  return result;
}

// ===== Месячный план: доходы, обязательства, кредиты, привычки =====
// AUDIT P1-1 | daily=30 захардкожено. Февраль (28 дней) даст переоценку ~7%, март/август (31) — недооценку ~3%.
// Особенно заметно на USD/USDT-дневных доходах: BitZone 30₮/день × 30 = 900₮/мес, реально может быть 868–930₮.
// При желании — заменить на dynamic daysInMonth() для текущего месяца, либо средние 30.4375.
// Множитель для перевода выплаты в месячный эквивалент
const FREQ_MULT = {
  monthly: 1,
  semimonthly: 2,    // 2 раза в месяц
  weekly: 52/12,     // ~4.33
  daily: 30,         // в среднем
  yearly: 1/12
};
function monthlyIncome(i) {
  const mult = FREQ_MULT[i.freq] || 1;
  const native = (i.amount || 0) * mult;
  return toRub(native, i.currency || 'RUB');
}
// Месячный эквивалент платежа для общих расчётов
const CREDIT_FREQ_MULT = { monthly: 1, semimonthly: 2, biweekly: 26/12, weekly: 52/12 };
function creditMonthlyEq(c) {
  const mult = CREDIT_FREQ_MULT[c.freq || 'monthly'] || 1;
  return (c.monthly || 0) * mult;
}
// AUDIT P0-4 [FIXED 2026-05-14] | Амортизация: в тело идёт платёж минус total*rate/12/100, возвращает списанное с тела.
function applyCreditPayment(cr, payment) {
  if (!cr || !isFinite(payment) || payment <= 0) return 0;
  const rate = (typeof cr.rate === 'number' && cr.rate > 0) ? cr.rate : 0;
  const monthlyInterest = rate > 0 ? (cr.total || 0) * rate / 12 / 100 : 0;
  let principalPaid = payment - monthlyInterest;
  if (principalPaid < 0) principalPaid = 0; // долг не растёт ниже 0 — но и не уменьшается
  // Округляем до копеек, чтобы не накапливать дрейф
  const newTotal = Math.round(Math.max(0, (cr.total || 0) - principalPaid) * 100) / 100;
  cr.total = newTotal;
  cr.paidTotal = Math.round(((cr.paidTotal || 0) + payment) * 100) / 100;
  return principalPaid;
}
// План погашения: помесячно начисляет проценты, платит минимумы, остаток бюджета — в самый дорогой долг.
// debts: [{id, name, balance, rate (%/год), extraRate (%/мес, напр. страховка), minPayment, graceUntil ('YYYY-MM'|null)}]
// Долг в льготном периоде: 0% и без платежей до месяца graceUntil, в этот месяц гасится целиком (иначе % задним числом).
// budget: число или функция (monthKey, sumOfMinimums) → сумма на долги в этом месяце.
function simulateDebtPayoff(debts, budget, startMonth, maxMonths) {
  const ds = debts.filter(d => d.balance > 0).map(d => Object.assign({ interest: 0, paidOff: null }, d));
  const addMonth = (k, n) => { const [y, m] = k.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const rows = [];
  let totalInterest = 0, shortfall = 0;
  const limit = maxMonths || 600;
  for (let i = 0; i < limit && ds.some(d => d.balance > 0.5); i++) {
    const mk = addMonth(startMonth, i);
    const inGrace = d => d.graceUntil && mk < d.graceUntil;
    ds.forEach(d => {
      if (d.balance <= 0 || inGrace(d) || (d.graceUntil && mk === d.graceUntil)) return;
      const r = (d.rate || 0) / 1200 + (d.extraRate || 0) / 100;
      const it = d.balance * r; d.balance += it; d.interest += it; totalInterest += it;
    });
    const due = d => d.balance <= 0 || inGrace(d) ? 0 : (d.graceUntil && mk === d.graceUntil ? d.balance : Math.min(d.balance, d.minPayment || 0));
    const mins = ds.reduce((s, d) => s + due(d), 0);
    let cash = typeof budget === 'function' ? budget(mk, mins) : budget;
    const paid = {};
    const pay = (d, amt) => { const p = Math.min(d.balance, amt, cash); if (p <= 0) return; d.balance -= p; cash -= p; paid[d.id] = (paid[d.id] || 0) + p; };
    ds.forEach(d => pay(d, due(d)));
    if (cash < 0.5 && mins - Object.values(paid).reduce((s, v) => s + v, 0) > 0.5) shortfall++;
    // Ставки в пределах 1% годовых считаем равными: кредитку вперёд — после нуля снова работает льготный период.
    const cost = d => (d.rate || 0) + (d.extraRate || 0) * 12;
    const order = ds.filter(d => d.balance > 0 && !inGrace(d))
      .sort((a, b) => Math.abs(cost(a) - cost(b)) < 1 ? (b.kind === 'revolving') - (a.kind === 'revolving') : cost(b) - cost(a));
    order.forEach(d => pay(d, d.balance));
    ds.filter(d => d.balance > 0 && inGrace(d)).forEach(d => pay(d, d.balance));
    ds.forEach(d => { if (d.balance <= 0.5 && !d.paidOff) { d.balance = 0; d.paidOff = mk; } });
    rows.push({ month: mk, paid, left: ds.map(d => ({ id: d.id, balance: d.balance })), unspent: cash });
  }
  const doneMonth = ds.every(d => d.balance <= 0.5) ? rows[rows.length - 1]?.month || startMonth : null;
  return { rows, doneMonth, totalInterest, shortfallMonths: shortfall, debts: ds.map(d => ({ id: d.id, name: d.name, paidOff: d.paidOff, interest: d.interest })) };
}
// Тот же расчёт, но только минимальные платежи — «как будет по графику». Льготный долг гасится к дедлайну и тут.
function simulateMinimumOnly(debts, startMonth) {
  return simulateDebtPayoff(debts, (mk, mins) => mins, startMonth, 600);
}
// Долги для плана из state.credits: кредиты и кредитки с остатком, без пауз.
function debtsFromCredits() {
  return activeCredits().filter(c => (c.total || 0) > 0).map(c => ({
    id: c.id, name: c.name, balance: c.total, rate: c.rate || 0, extraRate: c.extraRate || 0,
    minPayment: creditMonthlyEq(c), graceUntil: c.graceUntil || null, kind: c.kind || 'mandatory'
  }));
}
function totalIncome() { return state.incomes.reduce((s, i) => s + monthlyIncome(i), 0); }
function totalExpenses() { return state.expenses.reduce((s, e) => s + e.amount, 0); }
// Активные (не на паузе) кредиты — именно они попадают в план
function activeCredits() { return (state.credits || []).filter(c => !c.paused); }
function totalCredits() { return activeCredits().reduce((s, c) => s + creditMonthlyEq(c), 0); }
// Обязательные платежи (без кредиток, без пауз) — для «что надо отдать с зарплаты»
function mandatoryCreditsMonthly() {
  return activeCredits().filter(c => c.kind !== 'revolving')
    .reduce((s, c) => s + creditMonthlyEq(c), 0);
}
// Цели на паузе (g.paused) не резервируют месячный взнос — не влияют на дневной бюджет и план.
function totalGoalsMonthly() {
  // Выполненные (g.completed) и паузные (g.paused) не резервируют месячный взнос —
  // не давят на дневной бюджет и не тянут «свободно на жизнь» в минус.
  return state.goals.reduce((s, g) => s + ((g.paused || g.completed) ? 0 : (g.monthly || 0)), 0);
}
// Сколько раз в месяц случается привычка с данной частотой
function habitOccurrencesPerMonth(freq) {
  switch (freq) {
    case 'daily': return 30;
    case 'weekdays': return 22;      // ~5 будних × 52/12
    case 'weekly': return 52/12;     // ≈ 4.33
    case 'biweekly': return 26/12;   // ≈ 2.17
    case 'semimonthly': return 2;
    case 'monthly': return 1;
    default: return 30;
  }
}
function habitMonthlyCost(h) {
  if (!h || h.active === false) return 0;
  const cost = (typeof h.cost === 'number' ? h.cost : (h.dailyCost || 0));
  return cost * habitOccurrencesPerMonth(h.freq || 'daily');
}
function habitDailyCost(h) {
  return habitMonthlyCost(h) / 30;
}
function totalHabitsDaily() {
  return (state.habits || []).reduce((s, h) => s + habitDailyCost(h), 0);
}
function totalHabitsMonthly() {
  return (state.habits || []).reduce((s, h) => s + habitMonthlyCost(h), 0);
}
// Досрочная часть плана погашения: бюджет на долги сверх минимальных платежей (с месяца старта плана).
function debtPlanExtraMonthly() {
  const p = normalizeDebtPlan(state.debtPlan);
  if (!p.monthlyBudget || (p.startMonth && currentMonthKey() < p.startMonth)) return 0;
  return Math.max(0, p.monthlyBudget - totalCredits());
}
function totalPlannedCommitments() { return totalExpenses() + totalCredits() + debtPlanExtraMonthly() + totalGoalsMonthly() + totalHabitsMonthly(); }
// «Свободный» месячный остаток с учётом зарезервированных доходов (BitZone → квартира и т.п.)
// AUDIT P0-6 [FIXED 2026-06-01] | free = доход минус все обязательства, без earmark-прогона (он терял излишек).
function free() { return totalIncome() - totalPlannedCommitments(); }

// ===== Транзакции =====
function currentMonthTransactions() {
  return state.transactions.filter(t => monthKey(t.date) === currentMonthKey());
}
// AUDIT P0-3 [FIXED 2026-05-14] | Переводы между своими (категория или transferPairId) исключены из факта месяца.
function isTransferTx(t) {
  return t.cat === '🔄 Между своими' || !!t.transferPairId;
}
// Плановое обязательство (аренда, подписки, интернет — расходы с графиком списания), проведённое
// через модалку оплаты. Это реальные деньги (учитываются в месячном факте, истории, итогах месяца),
// но НЕ импульсная «разовая трата» — поэтому исключаются из «Сегодня», среднего чека жизни и ленты
// разовых трат, чтобы крупная аренда не искажала дневную картину.
function isPlannedTx(t) {
  return t && (t.source === 'auto-deduction' || t.source === 'deduction-paid');
}
// ЕДИНЫЙ предикат «импульсная дневная трата»: расход, не перевод, не плановое обязательство.
// Используется ВЕЗДЕ, где считаются/показываются дневные/разовые траты — чтобы не было поверхности,
// где аренда снова течёт как дневная трата (иначе рассинхрон между дашбордом, спарклайном и лентой).
function isDailySpendTx(t) {
  return !!t && t.type !== 'income' && !isTransferTx(t) && !isPlannedTx(t);
}
function totalTransactionExpenses() {
  // «Разовые траты месяца» (импульс). Плановые обязательства (аренда и т.п.) исключаем — они уже
  // учтены в totalExpenses() как месячное обязательство; иначе аренда-транзакция вычлась бы дважды
  // из дневного бюджета (раз в monthlyFree как обязательство, два — здесь как трата).
  return currentMonthTransactions().filter(isDailySpendTx).reduce((s, t) => s + t.amount, 0);
}
// Полный факт-расход месяца ВКЛЮЧАЯ плановые обязательства (но без переводов). Нужен в getCashflowSnapshot:
// там остаток до выплаты считается от валового полученного дохода и должен вычитать уже оплаченную аренду.
function totalTransactionExpensesAll() {
  return currentMonthTransactions()
    .filter(t => t.type !== 'income' && !isTransferTx(t))
    .reduce((s, t) => s + t.amount, 0);
}
function totalTransactionIncome() {
  return currentMonthTransactions()
    .filter(t => t.type === 'income' && !isTransferTx(t))
    .reduce((s, t) => s + t.amount, 0);
}
// Средний ежедневный «чек жизни» — средние реальные траты (transactions) на день
// за период всей накопленной истории. Исключаются переводы между своими картами.
function averageDailyLifeSpend() {
  const txs = (state.transactions || []).filter(t =>
    t.type === 'expense' &&
    !isTransferTx(t) &&
    !isPlannedTx(t) &&
    t.amount > 0 &&
    /^\d{4}-\d{2}-\d{2}$/.test(t.date || '')
  );
  if (txs.length === 0) return 0;
  const dates = txs.map(t => t.date).sort();
  const fromStr = dates[0];
  const toStr = dates[dates.length - 1];
  const from = new Date(fromStr + 'T00:00:00');
  const to = new Date(toStr + 'T00:00:00');
  if (isNaN(from) || isNaN(to)) return 0;
  const days = Math.max(1, Math.round((to - from) / (24 * 3600 * 1000)) + 1);
  const sum = txs.reduce((s, t) => s + (t.amount || 0), 0);
  return sum / days;
}

// ===== Дневной бюджет =====
// Картина дневных денег — ПО ДОХОДУ (выбор Daniel 2026-06-01): накопления НЕ считаются тратибельными.
// Ровно два дневных числа, одни имена во всём UI:
//   Свободно на жизнь / мес = доход − обязательные − кредиты − цели − привычки   (= free())
//   «Норма дня»        dailyNorm      = max(0, Свободно/мес) ÷ дней в месяце   (стабильная, от неё все вердикты «в норме / сверх нормы»)
//   «Остаток на день»  dailyRemaining = max(0, Свободно/мес − потрачено в мес) ÷ дней до конца месяца   (адаптивная)
function getSpendingPicture() {
  const daysLeft = Math.max(1, daysLeftInMonth());
  const dim = Math.max(1, daysInMonth());

  // База — свободный доход за месяц (income-anchored). free() теперь считает от totals, без earmark-искажения (P0-6).
  const monthlyFree = free();
  // Фактические разовые траты за этот месяц (без переводов между своими)
  const spentThisMonth = totalTransactionExpenses();
  const remainingFree = monthlyFree - spentThisMonth;
  const dailyNorm = Math.max(0, monthlyFree) / dim;
  // «На начало дня»: daysLeft включает сегодня, значит сегодняшние траты не вычитаем — иначе учтены дважды.
  const spentToday = (state.transactions || []).filter(t => t.date === todayIso() && isDailySpendTx(t))
    .reduce((s, t) => s + (t.amount || 0), 0);
  const dailyRemaining = Math.max(0, remainingFree + spentToday) / daysLeft;

  // Два РАЗНЫХ средних чека: «факт» — что реально тратится (из истории транзакций);
  // «цель» — к чему стремится (ручное avgCheckTarget, может быть null).
  const avgFact = averageDailyLifeSpend();
  const avgTarget = (typeof state.avgCheckTarget === 'number' && state.avgCheckTarget > 0) ? state.avgCheckTarget : null;

  // Прогноз от ФАКТА: уложишься в месячный бюджет на жизнь (+) или переберёшь его (−).
  // targetDelta — то же для цели (влезает ли цель в остаток на день).
  const projDeltaFact = avgFact > 0 ? (dailyRemaining - avgFact) * daysLeft : null;
  const targetDelta = avgTarget != null ? (dailyRemaining - avgTarget) * daysLeft : null;

  return {
    monthlyFree, spentThisMonth, spentToday, remainingFree, dailyNorm, dailyRemaining,
    avgFact, avgTarget, projDeltaFact, targetDelta,
    daysLeft, dim
  };
}
// Копилка дня: неистраченная норма прошлых дней месяца переносится на следующие.
// Считаем с 1-го числа или с первой транзакции, если учёт начат позже (иначе «копилка» из воздуха).
// Другой месяц → без копилки: норма считается по текущему месяцу.
function dayAllowance(dateIso) {
  const norm = dailyNorm();
  const tx = (state.transactions || []).filter(t => /^\d{4}-\d{2}-\d{2}$/.test(t.date || ''));
  const spentOn = d => tx.filter(t => t.date === d && isDailySpendTx(t)).reduce((s, t) => s + (t.amount || 0), 0);
  const spent = spentOn(dateIso);
  let carry = 0;
  if (dateIso.slice(0, 7) === currentMonthKey()) {
    const firstTx = tx.length ? tx.reduce((a, t) => (t.date < a ? t.date : a), tx[0].date) : dateIso;
    const start = firstTx > dateIso.slice(0, 8) + '01' ? firstTx : dateIso.slice(0, 8) + '01';
    const days = Math.max(0, Number(dateIso.slice(8)) - Number(start.slice(8)));
    const spentBefore = tx.filter(t => t.date >= start && t.date < dateIso && isDailySpendTx(t))
      .reduce((s, t) => s + (t.amount || 0), 0);
    carry = norm * days - spentBefore;
  }
  const available = norm + carry;
  return { norm, carry, available, spent, left: available - spent };
}
// Дата первой записи учёта: дни до неё — не «безрасходные» и не серия, данных просто нет.
function firstTxDate() {
  const ds = (state.transactions || []).map(t => t.date).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d || ''));
  return ds.length ? ds.reduce((a, b) => (a < b ? a : b)) : null;
}
function dailyNorm() { return getSpendingPicture().dailyNorm; }
function dailyRemaining() { return getSpendingPicture().dailyRemaining; }
// Накопительный эффект дисциплины: стрик дней в норме + сколько отложено сверх нормы + прогноз к концу месяца.
function getDisciplineSnapshot() {
  const pic = getSpendingPicture();
  const daysPassed = Math.max(1, daysPassedInMonth());
  const dailyNorm = pic.dailyNorm;
  // Сверх плана к текущему дню: норма × прошедшие дни − фактически потрачено (импульс). Минус = перебор.
  const surplusToDate = dailyNorm * daysPassed - pic.spentThisMonth;
  // Прогноз к концу месяца от текущего темпа (avgFact). Минус = переберёшь свободный бюджет.
  const projEndSurplus = pic.remainingFree - pic.avgFact * pic.daysLeft;
  // Стрик завершённых дней (со вчера назад, в пределах месяца), где траты дня ≤ доступного с копилкой:
  // крупная покупка из накопленного не рвёт серию, уход копилки в минус — рвёт.
  let streak = 0;
  if (dailyNorm > 0) {
    // Не накручиваем стрик пустыми днями ДО первой записи учёта (иначе «начал вести 10-го» → ложные 9 дней).
    const txDates = (state.transactions || []).map(t => t.date).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d || ''));
    const firstTx = txDates.length ? txDates.reduce((a, b) => (a < b ? a : b)) : null;
    for (let back = 1; back <= 62; back++) {
      const d = ymdFromDaysAgo(back);
      if (d.slice(0, 7) !== currentMonthKey()) break; // норма считается по этому месяцу
      if (firstTx && d < firstTx) break; // до первой транзакции данных нет — стрик не продлеваем
      if (dayAllowance(d).left >= 0) streak++; else break;
    }
  }
  return { hasFree: pic.monthlyFree > 0, dailyNorm, surplusToDate, projEndSurplus, streak };
}
// Симулятор «дотяну ли на покупку»: чистая функция. driver — какой ползунок ведущий ('spend' | 'days').
// B — остаток на день, P — цена, S — трачу/день, N — дней. Излишек/день = B−S, N = ⌈P/(B−S)⌉.
function simAfford(o) {
  const B = o.B, P = o.P, daysLeft = Math.max(1, o.daysLeft || 1), remainingFree = o.remainingFree || 0;
  if (!(B > 0) || !(P > 0)) return { ok: false };
  const Nmin = Math.max(1, Math.ceil(P / B)); // быстрее всего — когда тратишь 0
  let S, N;
  if (o.driver === 'days') {
    N = Math.max(Nmin, Math.round(o.N || Nmin));
    S = Math.max(0, B - P / N);
  } else {
    S = Math.min(B, Math.max(0, o.S || 0));
    const surplus = B - S;
    N = surplus > 0 ? Math.ceil(P / surplus) : Infinity;
  }
  const perDaySaved = B - S;
  const endSurplus = remainingFree - S * daysLeft; // что останется свободным к концу месяца при темпе S
  const feasibleThisMonth = isFinite(N) && N <= daysLeft;
  const buyNow = remainingFree >= P
    ? { canNow: true, leftDaily: (remainingFree - P) / daysLeft }
    : { canNow: false, shortfall: P - remainingFree };
  return { ok: true, B, P, S, N, Nmin, perDaySaved, endSurplus, feasibleThisMonth, buyNow };
}

// ===== Импорт: автокатегоризация =====
// Правила автокатегоризации по ключевым словам в описании операции.
// Порядок ВАЖЕН: первое совпадение выигрывает. Более специфичные ключи держим выше менее специфичных.
// Пользовательские правила из state.userRules проверяются ПЕРЕД этим списком в autoCategorize() —
// они приоритетнее и переживают обновления приложения.
const CATEGORY_RULES = [
  // 🔄 Между своими — банковские переборки (Tinkoff Black ↔ накопительный, ИП → личный, ты сам на свой
  // другой банк). При импорте в превью эта категория по умолчанию СНЯТА с галочки, а в applyImportAsHistory
  // явно пропускается, чтобы не задвоить деньги. Не путать с внутриаппным convertBetweenBalances.
  { cat: '🔄 Между своими', keywords: ['внутренний перевод', 'внутрибанковский перевод', 'перевод между счетами', 'перевод на свой', 'собственный счет', 'собственный счёт', 'между своими', 'пополнение. индивидуальный предприниматель чумак', 'даниэл ч', 'даниил ч', 'daniel ч'] },
  { cat: '💵 Наличные', keywords: ['снятие наличных', 'atm', 'выдача наличных', 'снятие в банкомат', 'внесение наличных через банкомат'] },
  // 💳 Рассрочка — частичные платежи по уже совершённым покупкам. Решение «включать или нет» — твоё.
  { cat: '💳 Рассрочка', keywords: ['долями', 'яндекс пэй split', 'split', 'рассрочк', 'оплата частями'] },
  // Точечные правила-имена: владелец явно подтвердил эти контрагенты
  { cat: '💇 Барбершоп', keywords: ['нельсон а', 'барбершоп', 'barbershop'] },
  { cat: '💕 Девушка', keywords: ['арина б'] },
  // 💄 Красота — салоны, маникюр, косметология (без слова «салон» одиноко, чтобы не цеплять автосалоны)
  { cat: '💄 Красота', keywords: ['салон красоты', 'золотое яблоко', 'ip avetisyan', 'avetisyan', 'карбестоп', 'педикюр', 'маникюр', 'epil', 'эпил', 'lash', 'brow', 'нейл'] },
  // 🐈 Питомец — ветеринар, зоомагазин
  { cat: '🐈 Питомец', keywords: ['vetgospital', 'vetradiologiya', 'zootovary', 'mokryy nos', 'ветеринар', 'ветклиник', 'зоомагазин', 'зоотовар'] },
  // 🚕 Такси
  { cat: '🚕 Такси', keywords: ['такси', 'taxi', 'yandex fasten', 'yandex*fasten', 'ym *fasten', 'яндекс такси', 'яндекс.такси', 'yandex.go', 'yandex go', 'uber', 'citymobil', 'gett', 'maxim'] },
  // 🛴 Самокаты — аренда. ВАЖНО: ключ 'самокаты' (с 'ы') матчит "Самокаты - Яндекс Go". Стоит ВЫШЕ 🍔 Еды,
  // чтобы поймать первым. А слово 'самокат' (без 'ы') остаётся в 🍔 Еде — это сберовский супермаркет «Самокат-доставка».
  { cat: '🛴 Самокаты', keywords: ['whoosh', 'мтс юрент', 'urent', 'самокаты', 'lite самокат'] },
  // 🚇 Транспорт — метро/автобус/каршеринг/АЗС/парковка. БЕЗ слова «metro» одиноко — раньше пожирало гипермаркет
  { cat: '🚇 Транспорт', keywords: ['московский метрополитен', 'метрополитен', 'тройка', 'автобус', 'троллейбус', 'трамвай', 'электричк', 'каршеринг', 'делимобиль', 'яндекс.драйв', 'белк акар', 'азс ', 'заправк', 'лукойл', 'газпромнефть', 'роснефть', 'shell', 'bp заправ', 'трасса', 'парковк', 'паркинг'] },
  // 🍷 Алкоголь — отдельно от еды, чтобы видеть свою водочную статью
  { cat: '🍷 Алкоголь', keywords: ['винлаб', 'winelab', 'хмель и солод', 'khmel i solod', 'красное и белое', 'алкомаркет', 'бристоль'] },
  // 🍔 Еда — супермаркеты, кафе, доставка. Ключ 'самокат' (без 'ы') = супермаркет «Самокат-доставка»;
  // аренда «Самокаты ...» (с 'ы') уже отлавливается выше в 🛴 Самокатах. 'метро' заменено на 'метро cash'
  // (раньше пожирало метрополитен), 'ddx' убран (теперь в 💪 Спорт), 'krosh' → 'крошки' кириллицей.
  { cat: '🍔 Еда', keywords: ['пятёрочк', 'пятерочк', 'магнит', 'перекрёсток', 'перекресток', 'ашан', 'лента', 'вкусвилл', 'vkusvill', 'метро cash', 'дикси', 'mcdonald', 'kfc', 'burger', 'додо', 'subway', 'starbucks', 'шоколадниц', 'кофе', 'ресторан', 'кафе', 'delivery', 'яндекс.еда', 'yandex eda', 'яндекс еда', 'самокат', 'сбермаркет', 'яндекс.лавка', 'яндекс лавка', 'azbuka', 'азбука', 'бакалея', 'shaurma', 'шаурма', 'kafe', 'pekarnya', 'produkty', 'продукты', 'крошки', 'pekarn', 'булочн', 'bannyy kompleks', 'promore', 'промор', 'cyclo', 'lime moscow', 'v. gosti', 'в. гости', 'в гости', 'maran', 'буханка', 'narnia', 'geisha', 'vasilchuki', 'eat & split', 'sabz', 'starhit', 'р боcси', 'р босси', 'r bossi', 'self kiosk', 'feshn trend', 'feshen trend', 'продуктовый магазин', 'ip yeremina', 'yeremina', 'kut\'in'] },
  // 📱 Подписки — стриминги, мессенджеры, операторы связи
  { cat: '📱 Подписки', keywords: ['netflix', 'spotify', 'apple.com', 'itunes', 'icloud', 'google play', 'youtube', 'яндекс.плюс', 'яндекс плюс', 'yandex plus', 'yandex.plus', 'кинопоиск', 'ivi', 'okko', 'мтс music', 'amediateka', 'vk combo', 'gpt', 'chatgpt', 'adobe', 'microsoft', 'подписк', 'figma', 'notion', 'telegram', 'getcontact', 'kinoflex', 'wink', 'премиум', 'premium', 'билайн', 'мегафон', 'beeline', 'megafon', 'tele2', 't2 моби'] },
  // 🏠 Жильё — БЕЗ слова 'газ' (раньше пожирало "маГАЗин"). Используем точечные ключи.
  { cat: '🏠 Жильё', keywords: ['жкх', 'квартплат', 'жкx', 'коммуналк', 'ук ', 'управляющ', 'мосэнерго', 'водоканал', 'электроэнерг', 'газпром межрег', 'газпром розн', 'газ дом', ' газ ', 'аренд', 'ипотек', 'домофон', 'капремонт', 'sagelyan', 'строительный магазин', 'ремонт и мебель'] },
  // 💊 Здоровье
  { cat: '💊 Здоровье', keywords: ['аптек', 'pharmacy', 'горздрав', 'ригл', 'столичк', 'вита', 'клиник', 'медси', 'инвитро', 'хеликс', 'смартлаб', 'доктор'] },
  // 👗 Одежда — ключ 'lime' без пробела; конфликт с рестораном LIME Moscow исключён, потому что
  // правило 🍔 Еды с ключом 'lime moscow' стоит ВЫШЕ и сработает первым для ресторанных строк.
  { cat: '👗 Одежда', keywords: ['zara', 'h&m', 'uniqlo', 'bershka', 'pull&bear', 'lamoda', 'wildberries одежд', 'befree', 'sela', 'gloria', 'love republic', 'снеж', 'обувь', 'одежд', 'lime'] },
  // 🎮 Развлечения — кино, концерты, игры. Убрано слово 'кино' одиноко (пожирало 'kinoflex')
  { cat: '🎮 Развлечения', keywords: ['cinema', 'mori cinema', 'alfa-bank*mori', 'кинотеатр', 'театр', 'концерт', 'steam', 'playstation', 'xbox', 'game', 'игр', 'afisha', 'afish', 'okko билет', 'ozon билет', 'clubhouse'] },
  // 💪 Спорт — DDX Fitness теперь сюда (было ошибочно в 🍔 Еда)
  { cat: '💪 Спорт', keywords: ['ddx fitness', 'ddx ', 'fitness', 'фитнес', 'world class', 'x-fit', 'spiritfit', 'спортмастер', 'decathlon', 'бассейн', 'йога', 'тренировк'] },
  { cat: '🎓 Обучение', keywords: ['курс', 'skillbox', 'geekbrains', 'нетолог', 'udemy', 'coursera', 'яндекс.практ', 'edx', 'book', 'книг', 'литрес', 'labirint'] },
  // ✈️ Путешествия — авиа/ЖД/отели + туроператоры (ИП Манелова — туроператор)
  { cat: '✈️ Путешествия', keywords: ['aviasales', 'авиасейлс', 'kupibilet', 'купибилет', 'авиабилет', 'ржд', 'поезд', 'booking', 'airbnb', 'отель', 'hotel', 'туту', 'onetwotrip', 's7', 'аэрофлот', 'победа', 'utair', 'nordwind', 'манелова', 'туроператор', 'tez tour', 'pegas', 'fun&sun'] },
  // 🛒 Маркетплейсы — добавлены: 'яндекс маркет' без точки, 'avito', store77
  { cat: '🛒 Маркетплейсы', keywords: ['озон', 'ozon', 'wildberries', 'wb ', 'яндекс.маркет', 'яндекс маркет', 'yandex market', 'yandex маркет', 'aliexpress', 'мвидео', 'dns', 'эльдорадо', 'citilink', 'ikea', 'леруа', 'avito', 'авито', 'store77'] },
  // 🌹 Цветы — Studiya V.Gosti (одноимённое кафе "В.Гости" уже выше в Еде)
  { cat: '🌹 Цветы', keywords: ['studiya v.gosti', 'студия в.гости', 'цветы', 'flowers', 'букет', 'florist'] },
  // ⚡️ Power-banks
  { cat: '⚡️ Зарядка', keywords: ['бери заряд', 'beri zaryad', 'berizaryad'] },
  // 💸 Переводы — общая категория для платежей людям/юр.лицам, не попавших в специфичные правила выше
  { cat: '💸 Переводы', keywords: ['внешний перевод', 'банковский перевод', 'перевод по номеру телефона', 'перевод по номеру карты', 'сбп перевод', 'система быстрых платежей', 'c2a', 'yandexbank_c2a', 'mbank.mts', 'перевод юридическому', 'перевод физическому'] },
  // 💼 Бизнес — комиссии и обслуживание (отдельно от потребительских расходов)
  { cat: '💼 Бизнес', keywords: ['комиссия за операц', 'плата за программу страхов', 'проценты по кредит', 'плата за обслуж'] },
  // 🏦 Кредиты — обслуживание кредита (амортизация + досрочное погашение). Имя категории
  // согласовано с существующим '🏦 Кредиты' в creditMonthlyEq/catColor — те же траты сольются в одну строку.
  { cat: '🏦 Кредиты', keywords: ['досрочное погашение', 'регулярный платеж', 'получение кредита', 'погашение кредита'] },
  // 💸 Чаевые — нетмонет (чаевые мастерам через QR), плюс конкретный мерчант «В Гости» без точки = кафе
  { cat: '💸 Чаевые', keywords: ['нетмонет', 'netmonet'] },
];
function autoCategorize(desc) {
  const s = (desc || '').toLowerCase();
  // Пользовательские правила имеют ПРИОРИТЕТ над встроенными CATEGORY_RULES.
  // Сюда правила пишет UI «Переразметить контрагентов» (см. applyContragentRules в impo)
  if (Array.isArray(state.userRules)) {
    for (const r of state.userRules) {
      if (r && r.key && r.cat && s.includes(r.key)) return r.cat;
    }
  }
  for (const rule of CATEGORY_RULES) {
    for (const kw of rule.keywords) {
      if (s.includes(kw)) return rule.cat;
    }
  }
  return '📦 Разное';
}

// Ключи дедупа импорта: полный (дата+имя+сумма+тип) и смягчённый без имени.
function importDedupKeys(date, name, amount, type) {
  const amt = Math.round((amount || 0) * 100);
  const tp = type || 'expense';
  const nm = String(name || '').trim().toLowerCase();
  return { full: `${date}|${nm}|${amt}|${tp}`, smart: `${date}|${amt}|${tp}` };
}

// ===== План погашения =====
// debtPlan: { monthlyBudget ₽ на все долги в месяц (вместе с минимумами), startMonth 'YYYY-MM' — до него только минимумы }.
function normalizeDebtPlan(v) {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const b = Number(o.monthlyBudget);
  return {
    monthlyBudget: isFinite(b) && b > 0 ? Math.round(b) : 0,
    startMonth: typeof o.startMonth === 'string' && /^\d{4}-\d{2}$/.test(o.startMonth) ? o.startMonth : null,
  };
}
function debtPlanBudgetFn(plan) {
  const p = normalizeDebtPlan(plan);
  return (mk, mins) => (p.startMonth && mk < p.startMonth) || !p.monthlyBudget ? mins : Math.max(mins, p.monthlyBudget);
}

// ===== Бэкап =====
// lastExportAt: валидная ISO-строка даты или null (битые значения из старых данных/файла → null).
function normalizeLastExportAt(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(v)) return null;
  return isFinite(new Date(v).getTime()) ? v : null;
}
// Сколько полных календарных дней прошло с последнего бэкапа; null = бэкапа не было.
function backupAgeDays(lastExportAt) {
  const iso = normalizeLastExportAt(lastExportAt);
  if (!iso) return null;
  const d = new Date(iso), now = new Date();
  const a = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((b - a) / 86400000));
}
// Есть ли в state хоть какие-то пользовательские данные (пустой установке бэкап не нужен).
function hasUserData(s) {
  s = s || state;
  return ['incomes', 'expenses', 'transactions', 'credits', 'goals', 'habits', 'balances']
    .some(k => Array.isArray(s[k]) && s[k].length > 0);
}
