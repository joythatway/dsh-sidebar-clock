import assert from 'node:assert/strict'
import {
  createLedger, observeBalance, todaySummary, importLegacyLedger, moneyUnits,
} from '../ledger.js'
import { isPeak } from '../schedule/window.js'

const at = (iso) => Date.parse(iso)
const ledger = createLedger()
const scope = 'acct'

observeBalance(ledger, { at: at('2027-01-01T00:00:10+08:00'), balance: 10, currency: 'CNY', scope })
let summary = todaySummary(ledger, at('2027-01-01T00:00:10+08:00'))
assert.equal(summary.amount, 0)
assert.equal(summary.partial, false)

observeBalance(ledger, { at: at('2027-01-01T10:00:00+08:00'), balance: 9.5, currency: 'CNY', scope })
summary = todaySummary(ledger, at('2027-01-01T10:00:00+08:00'))
assert.equal(summary.amount, 0.5)
assert.equal(summary.partial, true, 'a ten-hour gap must be marked as incomplete')

observeBalance(ledger, { at: at('2027-01-01T10:01:00+08:00'), balance: 19.5, currency: 'CNY', scope })
summary = todaySummary(ledger, at('2027-01-01T10:01:00+08:00'))
assert.equal(summary.amount, 0.5, 'a recharge must not cancel observed usage')

observeBalance(ledger, { at: at('2027-01-01T10:02:00+08:00'), balance: 19.4997, currency: 'CNY', scope })
summary = todaySummary(ledger, at('2027-01-01T10:02:00+08:00'))
assert.equal(Math.round(summary.amount * 100000000), moneyUnits(0.5003))
assert.equal(summary.partial, true)

const next = createLedger()
observeBalance(next, { at: at('2027-01-02T00:00:05+08:00'), balance: 5, currency: 'CNY', scope })
summary = todaySummary(next, at('2027-01-02T00:00:05+08:00'))
assert.equal(summary.partial, false)

const night = createLedger()
observeBalance(night, { at: at('2027-01-02T09:00:00+08:00'), balance: 5, currency: 'CNY', scope })
summary = todaySummary(night, at('2027-01-02T09:00:00+08:00'))
assert.equal(summary.partial, true)

const legacy = {
  accounting: {
    version: 1,
    active: 'abc-CNY',
    books: {
      'abc-CNY': {
        currency: 'CNY', lastAt: at('2027-01-01T10:00:00+08:00'),
        days: {
          '2027-01-01': {
            day: '2027-01-01',
            firstAt: at('2027-01-01T00:00:10+08:00'),
            lastAt: at('2027-01-01T10:00:00+08:00'),
            openingUnits: 1000000000, lastUnits: 268897000,
            debitUnits: 330800, creditUnits: 0,
          },
        },
      },
    },
  },
}
const migrated = importLegacyLedger(legacy, at('2027-01-01T10:00:00+08:00'))
summary = todaySummary(migrated, at('2027-01-01T10:00:00+08:00'))
assert.equal(summary.amount, 0.003308)
assert.equal(migrated.active, 'abc-CNY')

assert.equal(isPeak(at('2027-01-01T10:40:00+08:00')), false, 'New Year holiday is off-peak all day')
assert.equal(isPeak(at('2027-01-04T09:30:00+08:00')), true, 'first workday after the holiday is peak')
assert.equal(isPeak(at('2027-01-09T10:40:00+08:00')), false, 'Saturday is off-peak all day')

console.log('ledger and schedule tests passed')
