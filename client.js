// 侧边栏时钟 — Client half
//
// 注册位置：sidebar.footer.action（左侧栏底部、设置上方的动作行）。
// 展开时显示：时间 + 峰/谷、余额 + 今日已用；低于 ¥5 时额外显示预警。
// 收窄成 56px 轨道时保留时间、峰/谷和余额，完整说明放在悬停提示里。

window.__ModuleLoader__.load({
  id: '@local/sidebar-clock',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useState, useRef } = React

    const NS = 'sidebar-clock'
    const API = '/api/sidebar-clock/state'
    const LOW_ALERT_KEY = 'dsh-sidebar-clock.low-notified.v1'
    const ZH = {
      'clock.aria': '当前时间',
      'balance.loading': '读取中',
      'balance.unavailable': '余额不可用',
      'usage.label': '今日已用',
      'peak.label': '峰价',
      'offpeak.label': '谷价',
    }
    const EN = {
      'clock.aria': 'Current time',
      'balance.loading': 'loading',
      'balance.unavailable': 'balance unavailable',
      'usage.label': 'Today',
      'peak.label': 'Peak',
      'offpeak.label': 'Off-peak',
    }

    let translate = null

    function t(key, fallback) {
      if (translate) {
        try {
          const value = translate(key)
          if (typeof value === 'string' && value) return value
        } catch {
          // 词条缺失就退回内置文案
        }
      }
      return fallback === undefined ? key : fallback
    }

    const runtime = {
      localeTag() {
        const nav = typeof navigator === 'undefined' ? '' : navigator.language
        return nav || 'en'
      },
    }

    let formatter = { tag: null, fmt: null }

    function dateFormatter(tag) {
      if (formatter.tag !== tag) {
        formatter = {
          tag,
          fmt: new Intl.DateTimeFormat(tag, {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            weekday: 'short',
          }),
        }
      }
      return formatter.fmt
    }

    function formatDate(now) {
      const tag = runtime.localeTag()
      try {
        return dateFormatter(tag).format(now)
      } catch {
        return now.toLocaleDateString()
      }
    }

    function pad2(value) {
      return value < 10 ? '0' + value : String(value)
    }

    function moneyPrefix(currency) {
      const code = String(currency || 'CNY').toUpperCase()
      return code === 'CNY' ? '¥' : code + ' '
    }

    function formatDshMoney(value, currency) {
      const amount = Number(value)
      if (!Number.isFinite(amount)) return null
      const symbol = String(currency || 'CNY').toUpperCase() === 'CNY' ? '¥' : '$'
      const formatCents = (number, roundUp) => {
        const units = Math.round(Math.abs(number) * 100000000)
        const cents = Math.floor((units + (roundUp ? 500000 : 0)) / 1000000)
        const whole = Math.floor(cents / 100)
        const fraction = String(cents % 100).padStart(2, '0')
        return whole.toLocaleString() + '.' + fraction
      }
      if (amount === 0) return symbol + '0.00'
      if (amount < 0) {
        const abs = Math.abs(amount)
        return '-' + symbol + (abs < 0.01 ? '0.01' : formatCents(abs, true))
      }
      if (amount < 0.01) return '<' + symbol + '0.01'
      return symbol + formatCents(amount, false)
    }

    function balanceText(balance) {
      if (!balance || balance.amount === null || balance.amount === undefined) return '—'
      return (balance.display && balance.display.amount) || formatDshMoney(balance.amount, balance.currency) || '—'
    }

    function walletPart(name, display, value, currency) {
      const text = display || formatDshMoney(value, currency)
      return text ? name + ' ' + text : null
    }

    function balanceBreakdown(balance) {
      if (!balance) return ''
      const display = balance.display || {}
      return [
        walletPart('充值余额', display.recharge, balance.recharge, balance.currency),
        walletPart('赠金', display.bonus, balance.bonus, balance.currency),
        walletPart('合计', display.total, balance.total, balance.currency),
      ].filter(Boolean).join('；')
    }

    function balanceName(balance) {
      return balance && balance.basis === 'recharge' ? '充值余额' : '余额'
    }

    function usedAmount(summary) {
      if (!summary) return null
      const amount = Number(summary.amount)
      if (!Number.isFinite(amount)) return null
      if (amount === 0) return '0.00'
      if (amount < 0.01) {
        const four = amount.toFixed(4)
        return Number(four) === 0 ? amount.toFixed(6) : four
      }
      if (amount < 1) return amount.toFixed(2)
      return amount.toFixed(2)
    }

    function usageText(summary) {
      const amount = usedAmount(summary)
      if (amount === null) return '—'
      const symbol = summary && summary.partial && Number(summary.amount) > 0 ? '≥' : '≈'
      return symbol + moneyPrefix(summary.currency) + amount
    }

    function sourceLabel(source) {
      if (source === 'api-key') return 'DeepSeek API Key'
      if (source === 'dsh-account') return 'DSH 账号'
      return '未知来源'
    }

    function clockTime(value) {
      const date = new Date(value)
      if (!Number.isFinite(date.getTime())) return '—'
      try {
        return new Intl.DateTimeFormat('zh-CN', {
          timeZone: 'Asia/Shanghai',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        }).format(date)
      } catch {
        return date.toLocaleString()
      }
    }

    function shortLocalTime(value) {
      const date = new Date(value)
      if (!Number.isFinite(date.getTime())) return '—'
      return pad2(date.getHours()) + ':' + pad2(date.getMinutes()) + ':' + pad2(date.getSeconds())
    }

    function notifyLowBalance(snapshot) {
      let previous = null
      try { previous = window.localStorage.getItem(LOW_ALERT_KEY) } catch {}
      const raw = snapshot.balance && snapshot.balance.amount
      const balance = raw === null || raw === undefined ? NaN : Number(raw)
      const low = snapshot.lowBalance === true || (Number.isFinite(balance) && balance < Number(snapshot.threshold || 5))
      if (!low) {
        if (previous) {
          try { window.localStorage.removeItem(LOW_ALERT_KEY) } catch {}
        }
        return
      }
      if (previous === 'low') return
      try { window.localStorage.setItem(LOW_ALERT_KEY, 'low') } catch {}
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          const name = balanceName(snapshot.balance)
          new Notification('DeepSeek ' + name + '低于 ' + moneyPrefix(snapshot.balance.currency) + snapshot.threshold, {
            body: '当前' + name + ' ' + balanceText(snapshot.balance) + '，请及时充值。',
            tag: 'sidebar-clock-low-balance',
          })
        }
      } catch {
        // 桌面通知不可用时，左下角的常驻预警仍然有效。
      }
    }

    const CSS = `
      .dsh-clock {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        justify-content: center;
        align-self: center;
        gap: 2px;
        flex: none;
        height: auto;
        min-height: 28px;
        margin-left: auto;
        min-width: 0;
        max-width: 100%;
        padding: 2px 3px;
        color: var(--dsw-alias-label-secondary);
        white-space: nowrap;
        user-select: none;
        -webkit-user-select: none;
        font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace);
        font-variant-numeric: tabular-nums;
        font-feature-settings: 'tnum' 1;
        cursor: pointer;
        outline: none;
      }
      .dsh-clock:focus-visible {
        outline: 2px solid var(--dsw-alias-label-primary, #4d6bfe);
        outline-offset: 1px;
        border-radius: 5px;
      }
      .dsh-clock-top {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 6px;
        max-width: 100%;
      }
      .dsh-clock-time {
        display: inline-flex;
        align-items: baseline;
        line-height: 1;
        font-size: 12.5px;
        font-weight: 500;
        letter-spacing: 0.02em;
      }
      .dsh-clock-sec {
        font-size: 9.5px;
        font-weight: 500;
        letter-spacing: 0.03em;
        opacity: 0.6;
      }
      .dsh-clock-badge {
        display: inline-flex;
        align-items: center;
        height: 16px;
        padding: 0 5px;
        border-radius: 999px;
        font-family: var(--ds-font-family, -apple-system, BlinkMacSystemFont, sans-serif);
        font-size: 9.5px;
        font-weight: 600;
        line-height: 1;
      }
      .dsh-clock-badge.is-peak {
        color: var(--dsw-alias-label-warning, #a85f00);
        background: rgba(196, 124, 0, 0.12);
      }
      .dsh-clock-badge.is-offpeak {
        color: var(--dsw-alias-label-success, #14786a);
        background: rgba(20, 134, 109, 0.12);
      }
      .dsh-clock-details {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 5px;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        line-height: 1.15;
        font-size: 10.5px;
        letter-spacing: 0;
      }
      .dsh-clock-sep {
        opacity: 0.4;
      }
      .dsh-clock-usage {
        font-family: var(--ds-font-family, -apple-system, BlinkMacSystemFont, sans-serif);
      }
      .dsh-clock-alert {
        display: block;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        padding: 1px 5px;
        border-radius: 4px;
        color: var(--dsw-alias-label-danger, #c53030);
        background: rgba(197, 48, 48, 0.1);
        font-family: var(--ds-font-family, -apple-system, BlinkMacSystemFont, sans-serif);
        font-size: 10px;
        font-weight: 600;
        line-height: 1.35;
      }
      .dsh-clock-rail {
        align-items: center;
        justify-content: center;
        margin-left: 0;
        padding: 1px 0;
        min-height: 28px;
        gap: 1px;
      }
      .dsh-clock-rail .dsh-clock-top {
        gap: 3px;
      }
      .dsh-clock-rail .dsh-clock-time {
        font-size: 9.5px;
        letter-spacing: 0;
      }
      .dsh-clock-rail .dsh-clock-sec {
        display: none;
      }
      .dsh-clock-rail .dsh-clock-badge {
        height: 13px;
        padding: 0 3px;
        font-size: 8px;
      }
      .dsh-clock-rail .dsh-clock-details {
        font-size: 8.5px;
        gap: 0;
      }
      .dsh-clock-rail .dsh-clock-sep,
      .dsh-clock-rail .dsh-clock-usage {
        display: none;
      }
      .dsh-clock-rail .dsh-clock-alert {
        padding: 0 2px;
        font-size: 8px;
        line-height: 1.2;
      }
      .dsh-clock-rail .dsh-clock-alert.is-rail {
        display: inline-block;
      }
    `

    function Clock(props) {
      const wide = props !== null && props !== undefined && props.wide === true
      const [now, setNow] = useState(() => new Date())
      const [snapshot, setSnapshot] = useState(null)
      const [fetchError, setFetchError] = useState(null)
      const [refreshing, setRefreshing] = useState(false)
      const abortRef = useRef(null)

      async function load(force) {
        if (abortRef.current) abortRef.current.abort()
        const controller = new AbortController()
        abortRef.current = controller
        const timer = setTimeout(() => controller.abort(), 18000)
        if (force) setRefreshing(true)
        try {
          const res = await fetch(API + (force ? '?refresh=1' : ''), {
            signal: controller.signal,
            cache: 'no-store',
            credentials: 'same-origin',
          })
          let body = null
          try { body = await res.json() } catch {}
          if (!res.ok || !body || body.ok !== true) {
            throw new Error((body && body.message) || ('HTTP ' + res.status))
          }
          if (abortRef.current === controller) {
            setSnapshot(body)
            setFetchError(null)
          }
        } catch (error) {
          if (abortRef.current === controller && (!error || error.name !== 'AbortError')) {
            setFetchError(error && error.message ? error.message : String(error))
          }
        } finally {
          clearTimeout(timer)
          if (abortRef.current === controller) {
            abortRef.current = null
          }
          if (force) setRefreshing(false)
        }
      }

      useEffect(() => {
        let alive = true
        let timer = 0
        const schedule = () => {
          const delay = 1000 - (Date.now() % 1000) + 15
          timer = setTimeout(() => {
            if (!alive) return
            setNow(new Date())
            schedule()
          }, delay)
        }
        schedule()
        const onVisible = () => {
          if (!document.hidden) setNow(new Date())
        }
        document.addEventListener('visibilitychange', onVisible)
        return () => {
          alive = false
          clearTimeout(timer)
          document.removeEventListener('visibilitychange', onVisible)
        }
      }, [])

      useEffect(() => {
        let alive = true
        const poll = () => {
          if (alive && !document.hidden) load(false)
        }
        load(false)
        const timer = setInterval(poll, 60000)
        document.addEventListener('visibilitychange', poll)
        return () => {
          alive = false
          clearInterval(timer)
          document.removeEventListener('visibilitychange', poll)
          if (abortRef.current) abortRef.current.abort()
        }
      }, [])

      useEffect(() => {
        const at = snapshot && snapshot.schedule && snapshot.schedule.nextChangeAt
        if (!Number.isFinite(Number(at))) return undefined
        const wait = Math.max(750, Number(at) - Date.now() + 750)
        const timer = setTimeout(() => load(false), Math.min(wait, 2147483647))
        return () => clearTimeout(timer)
      }, [snapshot && snapshot.schedule && snapshot.schedule.nextChangeAt])

      useEffect(() => {
        if (snapshot) notifyLowBalance(snapshot)
      }, [snapshot && snapshot.lowBalance, snapshot && snapshot.balance && snapshot.balance.amount])

      const hh = pad2(now.getHours())
      const mm = pad2(now.getMinutes())
      const ss = pad2(now.getSeconds())
      const schedule = snapshot && snapshot.schedule
      const balance = snapshot && snapshot.balance
      const usage = snapshot && snapshot.usage
      const threshold = snapshot && Number.isFinite(Number(snapshot.threshold)) ? Number(snapshot.threshold) : 5
      const rawBalance = balance && balance.amount
      const balanceNumber = rawBalance === null || rawBalance === undefined ? NaN : Number(rawBalance)
      const low = Boolean(snapshot && (snapshot.lowBalance || (Number.isFinite(balanceNumber) && balanceNumber < threshold)))
      const stale = Boolean((snapshot && balance && balance.stale) || (fetchError && snapshot))
      const error = fetchError || (balance && balance.error) || null
      const peakLabel = schedule && schedule.isPeak === true ? t('peak.label', '峰价') : t('offpeak.label', '谷价')
      const hasSchedule = Boolean(schedule && typeof schedule.isPeak === 'boolean')
      const balanceLabel = balanceText(balance)
      const lowName = balanceName(balance)
      const usageLabel = usage ? usageText(usage) : '—'
      const baseTime = hh + ':' + mm
      const aria = t('clock.aria', '当前时间') + ' ' + baseTime

      const titleLines = [
        formatDate(now) + ' ' + hh + ':' + mm + ':' + ss,
        'DeepSeek ' + lowName + '：' + (balance && balance.amount !== null ? balanceLabel : t('balance.unavailable', '余额不可用')),
      ]
      if (balance && balance.basis) {
        titleLines.push('余额口径：' + (balance.basis === 'recharge'
          ? '充值余额（与 DSH 设置一致）'
          : '总余额（接口未提供充值/赠金拆分）'))
        const breakdown = balanceBreakdown(balance)
        if (breakdown) titleLines.push(breakdown)
      }
      if (balance && balance.updatedAt) {
        titleLines.push('余额来源：' + sourceLabel(balance.source) + '，更新于 ' + shortLocalTime(balance.updatedAt) + (stale ? '（已过期）' : ''))
      }
      if (usage) {
        titleLines.push(
          t('usage.label', '今日已用') + '：' + usageLabel
          + (usage.partial ? '（部分时段未观测，实际可能更多）' : '（按余额下降观测）')
        )
        if (usage.firstAt) titleLines.push('今日观测起点：' + shortLocalTime(usage.firstAt))
      } else {
        titleLines.push(t('usage.label', '今日已用') + '：尚无观测记录')
      }
      if (hasSchedule) {
        titleLines.push('当前' + schedule.label + (schedule.nextChangeAt
          ? '；下一个' + schedule.nextLabel + '：' + clockTime(schedule.nextChangeAt)
          : ''))
      }
      if (low) titleLines.push('⚠ ' + lowName + '低于 ' + moneyPrefix(balance && balance.currency) + threshold)
      if (error) titleLines.push('最近一次错误：' + error)
      titleLines.push('点击手动刷新余额')

      const top = h(
        'div',
        { className: 'dsh-clock-top' },
        h(
          'time',
          { className: 'dsh-clock-time', dateTime: now.toISOString(), 'aria-label': aria },
          h('span', null, hh, ':', mm),
          h('span', { className: 'dsh-clock-sec' }, ':', ss),
        ),
        hasSchedule
          ? h('span', { className: 'dsh-clock-badge ' + (schedule.isPeak ? 'is-peak' : 'is-offpeak') }, wide ? peakLabel : (schedule.isPeak ? '峰' : '谷'))
          : null,
      )

      const details = h(
        'div',
        { className: 'dsh-clock-details' },
        h('span', { className: 'dsh-clock-balance' }, (low ? '⚠ ' : '') + (wide ? lowName : '余额') + ' ' + (snapshot ? balanceLabel : '…') + (stale ? '*' : '')),
        h('span', { className: 'dsh-clock-sep' }, '·'),
        h('span', { className: 'dsh-clock-usage' }, t('usage.label', '今日已用') + ' ' + (snapshot ? usageLabel : '…')),
      )

      const alert = low
        ? h(
            'div',
            { className: 'dsh-clock-alert', role: 'status', 'aria-live': 'polite' },
            wide
              ? lowName + '低于 ' + moneyPrefix(balance && balance.currency) + threshold + '，请及时充值'
              : '余额低',
          )
        : null

      return h(
        'div',
        {
          className: wide ? 'dsh-clock' : 'dsh-clock dsh-clock-rail',
          title: titleLines.join('\n'),
          role: 'button',
          tabIndex: 0,
          'aria-label': titleLines.join('；'),
          'aria-busy': refreshing ? 'true' : 'false',
          onClick: () => load(true),
          onKeyDown: (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              load(true)
            }
          },
        },
        h('style', null, CSS),
        top,
        details,
        alert,
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        try {
          if (ctx.locale && typeof ctx.locale.register === 'function') {
            ctx.locale.register(NS, 'zh', ZH)
            ctx.locale.register(NS, 'en', EN)
          }
          if (ctx.locale && typeof ctx.locale.bind === 'function') {
            const translator = ctx.locale.bind(NS)
            translate = (key) => translator(key)
          }
          if (ctx.locale && typeof ctx.locale.getLocale === 'function') {
            runtime.localeTag = () => {
              const snapshot = ctx.locale.getLocale()
              const active = snapshot && snapshot.active
              return typeof active === 'string' && active ? active : navigator.language || 'en'
            }
          }
        } catch {
          translate = null
        }

        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'sidebar-clock',
          order: -10,
        }, Clock))
      },
    }
  },
})
