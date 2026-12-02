# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Что это

Персональный финансовый трекер для одного пользователя (Daniel). Продукт: `index.html` (~10 150 строк, встроенные CSS и UI-JS) + `core.js` (~530 строк, чистая логика без DOM). Без сборки и без зависимостей в рантайме. Работает как PWA в Safari через GitHub Pages **и** как нативное iOS-приложение через Capacitor (те же файлы оборачиваются в WebView).

Полный контекст домена (финансовый профиль пользователя, бизнес-правила, схема `state`) в `PROJECT_CONTEXT.md`. **Перед любой нетривиальной правкой читай его целиком**, а не первые 50 строк.

> **Каноническая папка:** `/Users/Daniel/Documents/Claude/Projects/Fin track/` (с пробелом). На `~/Desktop/fintrack/` лежит устаревшая помойка с тремя параллельными версиями, там не редактировать.

## Команды

Сборки в обычном смысле нет, `index.html` и `core.js` редактируются напрямую.

```bash
npm test            # node --test tests/ (тесты core.js на node:test, без зависимостей)
npm run build       # копирует index.html, core.js, manifest.json, service-worker.js, icon.svg в dist/
npm run ios:init    # первый раз: ставит deps, добавляет ios-платформу, синкает
npm run ios:sync    # после правок: пересобирает dist/ и синкает в ios/
npm run ios:open    # build + sync + открыть Xcode workspace
```

Проверка синтаксиса inline-скриптов `index.html` перед коммитом (линтера нет):

```bash
node -e "
const fs = require('fs'), html = fs.readFileSync('index.html','utf8');
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
blocks.forEach((b,i)=>{ try { new Function(b); console.log('script #'+i+': OK'); }
  catch(e){ console.log('script #'+i+': ERROR - '+e.message); process.exit(1); } });
"
```

`core.js` подключён через `<script src>`, этот regex его не видит. Его синтаксис и логику проверяет `npm test`.

### Тесты

- `tests/core.test.js`: грузит `core.js` через `vm` с заглушкой `state` и подменённым `Date`. Покрыто: `parseAmount`, `toRub`/`fromRub`, календарь, `creditMonthlyEq`, `applyCreditPayment`, `simAfford`, `autoCategorize` + `userRules`, предикаты транзакций, `free`, `getSpendingPicture`, стрик в `getDisciplineSnapshot`, `importDedupKeys`, хелперы бэкапа.
- `tests/index.js`: однострочный `require`. Без него `node --test tests/` на Node 22 падает (каталог резолвится как модуль), не удалять.
- Новую чистую функцию клади в `core.js` и покрывай тестом там же. UI-код (`index.html`) тестами не покрыт.

## Deploy и кеш (критично)

При **любой** правке `index.html` или `core.js` ОБЯЗАТЕЛЬНО подними `CACHE_VERSION` в `service-worker.js` на +1 (смотри текущее значение в файле). Иначе iPhone с установленным PWA **никогда** не увидит изменения и будет крутить старую версию из кеша до удаления иконки. Самая частая забывалка проекта.

GitHub Pages деплоится автоматически из main: `git push` → ~1 минута → новая версия на `https://zeroid888.github.io/fin-track-/` (тире в конце имени репо не опечатка). На iPhone двойное открытие PWA: первый запуск регистрирует новый SW, второй отдаёт свежий `index.html`. Если не подтянулось, выгрузить PWA из памяти.

## Архитектура

Номеров строк здесь нет специально: файл растёт, ищи через `grep -n 'function имя' index.html core.js`.

### `core.js` и `index.html`

- `core.js`: классический скрипт (не модуль), объявляет глобальные функции, грузится `<script src="core.js">` ДО основного `<script>`. `state` читает только внутри функций, DOM не трогает (исключение: `toRub` показывает `alert` при битом курсе).
- `index.html`: `state`, `load`/`save`, миграции, весь UI, импорт, модалки, render-функции.
- Service worker отдаёт `core.js` по network-first, чтобы старый `core.js` из кеша не попал к свежему `index.html`.

### Один источник истины: `state`

Глобальный объект `state` (поиск `let state =` в `index.html`), целиком сериализуется в `localStorage['myfinance_v2']`. Схема в `PROJECT_CONTEXT.md`. Точки входа:

- `load()`: читает localStorage, валидирует через **whitelist `ALLOWED_KEYS`** (фантомные поля отбрасываются), **здесь же все миграции схемы**. Любое новое поле верхнего уровня `state` обязательно добавлять в `ALLOWED_KEYS`, иначе оно молча выкидывается при каждой загрузке. Текущий список: `incomes, expenses, transactions, credits, goals, habits, balances, rates, lastImport, userRules, avgCheckTarget, monthlyReviews, lastReviewSeen, lastExportAt`.
- `save()`: JSON с try/catch, алерт при QuotaExceededError, флаг `__SAVE_BLOCKED__` (ставит `load()` при битом JSON, битая копия уходит в `myfinance_v2_corrupted_<ts>`).
- `exportData()` / `importData()`: JSON-бэкап. Импорт валидирует типы структуры и отказывает со списком проблем.

### Карта функций

| Зона | Файл | Функции |
|---|---|---|
| Валюты, парсинг | `core.js` | `toRub`, `fromRub`, `parseAmount` |
| Форматирование, эскейп | `index.html` | `fmt`, `fmtCur`, `esc`, `safeId` |
| Календарь | `core.js` | `daysInMonth`, `daysLeftInMonth`, `daysPassedInMonth`, `monthKey`, `todayIso`, `normalizePayDays`, `clampToMonthDay`, `clampDayToMonth`, `incomeScheduleForMonth`, `creditChargeDatesInRange` |
| Месячный план | `core.js` | `FREQ_MULT`, `monthlyIncome`, `totalIncome`, `totalExpenses`, `activeCredits`, `creditMonthlyEq`, `applyCreditPayment`, `totalCredits`, `totalGoalsMonthly`, `habit*`, `totalPlannedCommitments`, `free` |
| Предикаты транзакций | `core.js` | `isTransferTx`, `isPlannedTx`, `isDailySpendTx`, `totalTransactionExpenses`, `totalTransactionIncome`, `averageDailyLifeSpend` |
| Дневной бюджет | `core.js` | `getSpendingPicture`, `dailyNorm`, `dailyRemaining`, `getDisciplineSnapshot`, `simAfford` |
| Earmark-доходы (только дисплей «план vs факт аренды») | `index.html` | `isEarmarkedIncome`, `earmarkedIncomeTotal`, `freeIncome`, `uncoveredExpensesTotal` |
| Cashflow snapshot (агрегатор для дашборда и health-score) | `index.html` | `getCashflowSnapshot` |
| Подтверждаемые списания | `index.html` | `findPendingDeductions` (последние 3 месяца), `applyDeduction`, `markDeductionPaidExternally`, `markDeductionSkipped`, `undoDeductionThisMonth`, аналоги для кредитов и доходов, `payCreditNow` |
| Дневная фиксация дохода | `index.html` | `logIncomeForToday`, `pushDailyIncomeTx` |
| Импорт CSV/PDF/XLSX | `index.html` + `core.js` | `importFile`, `parseTinkoff`, `applyImportAsHistory`, `applyImportAsMonthly`; в `core.js`: `CATEGORY_RULES`, `autoCategorize`, `importDedupKeys` |
| Бэкап | `index.html` + `core.js` | `exportData`, `importData`, `renderBackupReminder`; в `core.js`: `normalizeLastExportAt`, `backupAgeDays`, `hasUserData` |
| Итоги месяца | `index.html` | `computeMonthlyReview`, `renderMonthlyReviewBody`, `renderReviews` |
| Render | `index.html` | `renderAll`, `renderV2`, `renderDashboard`, `renderBalances`, `renderIncome`, `renderExpenses`, `renderHabits`, `renderCredits`, `renderGoals`, `renderTransactions`, `renderUpcomingCalendar`, `renderHealthScore`, `renderSparkAndStreaks`, `renderPacing`, `renderInsights`, `renderDisciplineBlock`, `renderPendingBanner`, `renderPendingEventsLists`, `renderLastEntryHint`, … |

Главный entrypoint UI: `renderAll()`, вызывается после каждой мутации state.

### Два render-стека

`renderAll` (старый, вызывается отовсюду) и `renderV2` сосуществуют, `renderAll` в конце зовёт `renderV2`. Не предполагай, что какой-то из них «канон». Правишь дашборд, проверь отображение в обоих.

### Модель дневного бюджета

Два числа, оба из `getSpendingPicture()` в `core.js`, других формул дневного бюджета нет:

- **Норма дня** (`dailyNorm`) = `max(0, free()) / daysInMonth()`. Постоянна в течение месяца. От неё считаются все вердикты «в норме / сверх нормы»: плитки «Сегодня/Вчера», линия спарклайна, разбор дня, серия, темп, инсайты, бар на главной карточке, карточка привычек, блок дисциплины.
- **Остаток на день** (`dailyRemaining`) = `max(0, free() - потрачено за месяц) / daysLeftInMonth()`. Адаптивный. Показывается большой цифрой на главной карточке и в симуляторе покупки.
- `free()` = доход минус все месячные обязательства (расходы, кредиты, цели, привычки), без earmark-прогона.
- «Потрачено» = только импульсные траты (`isDailySpendTx`): без переводов между своими и без проведённых плановых обязательств.
- Серия «дней подряд в норме» одна: `getDisciplineSnapshot().streak` (завершённые дни со вчера назад, в пределах месяца).

### Бэкап и напоминание

- `state.lastExportAt` (ISO | null): ставится в `exportData()` после успешного `a.click()`. Миграция в `load()` через `normalizeLastExportAt()`. При `importData()` берётся более поздняя дата из файла и с устройства.
- `#backup-banner` на дашборде (`renderBackupReminder()`, работает в обоих стеках): показывается, если есть данные и бэкапа не было или прошло больше 7 дней.
- «Советы → Бэкап»: строка `#backup-last-line` с датой последнего бэкапа, красная после 7 дней.

### PWA / Capacitor

- `service-worker.js`: navigate network-first, `core.js` network-first, остальная статика cache-first. Cross-origin (CDN) **умышленно не кеширует**.
- `manifest.json`: описание PWA для «Добавить на экран Домой».
- Capacitor (`capacitor.config.json`, appId `com.daniel.fintrack`): `npm run build` кладёт файлы в `dist/`, они оборачиваются в iOS WebView. На iOS service worker не используется.

### Внешние библиотеки

Грузятся **только при необходимости** через `ensurePapa`/`ensureXLSX`/`ensurePdfJs` (поиск `ensureLib` в начале первого `<script>`): PapaParse, XLSX, pdf.js. Источники `cdn.jsdelivr.net` с фоллбэком на `unpkg.com`. SRI-хешей нет, это вектор подмены. `importFile()` async, библиотеки подгружаются ДО парсинга.

### Импорт банковских выписок

**Контракт:** Daniel ведёт `state.incomes` (зарплаты с payDays) и `state.expenses` (постоянные траты) **сам, на iPhone**. Импорт их **никогда** не трогает, пишет только в `state.transactions`. Чекбокс «доходы» (`importInclInc`) по умолчанию `false`.

- **`state.userRules`** (`{key, cat, createdAt, updatedAt?}[]`): пользовательские правила автокатегоризации, приоритет над `CATEGORY_RULES`. Редактируются через «Переразметить контрагентов» в превью импорта. Есть в `ALLOWED_KEYS`.
- **`CATEGORY_RULES`** (`core.js`): порядок важен, первое совпадение выигрывает, специфичные ключи выше. Разрулённые ловушки: `'газ'` пожирает «маГАЗин» → `'газпром межрег'` / ` газ ` с пробелами; `'самокат'` → еда (доставка), `'самокаты'` → транспорт; `'метро'` → метрополитен, `'метро cash'` → еда. Покрыто тестами.
- **Дедуп в `applyImportAsHistory`** через `importDedupKeys()`: точный `${date}|${name}|${amt}|${type}` + смягчённый `${date}|${amt}|${type}` без имени. Смягчённый ловит «ручная запись vs выписка с другим описанием», ценой: две разные траты одной суммой в один день, одна ложно пропустится.
- **Фильтр по дате**: `#imp-cutoff-date`, дефолт `getLastTransactionDate()`, берём `date < cutoff`. `#imp-cutoff-disable` отключает.
- «✓ Применить СРЕДНИЕ» спрятана под `<details>`: перезаписывает `state.expenses`/`incomes`, только для первой настройки. Основная кнопка «📜 Дополнить пропущенные дни».

## Инварианты, которые нельзя нарушать

(полный список в `PROJECT_CONTEXT.md`)

1. **Все суммы в `transactions[].amount` хранятся в ₽.** Оригинал в `nativeAmount` + `nativeCurrency`.
2. **Конвертация валют только через `toRub()` / `fromRub()`** с курсами из `state.rates`. Никогда `amount * 90` напрямую.
3. **Любое изменение `state` без миграции в `load()` = потеря пользовательских данных.** Особенно при переименовании полей.
4. **Никаких silent-deductions.** Движение по балансу только через UI-подтверждение (модалка pending events).
5. **Цвета только через CSS-переменные `:root`.** Никаких новых HEX в JS. Доступные: `--accent` (норма), `--accent2` (перебор/долг), `--good` (sage), `--surface`, `--surface2`, `--surface3`, `--border`, `--border-soft`, `--text`, `--muted`, `--bg-soft`, `--bg2`, `--line`, `--faint`, `--accent3`. Палитра тёплый монохром, переключается между тёмной/светлой темами. Исключение: стек-бар балансов в `renderBalances` с зашитой палитрой сегментов.
6. **Тон сообщений:** прямой, без «возможно» / «обратите внимание». Если плохо, сказать «плохо».
7. **ResizeObserver-warning suppressor** в начале первого `<script>` НЕ удалять. Глушит «ResizeObserver loop limit exceeded» в Safari.

## Точки повышенной хрупкости

AUDIT-метки в коде, одна строка:
```
// AUDIT P0-N [FIXED YYYY-MM-DD] | что сделано
```
Все P0 закрыты (`grep -n 'AUDIT' index.html core.js`). Метка без `FIXED` = открытая проблема.

**Что осталось НЕ исправленным** (проверено по коду на 2026-12-02), чини при касании, не маскируй:

- **AUDIT P1-1, `FREQ_MULT.daily = 30`** (`core.js`): ежедневный доход в месячном плане всегда ×30. Февраль переоценивается ~7%, 31-дневные месяцы недооцениваются ~3%.
- **Магическое `/ 30`** рядом с честным `daysInMonth()`: `habitDailyCost` (`core.js`), `habitAffordability` и `renderHabits` (`index.html`). Норма дня при этом считается от `daysInMonth()`, цифры привычек с ней не сходятся на 28/31-дневных месяцах.
- **Кредитные платежи без транзакции:** `payCreditNow` и `applyCreditDeduction` уменьшают баланс и тело долга, но не пишут запись в `state.transactions` (в отличие от `applyDeduction`). Платёж не виден в ленте и факте месяца.
- **Остатки P0-17 (XSS):** основной проход `esc()` сделан, но без эскейпа остались имена балансов в превью перевода (`updateConvertPreview`, `preview.innerHTML`) и `srcBal.name` в мета-строке `renderCredits`.
- **HEX в JS:** в inline-стилях render-функций остались `#ff9f4f`, `#ff5a5a` и др. (~105 вхождений после `let state`, не считая палитры стек-бара). Новые не добавлять, при касании заменять на `var(--...)`.
- **AUDIT P2/info `computeHealthScore`:** пороги эвристические, без источника.
- **Курсы по умолчанию** `USD/USDT = 75` (снимок на май 2026), автообновления нет, курс правится вручную во вкладке «Балансы».
- **SRI** на CDN-библиотеках нет (см. «Внешние библиотеки»).

Снимок перед правками это git (`git stash` / ветка / коммит). Локальные `index.backup-*.html` в репо больше не лежат: старые перенесены в `../_archive/fin-track-backups/`, паттерн в `.gitignore`.

## Git workflow

- Репозиторий: `github.com/zeroid888/fin-track-` (тире на конце часть имени).
- `git config user.email` локально настроен на `daniel.chumak@yahoo.com` (не глобально).
- Ветка одна: `main`. Force-push в анамнезе есть, старые клоны могут разойтись с origin.
- Перед push: подними `CACHE_VERSION`, прогони синтаксис и `npm test`.
- Сообщения коммитов на русском: `feat:` / `fix:` / `refactor:` / `docs:`. Последняя строка: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Не относится к коду, но лежит в репо

- `items.csv` (~700 KB, untracked) + `scripts/generate_items.py`: каталог «эпических» предметов для геймификации трат, в `index.html` не интегрирован.
- `code-review.html`: интерактивный отчёт по находкам код-ревью 14.05.2026, untracked.
- `fintrack-audit.html`: старый отчёт ревью весны 2026, untracked.
- `docs/`: служебные заметки.
- `.claude/worktrees/`: служебная папка Claude Code, в `.gitignore`.
