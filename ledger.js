// Sidebar clock balance observations.
//
// DeepSeek exposes the current balance, not an itemized daily bill. We keep a
// deliberately small ledger: a decrease between observations is usage, while
// an increase is a recharge / bonus and never cancels already observed usage.
// Amounts are stored as integer 1e-8 yuan units so additions stay exact.

export const SCALE = 100000000
export const GAP_MS = 10 * 60 * 1000

export function moneyUnits(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) throw new Error('余额不是有效数字')
  const units = Math.round(n * SCALE)
  if (!Number.isSafeInteger(units)) throw new Error('余额超出可记账范围')
  return units
}

export function beijingDay(time = Date.now()) {
  const d = new Date(Number(time) + 8 * 3600000)
  if (!Number.isFinite(d.getTime())) throw new Error('无效的观测时间')
  return d.toISOString().slice(0, 10)
}

export function startOfDay(day) {
  const value = Date.parse(String(day) + 'T00:00:00+08:00')
  if (!Number.isFinite(value)) throw new Error('无效的记账日期')
  return value
}

export function createLedger() {
  return { version: 1, active: null, books: {}, updatedAt: Date.now(), source: 'sidebar-clock' }
}

function integer(value) {
  const n = Number(value)
  return Number.isSafeInteger(n) ? n : 0
}

/** Copy the usable part of the whale widget's accounting book once, on first run. */
export function importLegacyLedger(legacy, now = Date.now()) {
  const ledger = createLedger()
  ledger.updatedAt = now
  ledger.source = 'migrated-from-dsh-whale-widget'
  const accounting = legacy && legacy.accounting
  if (!accounting || accounting.version !== 1 || !accounting.books) return ledger

  for (const [context, sourceBook] of Object.entries(accounting.books)) {
    if (!sourceBook || !sourceBook.days || !/^[a-zA-Z0-9_-]{1,120}$/.test(context)) continue
    const currency = String(sourceBook.currency || 'CNY').toUpperCase()
    if (!/^[A-Z]{3}$/.test(currency)) continue
    const book = { currency, days: {}, lastAt: integer(sourceBook.lastAt) }
    for (const [day, sourceRow] of Object.entries(sourceBook.days)) {
      if (!sourceRow || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue
      const row = {
        day,
        firstAt: integer(sourceRow.firstAt),
        lastAt: integer(sourceRow.lastAt),
        openingUnits: integer(sourceRow.openingUnits),
        lastUnits: integer(sourceRow.lastUnits),
        debitUnits: integer(sourceRow.debitUnits),
        creditUnits: integer(sourceRow.creditUnits),
      }
      if (sourceRow.correction && typeof sourceRow.correction === 'object') {
        row.correction = {
          at: integer(sourceRow.correction.at),
          amountUnits: integer(sourceRow.correction.amountUnits),
          debitUnits: integer(sourceRow.correction.debitUnits),
          creditUnits: integer(sourceRow.correction.creditUnits),
          otherDebitsUnits: integer(sourceRow.correction.otherDebitsUnits),
        }
      }
      if (sourceRow.incomplete === true) row.incomplete = true
      book.days[day] = row
      if (row.lastAt > book.lastAt) book.lastAt = row.lastAt
    }
    ledger.books[context] = book
  }
  if (typeof accounting.active === 'string' && ledger.books[accounting.active]) {
    ledger.active = accounting.active
  }
  return ledger
}

function observedUnits(row) {
  const correction = row.correction
  return correction
    ? correction.amountUnits + row.debitUnits - correction.debitUnits
    : row.debitUnits
}

/** Summary of one Beijing calendar day. `partial` means some of the day was not observed. */
export function daySummary(book, day, now = Date.now()) {
  const row = book && book.days && book.days[day]
  if (!row) return null
  const start = startOfDay(day)
  const leadingGap = Number.isFinite(row.firstAt) && row.firstAt > 0 ? row.firstAt - start : Infinity
  const partial = row.incomplete === true || leadingGap > GAP_MS
  return {
    day,
    amount: Math.max(0, observedUnits(row)) / SCALE,
    amountUnits: Math.max(0, observedUnits(row)),
    currency: book.currency,
    partial,
    firstAt: row.firstAt || null,
    lastAt: row.lastAt || null,
  }
}

export function todaySummary(ledger, now = Date.now()) {
  const book = ledger && ledger.active && ledger.books && ledger.books[ledger.active]
  return book ? daySummary(book, beijingDay(now), now) : null
}

/**
 * Record one balance observation. Returns the summary after the update.
 * `scope` identifies the billing account/key; switching account starts a
 * separate book so one wallet's balance is never subtracted from another's.
 */
export function observeBalance(ledger, snapshot) {
  const at = Number(snapshot.at ?? Date.now())
  const units = moneyUnits(snapshot.balance)
  const currency = String(snapshot.currency || 'CNY').toUpperCase()
  const scope = String(snapshot.scope || '')
  if (!Number.isFinite(at)) throw new Error('无效的观测时间')
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error('余额币种无效')
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(scope)) throw new Error('账户标识无效')

  const context = scope + '-' + currency
  if (!ledger.books || typeof ledger.books !== 'object') ledger.books = {}
  let book = ledger.books[context]
  if (!book) book = ledger.books[context] = { currency, days: {}, lastAt: 0 }
  if (!book.days || typeof book.days !== 'object') book.days = {}

  // A delayed response must not be mistaken for a fresh drop.
  if (book.lastAt && at <= book.lastAt) {
    return daySummary(book, beijingDay(book.lastAt), at)
  }

  ledger.active = context
  ledger.updatedAt = at
  const day = beijingDay(at)

  if (!book.days[day]) {
    book.days[day] = {
      day,
      firstAt: at,
      lastAt: at,
      openingUnits: units,
      lastUnits: units,
      debitUnits: 0,
      creditUnits: 0,
    }
  } else {
    const row = book.days[day]
    if (row.lastAt && at - row.lastAt > GAP_MS) row.incomplete = true
    const delta = row.lastUnits - units
    if (delta > 0) row.debitUnits += delta
    if (delta < 0) row.creditUnits -= delta
    row.lastUnits = units
    row.lastAt = at
  }
  book.lastAt = at
  return daySummary(book, day, at)
}
