// Тесты чистой логики core.js. Запуск: node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CORE_SRC = fs.readFileSync(path.join(__dirname, '..', 'core.js'), 'utf8');

function emptyState(over) {
  return Object.assign({
    rates: { USD: 100, USDT: 95 },
    transactions: [], incomes: [], expenses: [], credits: [],
    habits: [], goals: [], balances: [], userRules: [],
  }, over || {});
}

// Контекст с фиксированным «сейчас» (локальная полночь+12ч, чтобы не зависеть от TZ).
function makeCtx(nowIso, stateOver) {
  const [y, m, d] = nowIso.split('-').map(Number);
  const NOW = new Date(y, m - 1, d, 12, 0, 0).getTime();
  class FakeDate extends Date {
    constructor(...a) { if (a.length === 0) super(NOW); else super(...a); }
    static now() { return NOW; }
  }
  const alerts = [];
  const ctx = vm.createContext({
    state: emptyState(stateOver),
    window: {},
    setTimeout: (fn) => { alerts.push(fn); return 0; },
    alert: () => {},
    console,
    Date: FakeDate,
  });
  vm.runInContext(CORE_SRC, ctx, { filename: 'core.js' });
  ctx.__alerts = alerts;
  return ctx;
}

const plain = (o) => JSON.parse(JSON.stringify(o));

test('core.js не трогает state при загрузке', () => {
  const ctx = vm.createContext({ window: {}, console, Date, setTimeout, alert() {} });
  assert.doesNotThrow(() => vm.runInContext(CORE_SRC, ctx));
});

test('parseAmount: пробелы, NBSP, запятая', () => {
  const c = makeCtx('2026-02-15');
  assert.strictEqual(c.parseAmount('10 000'), 10000);
  assert.strictEqual(c.parseAmount('10 000'), 10000);
  assert.strictEqual(c.parseAmount('1 234,56'), 1234.56);
  assert.strictEqual(c.parseAmount('99,5'), 99.5);
  assert.strictEqual(c.parseAmount(42), 42);
  assert.ok(Number.isNaN(c.parseAmount('')));
  assert.ok(Number.isNaN(c.parseAmount(null)));
  assert.ok(Number.isNaN(c.parseAmount(undefined)));
  assert.ok(Number.isNaN(c.parseAmount('abc')));
});

test('parseAmount: запятая как разделитель тысяч', () => {
  const c = makeCtx('2026-02-15');
  assert.strictEqual(c.parseAmount('50,000.50'), 50000.5);
  assert.strictEqual(c.parseAmount('1,234'), 1234);
  assert.strictEqual(c.parseAmount('1,234,567'), 1234567);
  assert.strictEqual(c.parseAmount('1.234,56'), 1234.56);
  assert.strictEqual(c.parseAmount('1234,56'), 1234.56);
  assert.strictEqual(c.parseAmount('-1,5'), -1.5);
});

test('toRub / fromRub через state.rates', () => {
  const c = makeCtx('2026-02-15');
  assert.strictEqual(c.toRub(10, 'USD'), 1000);
  assert.strictEqual(c.toRub(10, 'USDT'), 950);
  assert.strictEqual(c.toRub(5, 'RUB'), 5);
  assert.strictEqual(c.toRub(5), 5);
  assert.strictEqual(c.fromRub(1000, 'USD'), 10);
  assert.strictEqual(c.fromRub(950, 'USDT'), 10);
  assert.strictEqual(c.fromRub(700, 'RUB'), 700);
});

test('toRub: нет курса -> сумма как ₽ и одно предупреждение на валюту', () => {
  const c = makeCtx('2026-02-15');
  assert.strictEqual(c.toRub(10, 'EUR'), 10);
  assert.strictEqual(c.toRub(20, 'EUR'), 20);
  assert.strictEqual(c.__alerts.length, 1);
  assert.strictEqual(c.fromRub(1000, 'EUR'), 1000);
  c.state.rates.USD = 0;
  assert.strictEqual(c.toRub(3, 'USD'), 3);
});

test('daysInMonth: февраль високосный и обычный', () => {
  assert.strictEqual(makeCtx('2024-02-10').daysInMonth(), 29);
  assert.strictEqual(makeCtx('2026-02-10').daysInMonth(), 28);
  assert.strictEqual(makeCtx('2026-03-01').daysInMonth(), 31);
  assert.strictEqual(makeCtx('2026-04-30').daysInMonth(), 30);
});

test('daysLeftInMonth включает сегодня, daysPassedInMonth = число месяца', () => {
  const c = makeCtx('2026-02-15');
  assert.strictEqual(c.daysLeftInMonth(), 14);
  assert.strictEqual(c.daysPassedInMonth(), 15);
  assert.strictEqual(makeCtx('2026-02-28').daysLeftInMonth(), 1);
  assert.strictEqual(c.todayIso(), '2026-02-15');
  assert.strictEqual(c.currentMonthKey(), '2026-02');
  assert.strictEqual(c.ymdFromDaysAgo(15), '2026-01-31');
});

test('clampToMonthDay / clampDayToMonth', () => {
  const c = makeCtx('2026-02-15');
  assert.strictEqual(c.clampToMonthDay(2024, 1, 31), 29);
  assert.strictEqual(c.clampToMonthDay(2026, 1, 31), 28);
  assert.strictEqual(c.clampToMonthDay(2026, 3, 31), 30);
  assert.strictEqual(c.clampToMonthDay(2026, 0, 0), 1);
  assert.strictEqual(c.clampToMonthDay(2026, 0, 15), 15);
  assert.strictEqual(c.clampDayToMonth(31, 2026, 1), 28);
  assert.strictEqual(c.clampDayToMonth(undefined, 2026, 1), 1);
});

test('normalizePayDays: дефолты и сортировка', () => {
  const c = makeCtx('2026-02-15');
  assert.deepEqual(plain(c.normalizePayDays('semimonthly', [])), [5, 20]);
  assert.deepEqual(plain(c.normalizePayDays('semimonthly', [25, 10])), [10, 25]);
  assert.deepEqual(plain(c.normalizePayDays('monthly', ['31', 40])), [31]);
  assert.deepEqual(plain(c.normalizePayDays('daily', [3])), []);
});

test('creditMonthlyEq: weekly / biweekly / semimonthly / monthly', () => {
  const c = makeCtx('2026-02-15');
  assert.strictEqual(c.creditMonthlyEq({ monthly: 1200 }), 1200);
  assert.strictEqual(c.creditMonthlyEq({ monthly: 1200, freq: 'monthly' }), 1200);
  assert.strictEqual(c.creditMonthlyEq({ monthly: 1200, freq: 'semimonthly' }), 2400);
  assert.strictEqual(c.creditMonthlyEq({ monthly: 1200, freq: 'biweekly' }), 2600);
  assert.strictEqual(c.creditMonthlyEq({ monthly: 1200, freq: 'weekly' }), 5200);
  assert.strictEqual(c.creditMonthlyEq({ monthly: 1200, freq: 'unknown' }), 1200);
  assert.strictEqual(c.creditMonthlyEq({ freq: 'weekly' }), 0);
});

test('applyCreditPayment: проценты съедают часть платежа', () => {
  const c = makeCtx('2026-02-15');
  const cr = { total: 100000, rate: 12 };
  assert.strictEqual(c.applyCreditPayment(cr, 10000), 9000);
  assert.strictEqual(cr.total, 91000);
  assert.strictEqual(cr.paidTotal, 10000);
  const noRate = { total: 5000 };
  assert.strictEqual(c.applyCreditPayment(noRate, 2000), 2000);
  assert.strictEqual(noRate.total, 3000);
  const tiny = { total: 100000, rate: 24 };
  assert.strictEqual(c.applyCreditPayment(tiny, 1000), 0);
  assert.strictEqual(tiny.total, 100000);
  assert.strictEqual(c.applyCreditPayment(tiny, 0), 0);
});

test('simAfford: ведущий ползунок «трачу в день»', () => {
  const c = makeCtx('2026-02-15');
  const r = plain(c.simAfford({ B: 1000, P: 5000, daysLeft: 20, remainingFree: 20000, S: 500 }));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.N, 10);
  assert.strictEqual(r.Nmin, 5);
  assert.strictEqual(r.perDaySaved, 500);
  assert.strictEqual(r.endSurplus, 10000);
  assert.strictEqual(r.feasibleThisMonth, true);
  assert.deepEqual(r.buyNow, { canNow: true, leftDaily: 750 });
});

test('simAfford: ведущий «дней», S = B на ноль излишка, невалидный вход', () => {
  const c = makeCtx('2026-02-15');
  const d = c.simAfford({ driver: 'days', B: 1000, P: 5000, daysLeft: 20, remainingFree: 3000, N: 8 });
  assert.strictEqual(d.N, 8);
  assert.strictEqual(d.S, 375);
  assert.deepEqual(plain(d.buyNow), { canNow: false, shortfall: 2000 });
  const fast = c.simAfford({ driver: 'days', B: 1000, P: 5000, daysLeft: 20, remainingFree: 0, N: 2 });
  assert.strictEqual(fast.N, 5);
  assert.strictEqual(fast.S, 0);
  const stuck = c.simAfford({ B: 1000, P: 5000, daysLeft: 20, remainingFree: 0, S: 1000 });
  assert.strictEqual(stuck.N, Infinity);
  assert.strictEqual(stuck.feasibleThisMonth, false);
  assert.strictEqual(c.simAfford({ B: 0, P: 5000 }).ok, false);
  assert.strictEqual(c.simAfford({ B: 1000, P: 0 }).ok, false);
});

test('autoCategorize: известные ловушки', () => {
  const c = makeCtx('2026-02-15');
  assert.notStrictEqual(c.autoCategorize('Магазин у дома'), '🏠 Жильё');
  assert.strictEqual(c.autoCategorize('Магазин у дома'), '📦 Разное');
  assert.strictEqual(c.autoCategorize('САМОКАТ'), '🍔 Еда');
  assert.strictEqual(c.autoCategorize('Самокаты - Яндекс Go'), '🛴 Самокаты');
  assert.strictEqual(c.autoCategorize('Московский метрополитен'), '🚇 Транспорт');
  assert.strictEqual(c.autoCategorize('МЕТРО Cash&Carry'), '🍔 Еда');
  assert.strictEqual(c.autoCategorize('Газпром межрегионгаз'), '🏠 Жильё');
  assert.strictEqual(c.autoCategorize(''), '📦 Разное');
  assert.strictEqual(c.autoCategorize(undefined), '📦 Разное');
});

test('autoCategorize: userRules приоритетнее CATEGORY_RULES', () => {
  const c = makeCtx('2026-02-15', { userRules: [{ key: 'пятёрочка', cat: '🍷 Алкоголь' }] });
  assert.strictEqual(c.autoCategorize('Пятёрочка 123'), '🍷 Алкоголь');
  c.state.userRules = [];
  assert.strictEqual(c.autoCategorize('Пятёрочка 123'), '🍔 Еда');
  assert.ok(vm.runInContext('Array.isArray(CATEGORY_RULES) && CATEGORY_RULES.length > 0', c));
});

test('isDailySpendTx: переводы и плановые не дневная трата', () => {
  const c = makeCtx('2026-02-15');
  assert.strictEqual(c.isDailySpendTx({ type: 'expense', amount: 100, cat: '🍔 Еда' }), true);
  assert.strictEqual(c.isDailySpendTx({ type: 'expense', amount: 100, cat: '🔄 Между своими' }), false);
  assert.strictEqual(c.isDailySpendTx({ type: 'expense', amount: 100, transferPairId: 'x' }), false);
  assert.strictEqual(c.isDailySpendTx({ type: 'expense', amount: 100, source: 'auto-deduction' }), false);
  assert.strictEqual(c.isDailySpendTx({ type: 'expense', amount: 100, source: 'deduction-paid' }), false);
  assert.strictEqual(c.isDailySpendTx({ type: 'income', amount: 100 }), false);
  assert.strictEqual(c.isDailySpendTx(null), false);
  assert.strictEqual(c.isTransferTx({ cat: '🔄 Между своими' }), true);
});

function budgetState() {
  return {
    incomes: [{ id: 'i1', name: 'ЗП', amount: 100000, freq: 'monthly', currency: 'RUB' }],
    expenses: [{ id: 'e1', name: 'Аренда', amount: 30000 }],
    credits: [{ id: 'c1', monthly: 10000, freq: 'monthly' }, { id: 'c2', monthly: 999, paused: true }],
    goals: [{ id: 'g1', monthly: 5000 }, { id: 'g2', monthly: 7000, paused: true }],
    transactions: [
      { date: '2026-02-10', type: 'expense', amount: 7000, cat: '🍔 Еда' },
      { date: '2026-02-11', type: 'expense', amount: 50000, cat: '🔄 Между своими' },
      { date: '2026-02-05', type: 'expense', amount: 30000, source: 'auto-deduction' },
      { date: '2026-01-20', type: 'expense', amount: 4000, cat: '🍔 Еда' },
      { date: '2026-02-12', type: 'income', amount: 1000 },
    ],
  };
}

test('free = доход − обязательства, кредиты и цели на паузе не считаются', () => {
  const c = makeCtx('2026-02-15', budgetState());
  assert.strictEqual(c.totalIncome(), 100000);
  assert.strictEqual(c.totalCredits(), 10000);
  assert.strictEqual(c.totalGoalsMonthly(), 5000);
  assert.strictEqual(c.free(), 55000);
});

test('monthlyIncome: валюта через toRub, частота через FREQ_MULT', () => {
  const c = makeCtx('2026-02-15');
  assert.strictEqual(c.monthlyIncome({ amount: 1000, freq: 'monthly', currency: 'USD' }), 100000);
  assert.strictEqual(c.monthlyIncome({ amount: 1200, freq: 'weekly' }), 5200);
  assert.strictEqual(c.monthlyIncome({ amount: 30, freq: 'daily', currency: 'USDT' }), 30 * 30 * 95);
});

test('getSpendingPicture: норма дня = monthlyFree / дней в месяце, остаток на день', () => {
  const c = makeCtx('2026-02-15', budgetState());
  const p = c.getSpendingPicture();
  assert.strictEqual(p.monthlyFree, 55000);
  assert.strictEqual(p.dim, 28);
  assert.strictEqual(p.daysLeft, 14);
  assert.strictEqual(p.spentThisMonth, 7000);
  assert.strictEqual(p.remainingFree, 48000);
  assert.strictEqual(p.dailyNorm, 55000 / 28);
  assert.strictEqual(p.dailyRemaining, 48000 / 14);
  assert.strictEqual(c.dailyNorm(), 55000 / 28);
  assert.strictEqual(c.dailyRemaining(), 48000 / 14);
});

test('getSpendingPicture: остаток на день считается на начало дня — сегодняшние траты не вычитаются дважды', () => {
  const s = budgetState();
  s.transactions.push({ date: '2026-02-15', type: 'expense', amount: 3000, cat: '🍔 Еда' });
  const p = makeCtx('2026-02-15', s).getSpendingPicture();
  assert.strictEqual(p.spentThisMonth, 10000);
  assert.strictEqual(p.spentToday, 3000);
  assert.strictEqual(p.dailyRemaining, 48000 / 14);
});

test('getSpendingPicture: минусовой free даёт норму 0, не отрицательную', () => {
  const s = budgetState();
  s.expenses[0].amount = 200000;
  const p = makeCtx('2026-02-15', s).getSpendingPicture();
  assert.ok(p.monthlyFree < 0);
  assert.strictEqual(p.dailyNorm, 0);
  assert.strictEqual(p.dailyRemaining, 0);
});

test('averageDailyLifeSpend: только импульсные траты за всю историю', () => {
  const c = makeCtx('2026-02-15', budgetState());
  // 7000 + 4000 за период 2026-01-20..2026-02-10 = 22 дня
  assert.strictEqual(c.averageDailyLifeSpend(), 11000 / 22);
});

test('getDisciplineSnapshot: сверх нормы к сегодня и стрик', () => {
  const c = makeCtx('2026-02-15', budgetState());
  const d = c.getDisciplineSnapshot();
  assert.strictEqual(d.hasFree, true);
  assert.strictEqual(d.surplusToDate, (55000 / 28) * 15 - 7000);
  // 10-е = 7000 при норме ≈1964, но копилка 9 дней (≈17.7k) покрывает: серия 1..14 не рвётся
  assert.strictEqual(d.streak, 14);
});

test('dayAllowance: копилка = норма × прошлые дни − потрачено, сегодня = норма + копилка', () => {
  const c = makeCtx('2026-02-15', budgetState());
  const norm = 55000 / 28;
  const a = c.dayAllowance('2026-02-15');
  assert.strictEqual(a.norm, norm);
  assert.strictEqual(a.carry, norm * 14 - 7000);
  assert.strictEqual(a.available, norm + norm * 14 - 7000);
  assert.strictEqual(a.available, c.getDisciplineSnapshot().surplusToDate);
  assert.strictEqual(a.spent, 0);
  // в день крупной покупки копилка ушла в трату, остаток считается от доступного
  const big = c.dayAllowance('2026-02-10');
  assert.strictEqual(big.carry, norm * 9);
  assert.strictEqual(big.left, norm * 10 - 7000);
});

test('dayAllowance: учёт начат в середине месяца — копилка с первой транзакции, перерасход уводит в минус', () => {
  const s = budgetState();
  s.transactions = [{ date: '2026-02-10', type: 'expense', amount: 7000, cat: '🍔 Еда' }];
  const c = makeCtx('2026-02-12', s);
  const norm = 55000 / 28;
  const a = c.dayAllowance('2026-02-12');
  assert.strictEqual(a.carry, norm * 2 - 7000);
  assert.ok(a.available < norm);
  assert.strictEqual(c.dayAllowance('2026-01-31').carry, 0);
});

test('importDedupKeys: полный и смягчённый ключ', () => {
  const c = makeCtx('2026-02-15');
  const k = c.importDedupKeys('2026-02-10', '  Пятёрочка ', 123.456, undefined);
  assert.strictEqual(k.full, '2026-02-10|пятёрочка|12346|expense');
  assert.strictEqual(k.smart, '2026-02-10|12346|expense');
  const m = c.importDedupKeys('2026-02-10', 'Другое имя', 123.456, 'expense');
  assert.strictEqual(m.smart, k.smart);
  assert.notStrictEqual(m.full, k.full);
});

test('normalizeLastExportAt: валидная ISO-строка или null', () => {
  const c = makeCtx('2026-02-15');
  assert.strictEqual(c.normalizeLastExportAt('2026-02-10T09:00:00.000Z'), '2026-02-10T09:00:00.000Z');
  assert.strictEqual(c.normalizeLastExportAt(undefined), null);
  assert.strictEqual(c.normalizeLastExportAt(null), null);
  assert.strictEqual(c.normalizeLastExportAt(12345), null);
  assert.strictEqual(c.normalizeLastExportAt({}), null);
  assert.strictEqual(c.normalizeLastExportAt('вчера'), null);
  assert.strictEqual(c.normalizeLastExportAt('2026-13-45T00:00:00Z'), null);
});

test('backupAgeDays: дни с бэкапа, null если не было', () => {
  const c = makeCtx('2026-02-15');
  assert.strictEqual(c.backupAgeDays(null), null);
  assert.strictEqual(c.backupAgeDays('мусор'), null);
  assert.strictEqual(c.backupAgeDays(new c.Date(2026, 1, 15, 8).toISOString()), 0);
  assert.strictEqual(c.backupAgeDays(new c.Date(2026, 1, 7, 12).toISOString()), 8);
  assert.strictEqual(c.backupAgeDays(new c.Date(2026, 0, 15, 12).toISOString()), 31);
});

test('hasUserData: пустая установка vs есть данные', () => {
  const c = makeCtx('2026-02-15');
  assert.strictEqual(c.hasUserData(), false);
  assert.strictEqual(c.hasUserData({ transactions: [{ id: 1 }] }), true);
  assert.strictEqual(c.hasUserData({ balances: [] , rates: {} }), false);
});

const DEBTS = () => [
  { id: 'loan', name: 'Кредит', balance: 1098937, rate: 36.5, minPayment: 42280 },
  { id: 'c1', name: 'Кредитка 1', balance: 510000, rate: 36, minPayment: 40800, kind: 'revolving' },
  { id: 'c2', name: 'Кредитка 2', balance: 60000, rate: 36, minPayment: 3000, graceUntil: '2027-01', kind: 'revolving' },
];

test('simulateDebtPayoff: декабрь минимумы, с января 200k — всё закрыто к 2027-10, кредитки раньше кредита', () => {
  const c = makeCtx('2026-12-04');
  const r = c.simulateDebtPayoff(DEBTS(), (mk, mins) => (mk === '2026-12' ? mins : 200000), '2026-12');
  assert.strictEqual(r.doneMonth, '2027-10');
  const by = Object.fromEntries(plain(r.debts).map(d => [d.id, d]));
  assert.strictEqual(by.c2.paidOff, '2027-01');
  assert.strictEqual(by.c2.interest, 0);
  assert.ok(by.c1.paidOff < by.loan.paidOff);
  assert.strictEqual(r.shortfallMonths, 0);
  const base = c.simulateMinimumOnly(DEBTS(), '2026-12');
  assert.ok(base.totalInterest > r.totalInterest * 3);
});

test('simulateDebtPayoff: льготный долг без платежей и процентов до дедлайна, в дедлайн гасится целиком', () => {
  const c = makeCtx('2026-12-04');
  const r = c.simulateDebtPayoff([{ id: 'g', balance: 60000, rate: 36, minPayment: 3000, graceUntil: '2027-02' }], 100000, '2026-12');
  const rows = plain(r.rows);
  assert.strictEqual(rows[0].left[0].balance, 0);
  assert.strictEqual(r.totalInterest, 0);
  const late = c.simulateDebtPayoff([{ id: 'g', balance: 60000, rate: 36, minPayment: 0, graceUntil: '2027-02' }], () => 0, '2026-12', 3);
  assert.strictEqual(plain(late.rows)[2].month, '2027-02');
  assert.strictEqual(late.shortfallMonths, 1);
});

test('simulateDebtPayoff: бюджет меньше минимумов — фиксирует нехватку', () => {
  const c = makeCtx('2026-12-04');
  const r = c.simulateDebtPayoff(DEBTS(), 50000, '2026-12', 2);
  assert.strictEqual(r.shortfallMonths, 2);
  assert.strictEqual(r.doneMonth, null);
});

test('debtPlan: досрочная часть сверх минимумов вычитается из свободного с месяца старта', () => {
  const s = budgetState();
  s.debtPlan = { monthlyBudget: 25000, startMonth: '2026-03' };
  assert.strictEqual(makeCtx('2026-02-15', s).free(), 55000);
  const c = makeCtx('2026-03-10', s);
  assert.strictEqual(c.debtPlanExtraMonthly(), 15000);
  assert.strictEqual(c.free(), 40000);
  assert.deepStrictEqual(plain(c.normalizeDebtPlan({ monthlyBudget: -5, startMonth: 'x' })), { monthlyBudget: 0, startMonth: null });
});
