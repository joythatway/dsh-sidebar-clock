// Normalize the two DeepSeek balance sources without losing their meaning.
//
// DSH's "充值余额" card is the topped-up wallet balance. DeepSeek's total
// balance is topped-up + granted (bonus) balance. The clock must not silently
// subtract one from the other or round the primary display to two decimals.

const SCALE = 100000000

export function money(value) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  return Math.round(n * SCALE) / SCALE
}

export function pickBalanceInfo(infos) {
  if (!Array.isArray(infos) || infos.length === 0) return null
  const amount = (x) => money(x && x.total_balance) ?? -Infinity
  return infos.find((x) => x && x.currency === 'CNY' && amount(x) > 0)
    || infos.find((x) => amount(x) > 0)
    || infos.find((x) => x && x.currency === 'CNY')
    || infos[0]
}

/** Parse DeepSeek's /user/balance response. */
export function parseApiKeyBalance(data) {
  const info = pickBalanceInfo(data && data.balance_infos)
  const total = money(info && info.total_balance)
  if (total === null) return { ok: false, error: '余额接口返回结构异常' }

  let recharge = money(info.topped_up_balance)
  let bonus = money(info.granted_balance)
  // Only trust the split when both parts are present and reconcile with total.
  if (recharge === null || bonus === null || Math.abs(recharge + bonus - total) > 1e-8) {
    recharge = null
    bonus = null
  }
  return {
    ok: true,
    total,
    recharge,
    bonus,
    currency: String(info.currency || 'CNY').toUpperCase(),
  }
}

/** Parse DSH's account balance response (normal wallets + bonus wallets). */
export function parseAccountBalance(result) {
  if (!result) return { ok: false, error: '未登录 DeepSeek 账号（没有账号凭据）' }
  if (result.status !== 'ready') {
    return { ok: false, error: '账号余额接口未就绪（' + String(result.status || 'unknown') + '）' }
  }

  const normalRaw = Array.isArray(result.value) ? result.value : []
  const bonusRaw = Array.isArray(result.bonusWallets) ? result.bonusWallets : []
  const normal = normalRaw.filter((wallet) => wallet && money(wallet.balance) !== null)
  const bonusWallets = bonusRaw.filter((wallet) => wallet && money(wallet.balance) !== null)
  const all = normal.concat(bonusWallets)
  if (all.length === 0) return { ok: false, error: '账号没有可用的余额钱包' }

  const currencyOf = (wallet) => String((wallet && wallet.currency) || 'CNY').toUpperCase()
  const nonzero = all.filter((wallet) => Number(wallet.balance) > 0)
  const picked = nonzero.find((wallet) => currencyOf(wallet) === 'CNY')
    || nonzero[0]
    || all.find((wallet) => currencyOf(wallet) === 'CNY')
    || all[0]
  const currency = currencyOf(picked)
  const sum = (wallets) => money(wallets
    .filter((wallet) => currencyOf(wallet) === currency)
    .reduce((total, wallet) => total + Number(wallet.balance), 0))

  const recharge = sum(normal)
  const bonus = sum(bonusWallets)
  return {
    ok: true,
    total: money(recharge + bonus),
    recharge,
    bonus,
    currency,
  }
}

/** The primary value shown in the clock. Prefer recharge to match DSH settings. */
export function primaryBalance(result) {
  if (result && result.recharge !== null && result.recharge !== undefined) {
    return { amount: result.recharge, basis: 'recharge' }
  }
  return { amount: result ? result.total : null, basis: 'total' }
}

function truncateToCents(value) {
  const units = Math.round(Math.abs(Number(value)) * SCALE)
  const cents = Math.floor(units / 1000000)
  const whole = Math.floor(cents / 100)
  const fraction = String(cents % 100).padStart(2, '0')
  return whole.toLocaleString() + '.' + fraction
}

function roundHalfUpToCents(value) {
  const units = Math.round(Math.abs(Number(value)) * SCALE)
  const cents = Math.floor((units + 500000) / 1000000)
  const whole = Math.floor(cents / 100)
  const fraction = String(cents % 100).padStart(2, '0')
  return whole.toLocaleString() + '.' + fraction
}

/**
 * Match DSH's own settings card formatting exactly:
 *  0 -> ¥0.00, positive below 0.01 -> <¥0.01,
 *  positive amounts -> two decimals rounded DOWN, with thousands separators.
 */
export function formatBalance(value, currency = 'CNY') {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  const symbol = String(currency || 'CNY').toUpperCase() === 'CNY' ? '¥' : '$'
  if (n === 0) return symbol + '0.00'
  if (n < 0) {
    const abs = Math.abs(n)
    return '-' + symbol + (abs < 0.01 ? '0.01' : roundHalfUpToCents(abs))
  }
  if (n < 0.01) return '<' + symbol + '0.01'
  return symbol + truncateToCents(n)
}
