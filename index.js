// Sidebar clock — host half.
//
// Supplies the same billing window used by "谷价时发送", queries DeepSeek
// balance from the host (never exposing credentials to the browser), and keeps
// a minimal balance-change ledger for today's observed usage.

import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  createLedger, importLegacyLedger, observeBalance, todaySummary,
} from './ledger.js'

// Locally, when both plugins are installed from this workspace, the schedule
// is read from the same module used by "谷价时发送". A standalone checkout or
// package has no sibling directory, so it uses the bundled snapshot below.
const schedule = await (async () => {
  try {
    return await import('../offpeak-board/window.js')
  } catch (error) {
    if (!error || error.code !== 'ERR_MODULE_NOT_FOUND') throw error
    return import('./schedule/window.js')
  }
})()
const { isPeak, offPeakStartAt, peakStartAt } = schedule

export const name = 'sidebar-clock'
export const inject = ['webServer', 'credentials', 'connection']

const PREFIX = '/api/sidebar-clock'
const BALANCE_URL = 'https://api.deepseek.com/user/balance'
const LOW_BALANCE = 5
const POLL_MS = 60_000
const CACHE_MS = 55_000
const FAIL_CACHE_MS = 10_000
const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh')
const DATA_DIR = join(DSH_HOME, 'sidebar-clock')
const LEDGER_PATH = join(DATA_DIR, 'ledger.json')
const LEGACY_PATH = join(DSH_HOME, '.dshw-usage.json')

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function shortError(error) {
  const message = error && error.message ? error.message : String(error)
  return message.replace(/\s+/g, ' ').slice(0, 180)
}

function hashScope(value) {
  return createHash('sha256').update(String(value)).digest('hex').slice(0, 24)
}

function num(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function pickBalanceInfo(infos) {
  if (!Array.isArray(infos) || infos.length === 0) return null
  const amount = (x) => num(x && x.total_balance) ?? -Infinity
  return infos.find((x) => x && x.currency === 'CNY' && amount(x) > 0)
    || infos.find((x) => amount(x) > 0)
    || infos.find((x) => x && x.currency === 'CNY')
    || infos[0]
}

async function withTimeout(promise, ms, message) {
  let timer
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function readApiKey(ctx) {
  let lastError = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const service = ctx.credentials
        || (typeof ctx.get === 'function' ? ctx.get('credentials') : null)
      if (!service || typeof service.resolve !== 'function') throw new Error('凭据服务尚未就绪')
      const cred = await service.resolve('DEEPSEEK_API_KEY')
      const token = typeof cred === 'string' ? cred : cred && cred.value
      return { token: token ? String(token) : null, error: null }
    } catch (error) {
      lastError = error
      if (attempt === 0) await delay(500)
    }
  }
  return { token: null, error: lastError }
}

async function fetchApiKeyBalance(token) {
  let lastError = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(BALANCE_URL, {
        headers: { Authorization: 'Bearer ' + token },
        signal: AbortSignal.timeout(8000),
      })
      if (!res.ok) {
        const error = new Error('HTTP ' + res.status)
        error.permanent = res.status >= 400 && res.status < 500
        throw error
      }
      let data
      try { data = await res.json() } catch { throw new Error('余额接口返回不是合法 JSON') }
      const info = pickBalanceInfo(data && data.balance_infos)
      const total = num(info && info.total_balance)
      if (total === null) throw new Error('余额接口返回结构异常')
      return {
        ok: true,
        amount: total,
        currency: String(info.currency || 'CNY').toUpperCase(),
        scope: hashScope(token),
        source: 'api-key',
      }
    } catch (error) {
      lastError = error
      if (error && error.permanent) break
      if (attempt === 0) await delay(400)
    }
  }
  return { ok: false, error: 'API Key 余额请求失败：' + shortError(lastError) }
}

async function fetchAccountBalance(ctx) {
  const account = typeof ctx.get === 'function' ? ctx.get('deepseekAccount') : null
  if (!account || typeof account.getBalance !== 'function') {
    return { ok: false, error: '当前 DSH 没有可用的账号余额服务' }
  }

  let accountId = null
  try {
    const state = typeof account.getState === 'function' ? account.getState() : null
    accountId = state && (state.userId || (state.profile && state.profile.userId)) || null
  } catch {
    accountId = null
  }

  let result
  try {
    result = await withTimeout(account.getBalance({
      version: String(process.env.DSH_CLIENT_VERSION || process.env.DSH_VERSION || '') || 'unknown',
      locale: String(process.env.DSH_LOCALE || '') || 'zh_CN',
      timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
    }), 6000, '账号余额请求超时')
  } catch (error) {
    return { ok: false, error: '账号余额请求失败：' + shortError(error) }
  }

  if (!result) return { ok: false, error: '未登录 DeepSeek 账号（没有账号凭据）' }
  if (result.status !== 'ready') {
    return { ok: false, error: '账号余额接口未就绪（' + String(result.status || 'unknown') + '）' }
  }

  const normalRaw = Array.isArray(result.value) ? result.value : []
  const bonusRaw = Array.isArray(result.bonusWallets) ? result.bonusWallets : []
  const normal = normalRaw.filter((wallet) => wallet && num(wallet.balance) !== null)
  const bonus = bonusRaw.filter((wallet) => wallet && num(wallet.balance) !== null)
  const all = normal.concat(bonus)
  if (all.length === 0) return { ok: false, error: '账号没有可用的余额钱包' }

  const currencyOf = (wallet) => String((wallet && wallet.currency) || 'CNY').toUpperCase()
  const nonzero = all.filter((wallet) => Number(wallet.balance) > 0)
  const picked = nonzero.find((wallet) => currencyOf(wallet) === 'CNY')
    || nonzero[0]
    || all.find((wallet) => currencyOf(wallet) === 'CNY')
    || all[0]
  const currency = currencyOf(picked)
  const sum = (wallets) => wallets
    .filter((wallet) => currencyOf(wallet) === currency)
    .reduce((total, wallet) => total + Number(wallet.balance), 0)

  return {
    ok: true,
    amount: Number((sum(normal) + sum(bonus)).toFixed(6)),
    currency,
    scope: hashScope('dsh-account:' + (accountId === null ? 'default' : String(accountId))),
    source: 'dsh-account',
  }
}

async function fetchBalance(ctx) {
  const key = await readApiKey(ctx)
  let keyError = null
  if (key.token) {
    const api = await fetchApiKeyBalance(key.token)
    if (api.ok) return api
    keyError = api.error
  } else {
    keyError = key.error ? '读取 DeepSeek 凭据失败' : null
  }

  const account = await fetchAccountBalance(ctx)
  if (account.ok) return account

  const parts = []
  if (keyError) parts.push(keyError)
  if (!key.token && !key.error) parts.push('未配置 DEEPSEEK_API_KEY')
  parts.push(account.error)
  return { ok: false, error: parts.join('；') }
}

async function writeLedger(ledger) {
  await mkdir(DATA_DIR, { recursive: true, mode: 0o700 })
  const tmp = LEDGER_PATH + '.tmp-' + process.pid + '-' + Date.now()
  await writeFile(tmp, JSON.stringify(ledger), { encoding: 'utf8', mode: 0o600 })
  await rename(tmp, LEDGER_PATH)
}

export function apply(ctx) {
  let ledger = null
  let loadPromise = null
  let inflight = null
  let lastAttemptAt = 0
  let lastSuccess = null
  let lastError = null

  function log(message) {
    try { ctx.logger?.info?.('[sidebar-clock] ' + message) } catch {}
  }

  async function loadLedger() {
    if (ledger) return ledger
    if (loadPromise) return loadPromise
    loadPromise = (async () => {
      await mkdir(DATA_DIR, { recursive: true, mode: 0o700 })
      try {
        const parsed = JSON.parse(await readFile(LEDGER_PATH, 'utf8'))
        if (!parsed || parsed.version !== 1 || !parsed.books) throw new Error('账本结构异常')
        ledger = parsed
        return ledger
      } catch (error) {
        if (error && error.code !== 'ENOENT') {
          throw new Error('读取余额账本失败：' + shortError(error))
        }
      }

      try {
        const legacy = JSON.parse(await readFile(LEGACY_PATH, 'utf8'))
        ledger = importLegacyLedger(legacy)
        const stamp = new Date().toISOString().replace(/[:.]/g, '-')
        try {
          await copyFile(LEGACY_PATH, join(DATA_DIR, `legacy-whale-usage-${stamp}.json`))
        } catch (error) {
          log('旧账本备份失败：' + shortError(error))
        }
        log('已从旧挂件账本迁入历史记账数据')
      } catch (error) {
        if (error && error.code !== 'ENOENT') {
          log('旧账本无法读取，使用新账本：' + shortError(error))
        }
        ledger = createLedger()
      }
      await writeLedger(ledger)
      return ledger
    })().finally(() => { loadPromise = null })
    return loadPromise
  }

  async function refresh(force = false) {
    if (inflight) return inflight
    const now = Date.now()
    const wait = lastSuccess ? CACHE_MS : FAIL_CACHE_MS
    if (!force && now - lastAttemptAt < wait) return

    inflight = (async () => {
      lastAttemptAt = Date.now()
      const result = await fetchBalance(ctx)
      if (!result.ok) {
        lastError = result.error || '余额不可用'
        return
      }
      try {
        const current = await loadLedger()
        const at = Date.now()
        observeBalance(current, {
          at,
          balance: result.amount,
          currency: result.currency,
          scope: result.scope,
        })
        await writeLedger(current)
        lastSuccess = {
          amount: result.amount,
          currency: result.currency,
          source: result.source,
          at,
        }
        lastError = null
      } catch (error) {
        lastError = '余额已取得，但记账失败：' + shortError(error)
      }
    })().finally(() => { inflight = null })
    return inflight
  }

  async function state(refreshNow = false) {
    const current = await loadLedger()
    await refresh(refreshNow).catch((error) => {
      lastError = '余额刷新失败：' + shortError(error)
    })
    const now = Date.now()
    const peak = isPeak(now)
    const nextChangeAt = peak ? offPeakStartAt(now) : peakStartAt(now)
    const usage = todaySummary(current, now)
    return {
      ok: true,
      at: now,
      threshold: LOW_BALANCE,
      schedule: {
        isPeak: peak,
        label: peak ? '峰价' : '谷价',
        nextChangeAt,
        nextLabel: peak ? '谷价' : '峰价',
      },
      balance: {
        amount: lastSuccess ? lastSuccess.amount : null,
        currency: lastSuccess ? lastSuccess.currency : 'CNY',
        source: lastSuccess ? lastSuccess.source : null,
        updatedAt: lastSuccess ? new Date(lastSuccess.at).toISOString() : null,
        stale: Boolean(lastSuccess && lastError),
        error: lastError,
      },
      usage,
      lowBalance: Boolean(lastSuccess && lastSuccess.amount < LOW_BALANCE),
    }
  }

  function send(res, status, payload) {
    try {
      res.statusCode = status
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.end(JSON.stringify(payload))
    } catch {
      try { res.end() } catch {}
    }
  }

  async function handler(req, res) {
    let rejection
    try {
      rejection = ctx.get('connection')?.requestRejection?.(req)
    } catch {
      send(res, 500, { ok: false, error: 'internal' })
      return
    }
    if (rejection !== undefined) {
      send(res, rejection, { ok: false, error: 'forbidden' })
      return
    }
    const site = req.headers['sec-fetch-site']
    if (typeof site === 'string' && site !== 'same-origin' && site !== 'none') {
      send(res, 403, { ok: false, error: 'cross_site' })
      return
    }

    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const route = url.pathname.slice(PREFIX.length) || '/'
    if ((req.method || 'GET') !== 'GET' || route !== '/state') {
      send(res, route === '/state' ? 405 : 404, { ok: false, error: 'not_found' })
      return
    }
    try {
      send(res, 200, await state(url.searchParams.get('refresh') === '1'))
    } catch (error) {
      send(res, 500, { ok: false, error: 'internal', message: shortError(error) })
    }
  }

  ctx.effect(() =>
    ctx.webServer.register({ kind: 'prefix', path: PREFIX, handler }),
  )
  ctx.effect(() => {
    const timer = setInterval(() => {
      refresh(false).catch((error) => { lastError = '余额刷新失败：' + shortError(error) })
    }, POLL_MS)
    timer.unref?.()
    return () => clearInterval(timer)
  })

  loadLedger().catch((error) => log(shortError(error)))
  refresh(false).catch((error) => { lastError = '余额刷新失败：' + shortError(error) })
}
