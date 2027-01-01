import assert from 'node:assert/strict'
import {
  formatBalance, money, parseApiKeyBalance, parseAccountBalance, primaryBalance,
} from '../balance.js'

let parsed = parseApiKeyBalance({
  balance_infos: [{
    currency: 'CNY',
    total_balance: '9.71504',
    topped_up_balance: '9.71004',
    granted_balance: '0.005',
  }],
})
assert.equal(parsed.ok, true)
assert.equal(parsed.total, 9.71504)
assert.equal(parsed.recharge, 9.71004)
assert.equal(parsed.bonus, 0.005)
assert.deepEqual(primaryBalance(parsed), { amount: 9.71004, basis: 'recharge' })

parsed = parseApiKeyBalance({ balance_infos: [{ currency: 'CNY', total_balance: '12.50' }] })
assert.equal(parsed.ok, true)
assert.equal(parsed.total, 12.5)
assert.equal(parsed.recharge, null)
assert.deepEqual(primaryBalance(parsed), { amount: 12.5, basis: 'total' })

const account = parseAccountBalance({
  status: 'ready',
  value: [{ currency: 'CNY', balance: '9.71' }],
  bonusWallets: [{ currency: 'CNY', balance: '0.00504' }],
})
assert.equal(account.ok, true)
assert.equal(account.recharge, 9.71)
assert.equal(account.bonus, 0.00504)
assert.equal(account.total, 9.71504)
assert.deepEqual(primaryBalance(account), { amount: 9.71, basis: 'recharge' })

const bonusOnly = parseAccountBalance({
  status: 'ready',
  value: [],
  bonusWallets: [{ currency: 'CNY', balance: '10' }],
})
assert.equal(bonusOnly.ok, true)
assert.equal(bonusOnly.recharge, 0)
assert.equal(bonusOnly.bonus, 10)
assert.equal(bonusOnly.total, 10)
assert.deepEqual(primaryBalance(bonusOnly), { amount: 0, basis: 'recharge' })

assert.equal(money('9.715040'), 9.71504)
assert.equal(parseAccountBalance({ status: 'signed-out' }).ok, false)

assert.equal(formatBalance(9.71504016), '¥9.71')
assert.equal(formatBalance(9.69631952), '¥9.69')
assert.equal(formatBalance(0), '¥0.00')
assert.equal(formatBalance(0.009), '<¥0.01')
assert.equal(formatBalance(0.01), '¥0.01')
assert.equal(formatBalance(0.1), '¥0.10')
assert.equal(formatBalance(1234.999), '¥1,234.99')
assert.equal(formatBalance(-0.005), '-¥0.01')
assert.equal(formatBalance(-1234.999), '-¥1,235.00')
assert.equal(formatBalance(9.71504016, 'USD'), '$9.71')

console.log('balance source tests passed')
