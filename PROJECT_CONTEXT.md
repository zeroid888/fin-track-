# Fin track — контекст проекта

## Что это

Персональный финансовый трекер для одного пользователя (Daniel). `index.html` (UI, встроенные CSS и JS) + `core.js` (чистая логика), без сборки и без зависимостей в рантайме. Всё работает локально в браузере, данные хранятся в `localStorage` под ключом `myfinance_v2`. На iPhone: PWA с GitHub Pages или iOS-приложение через Capacitor.

## Кто пользователь

Daniel, по его собственным словам — «финансово неграмотен». Цели:
- Видеть все доходы и расходы в одном месте.
- Понимать, сколько можно тратить в день, чтобы влезать в месяц и гасить кредиты.
- Получить «средний чек жизни», чтобы понимать, где можно подкорректировать.
- Расти в доходах.

Поэтому интерфейс должен быть на русском, без жаргона, с подсказками и без скрытых автоматических действий с деньгами.

## Финансовый профиль (на 2026-04, цифры могли устареть)

- **Доходы:**
  - Зарплата 175 000₽, два раза в месяц (5 и 20 числа) — итого ~350 000₽/мес.
  - Bitzone — пассивный, **в USDT**, ~30₮/день, льётся на счёт «BitZone's».
  - От тимлида — ежедневно, **в USD**, $30–40/день.
- **Балансы:** рублёвый осевой счёт + крипто-накопительный «BitZone's» (USDT).
- **Кредиты / обязательные расходы:** аренда списывается с BitZone's раз в месяц 2-го числа (~987₮).
- **Привычки:** разная частота — спорт каждый день, массаж раз в неделю, шоппинг 2 раза в месяц.

## Технический стек и архитектура

- **Каноническая папка:** `/Users/Daniel/Documents/Claude/Projects/Fin track/` (с пробелом). `~/Desktop/fintrack/` устарела, там не редактировать.
- **Файлы:** `index.html` (~10 150 строк: state, `load`/`save`, миграции, UI, импорт) и `core.js` (~530 строк: валюты, календарь, месячный план, предикаты транзакций, дневной бюджет, автокатегоризация, хелперы бэкапа). `core.js` грузится `<script src>` до основного скрипта, функции глобальные.
- **Тесты:** `npm test` (= `node --test tests/`), `tests/core.test.js` на `node:test`, `core.js` грузится через `vm`.
- **Без сборки** — vanilla HTML/CSS/JS. `npm run build` нужен только для Capacitor (копирует файлы в `dist/`).
- **PWA:** `service-worker.js`, при любой правке `index.html`/`core.js` поднимать `CACHE_VERSION`.
- **Хранилище:** `localStorage['myfinance_v2']`. Ключи верхнего уровня ограничены whitelist `ALLOWED_KEYS` в `load()`: новое поле без добавления туда молча удаляется.
- **Локаль:** ru-RU, даты в ISO (YYYY-MM-DD).
- **Структура `state`** (сверено с дефолтом и `ALLOWED_KEYS`, основные поля):
  ```js
  {
    incomes: [{ id, name, amount, currency:'RUB|USD|USDT', type, freq, payDays:[], balanceId?, earmarkedFor?, paidLog:[], skippedPayDates:[] }],
    expenses: [{ id, name, amount, type, cat, payDay?, endDate?, balanceId?, balanceDeductPerMonth?, deductionLog:[], skippedMonths:[] }],
    transactions: [{ id, date, name, amount /* ₽ */, cat, type:'income|expense', incomeId?, balanceId?, balanceDeducted?, balanceCurrency?, nativeAmount?, nativeCurrency?, source?, transferPairId? }],
    credits: [{ id, name, kind?, monthly, total, principal, paidTotal, rate, term, termUnit, freq, payDay?, payDays?, anchorDate?, balanceId?, paused?, deductionLog:[], skippedMonths:[] }],
    goals: [{ id, name, emoji, target, saved, monthly, deadline, paused?, completed? }],
    habits: [{ id, name, emoji, cost, freq:'daily|weekdays|weekly|biweekly|semimonthly|monthly', cat, active }],
    balances: [{ id, name, emoji, amount, currency, kind?:'credit-card', limit? }],
    rates: { USD: 75, USDT: 75 },   // дефолт первой установки, дальше правится вручную
    lastImport: null,
    userRules: [{ key, cat, createdAt, updatedAt? }],  // правила автокатегоризации, приоритет над CATEGORY_RULES
    avgCheckTarget: null,            // ₽/день, целевой средний чек; null = считать из истории
    monthlyReviews: {},              // 'YYYY-MM' → замороженный итог месяца (computeMonthlyReview)
    lastReviewSeen: null,            // 'YYYY-MM', для какого месяца уже показана авто-модалка итога
    lastExportAt: null               // ISO-время последнего exportData(); null = бэкапа не было
  }
  ```
- **Дневной бюджет:** «Норма дня» = `max(0, free()) / дней в месяце`, «Остаток на день» = `max(0, free() − импульсные траты месяца) / дней до конца месяца`. Обе величины из `getSpendingPicture()` в `core.js`. Вердикты «в норме / сверх нормы» считаются от нормы дня.
- **Бэкап:** `exportData()` пишет `lastExportAt`; баннер на дашборде, если бэкапа не было или прошло больше 7 дней.

## Соглашения, которые нельзя нарушать

1. **Все суммы в `transactions[].amount` хранятся в ₽.** Если транзакция была в USDT/USD, оригинал кладётся в `nativeAmount` + `nativeCurrency`, в `amount` — конвертация в ₽.
2. **Никогда не удалять и не переименовывать поля `state` без миграции в `load()`** — сохранённые данные пользователя не должны теряться.
3. **Любое движение по балансу — только с подтверждения пользователя.** Никаких silent-deductions. Если по графику пора списать аренду — показать модалку с выбором «списать / уже сам оплатил / пропустить месяц».
4. **Конвертация валют — только через `toRub(amount, cur)` и `fromRub(rubAmount, cur)`** с курсами из `state.rates`.
5. **Цвета:** только CSS-переменные `:root` (`--accent` норма, `--accent2` перебор/долг, `--good`, `--muted` и др.), новых HEX в JS не добавлять.
6. **Тон сообщений:** прямой, по делу, без «возможно» и «может быть». Если плохо — сказать «плохо», а не «обратите внимание».

## Главные функции (где что искать)

| Зона | Функции |
|---|---|
| Дашборд | `renderDashboard`, `renderHealthScore`, `renderSparkAndStreaks`, `renderUpcomingCalendar` |
| Денежный поток (`core.js`) | `free`, `getSpendingPicture`, `dailyNorm` (норма дня), `dailyRemaining` (остаток на день), `getDisciplineSnapshot`, `totalIncome`, `monthlyIncome`, `totalExpenses`, `totalCredits`, `totalHabitsMonthly` |
| Cashflow snapshot (`index.html`) | `getCashflowSnapshot` |
| Привычки | `addHabit`, `habitAffordability` (`index.html`); `habitMonthlyCost`, `habitOccurrencesPerMonth` (`core.js`) |
| Авто-списания | `findPendingDeductions`, `applyDeduction`, `markDeductionPaidExternally`, `markDeductionSkipped`, `undoDeductionThisMonth` |
| Доход за день | `logIncomeForToday` (Bitzone, тимлид) |
| Здоровье | `computeHealthScore` — жёсткие потолки если кредиты ≥ доходов |
| Импорт выписок | `importFile`, `applyImportAsHistory` (`index.html`); `CATEGORY_RULES`, `autoCategorize`, `importDedupKeys` (`core.js`) |
| Бэкап | `exportData`, `importData`, `renderBackupReminder` |

Функции ищи через `grep -n 'function имя' index.html core.js`.

## Известные ограничения / TODO

- Нет облачной синхронизации — данные живут только в браузере конкретного устройства. Бэкап через «Экспорт», дашборд напоминает, если бэкапа не было больше 7 дней.
- Курсы валют обновляются вручную на вкладке «Балансы».
- Нет push-напоминаний — пользователь должен сам открывать приложение, чтобы зафиксировать дневной доход и пройти модалку плановых списаний.

---

# Готовый промт для нового чата

Скопируй и вставь в начало нового разговора с Claude:

```
У меня есть персональный финансовый трекер: index.html + core.js в папке
/Users/Daniel/Documents/Claude/Projects/Fin track/

Это vanilla HTML/CSS/JS, без сборки и зависимостей, данные в localStorage
под ключом myfinance_v2. Интерфейс на русском, я — пользователь, сам
финансово неграмотный, поэтому всё должно быть простым и понятным.

Мой финансовый профиль (на 2026-04):
- Зарплата 175 000₽ × 2 раза в месяц (5 и 20)
- Bitzone — ~30 USDT/день (пассив), льётся на счёт «BitZone's»
- Тимлид — $30–40/день (USD)
- Аренда ~987 USDT в месяц, списывается с BitZone's 2-го числа
- Балансы: рублёвый осевой + крипто-накопительный BitZone's

Соглашения по коду:
1. Все суммы в transactions[].amount — в ₽. Если транзакция была в
   валюте, оригинал в nativeAmount + nativeCurrency.
2. Никаких изменений state без миграции в load() — сохранённые данные
   терять нельзя.
3. Деньги по балансу двигаются только с подтверждения пользователя.
4. Конвертация только через toRub() / fromRub() с курсами из state.rates.
5. Тон сообщений прямой, без «возможно» и «может быть».

Перед правками — прочитай PROJECT_CONTEXT.md в той же папке для деталей.
Перед изменениями state — прочитай функцию load() и добавь миграцию.
Новое поле state — добавь в ALLOWED_KEYS в load().
После правок — проверь синтаксис JS через node -e (каждый <script>
блок скорми new Function), прогони npm test, подними CACHE_VERSION
в service-worker.js.

Что нужно сделать: <тут описать задачу>
```

## Если нужно стартовать с нуля на новом устройстве

1. Открой PWA (`https://zeroid888.github.io/fin-track-/`) или iOS-сборку. Если есть JSON-бэкап — «Импорт» и дальше шаги не нужны.
2. Заведи балансы: рублёвый счёт + BitZone's (USDT).
3. Заведи доходы: ЗП 5/20, Bitzone (USDT, ежедневно, привязка к BitZone's), тимлид (USD, ежедневно).
4. Заведи аренду в «Расходы»: сумма в ₽, payDay=2, привяжи к BitZone's.
5. Заведи привычки с правильной частотой (спорт=daily, массаж=weekly и т.д.).
6. Каждый день нажимай «＋ Зафиксировать сегодня» у Bitzone и тимлида — балансы обновятся, доход за месяц подтянется.
7. В начале месяца модалка предложит подтвердить списание аренды.
