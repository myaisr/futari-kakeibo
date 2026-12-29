import test from 'node:test'
import assert from 'node:assert/strict'
import {
  shift,
  dayOf,
  apply,
  initial,
  recurring,
  summary,
  entries,
  period,
  budgets,
  plan,
  scheduledPlan,
  budgetStart,
  localDay,
  removeCategory,
  removedCategories,
  planBeforeRemoval,
  conflict,
  duplicate,
  type Mutation,
  type Draft,
} from '../src/ledger'
const at = Date.parse('2026-06-18T10:00:00+09:00')
const m = '2026-06'
const draft: Draft = {
  date: m + '-10',
  amount: 120000,
  cat: 'c0',
  ratio: 60,
  payer: 'h',
  memo: 'スーパー',
}
function setup() {
  const s = initial()
  let serial = 0
  const act = (cmd: Mutation, rev = s.ops.length, id = 'request-' + ++serial) =>
    apply(s, { ...cmd, id, rev }, 'h', at)
  const add = (extra: Partial<Draft> = {}) => act({ kind: 'save', draft: { ...draft, ...extra } })
  return { s, act, add }
}
test('JST boundary and leap year', () => {
  assert.equal(localDay(Date.parse('2026-12-31T15:00Z')), '2027-01-01')
  assert.equal(shift('2025-12', 1), '2026-01')
  assert.equal(dayOf('2024-02', 31), '2024-02-29')
})
test('user example, prior transfer, reopen and reverse repayment', () => {
  const { s, act, add } = setup()
  add({ ratio: 50 })
  add({ amount: 80000, ratio: 62, payer: 'w' })
  add({ amount: 400, payer: 'h', ratio: 100, cat: 'c6' })
  // The 400-yen self expense leaves the net unchanged.
  assert.equal(summary(s, m).calc.net, 10400)
  const e = s.entries[1]
  act({ kind: 'save', edit: e.id, version: 1, draft: { ...e, ratio: 63 } })
  assert.equal(summary(s, m).calc.net, 9600)
  act({ kind: 'delete', edit: s.entries[2].id, version: 1 })
  act({ kind: 'save', edit: e.id, version: 2, draft: { ...e, ratio: 50 } })
  act({ kind: 'save', edit: s.entries[0].id, version: 1, draft: { ...draft, ratio: 60 } })
  assert.equal(summary(s, m).calc.net, 8000)
  // 120k * 55% + 80k * 55% = 110k.
  act({ kind: 'save', edit: s.entries[0].id, version: 2, draft: { ...draft, ratio: 55 } })
  act({ kind: 'save', edit: e.id, version: 3, draft: { ...e, ratio: 55 } })
  assert.deepEqual(summary(s, m).calc, {
    paidH: 120000,
    paidW: 80000,
    dueH: 110000,
    dueW: 90000,
    net: 10000,
    prior: 0,
  })
  act({ kind: 'close', month: m })
  assert.throws(() => add({ amount: 15 }), /確定済み/)
  act({ kind: 'pay', month: m })
  assert.throws(() => act({ kind: 'pay', month: m }))
  assert.equal(summary(s, m).calc.net, 0)
  act({ kind: 'reopen', month: m })
  add({ amount: 2000, payer: 'w', ratio: 100 })
  assert.equal(summary(s, m).calc.net, -2000)
  act({ kind: 'close', month: m })
  assert.equal(s.lines.length, 5)
  act({ kind: 'pay', month: m })
  assert.equal(period(s, m).status, 'paid')
  assert.equal(summary(s, m).calc.net, 0)
})
test('unknown split still counted, no budget ignored, annual counted for settlement', () => {
  const { s, act, add } = setup()
  add({ cat: 'c3', ratio: null })
  add({ cat: 'c6', amount: 33000, ratio: 50 })
  assert.equal(entries(s, m).length, 2)
  assert.equal(budgets(s, m, 'month').actual, 0)
  assert.equal(budgets(s, m, 'month').limit, 260000)
  assert.equal(budgets(s, m, 'year').limit, 1100000)
  assert.equal(budgets(s, '2026-12', 'year').actual, 33000)
  assert.equal(budgets(s, '2027-01', 'year').actual, 0)
  assert.equal(summary(s, m).calc.net, 16500)
  assert.throws(() => act({ kind: 'close', month: m }), /未定/)
})
test('integer total is invariant for all percentages', () => {
  for (let r = 0; r <= 100; r++) {
    const { s, add } = setup()
    add({ amount: 101, ratio: r })
    assert.equal(s.entries[0].husband, Math.round((101 * r) / 100))
    assert.equal(s.entries[0].husband! + s.entries[0].wife!, 101)
  }
})
test('operation replay, concurrent new entries and stale writes', () => {
  const { s, act } = setup()
  act({ kind: 'save', draft }, 0, 'stable-id')
  act({ kind: 'save', draft }, 0, 'stable-id')
  assert.throws(() => act({ kind: 'save', draft }, 0), new RegExp(duplicate))
  act({ kind: 'save', draft: { ...draft, amount: 12 } }, 0)
  assert.equal(s.entries.length, 2)
  act({ kind: 'save', draft, edit: 'stable-id', version: 1 })
  assert.throws(() => act({ kind: 'delete', edit: 'stable-id', version: 1 }), new RegExp(conflict))
  assert.throws(() => act({ kind: 'close', month: m }, 2), new RegExp(conflict))
})
test('invalid inputs rejected', () => {
  for (const invalid of [
    { ratio: 101 },
    { ratio: -1 },
    { amount: 0 },
    { amount: 5.4 },
    { cat: 'missing' },
    { date: '2026-02-30' },
  ])
    assert.throws(() => setup().add(invalid))
})
test('recurring charge, retry, deletion and monthly rollover', () => {
  const { s, act } = setup()
  act({
    kind: 'rule',
    rule: { ...draft, id: '', day: 31, start: m, end: '2026-07', active: true, inherit: true },
  })
  recurring(s, at)
  assert.equal(s.entries.length, 0)
  const later = Date.parse('2026-08-01T00:00Z')
  recurring(s, later)
  recurring(s, later)
  assert.deepEqual(
    s.entries.map((e) => e.date),
    ['2026-06-30', '2026-07-31'],
  )
  act({ kind: 'delete', edit: s.entries[0].id, version: 1 })
  recurring(s, later)
  assert.equal(entries(s, m).length, 0)
  assert.equal(s.entries.length, 2)
})
test('category revisions preserve historical allocations and snapshots', () => {
  const { s, act, add } = setup()
  add()
  act({ kind: 'close', month: m })
  act({
    kind: 'category',
    category: { ...s.cats[0], name: '食品' },
    unit: 'month',
    budget: 50000,
    ratio: 25,
  })
  assert.equal(plan(s, 'c0', m).budget, 60000)
  assert.equal(plan(s, 'c0', m).ratio, 25)
  assert.equal(plan(s, 'c0', '2026-07').budget, 50000)
  assert.equal(s.lines[0].title, '食費')
  assert.equal(s.entries[0].ratio, 60)
  act({ kind: 'category', category: s.cats[6], unit: 'year', budget: 10000, ratio: null })
  assert.equal(plan(s, 'c6', '2026-12').budget, 600000)
  assert.equal(plan(s, 'c6', '2027-01').budget, 10000)
})
test('delete default or user categories, preserve history and restore independently of visibility', () => {
  const { s, act, add } = setup()
  add()
  act({ kind: 'close', month: m })
  const before = structuredClone(s)
  const cmd = removeCategory(s, 'c0', s.ops.length, 'first', at)
  apply(s, cmd, 'h', at)
  apply(s, cmd, 'h', at)
  assert.equal(s.cats[0].active, false)
  assert.deepEqual(removedCategories(s), new Set(['c0']))
  assert.deepEqual(s.entries, before.entries)
  assert.deepEqual(s.lines, before.lines)
  assert.deepEqual(s.periods, before.periods)
  assert.deepEqual(summary(s, m), summary(before, m))
  assert.equal(budgets(s, m, 'month').limit, 260000)
  assert.equal(budgets(s, '2026-07', 'month').limit, 200000)
  assert.equal(budgets(s, '2026-05', 'month').limit, 260000)
  act({
    kind: 'category',
    category: { ...s.cats[0], active: true },
    budget: 60000,
    unit: 'month',
    ratio: 60,
  })
  assert.equal(removedCategories(s).size, 0)
  assert.equal(budgets(s, '2026-07', 'month').limit, 260000)
  act({
    kind: 'category',
    category: { name: '交通', icon: 'train', active: false, id: '' },
    budget: 4000,
    unit: 'month',
    ratio: 50,
  })
  assert.equal(removedCategories(s).size, 0)
  const custom = s.cats.at(-1)!
  apply(s, removeCategory(s, custom.id, s.ops.length, 'second', at), 'h', at)
  assert.deepEqual(removedCategories(s), new Set([custom.id]))
  assert.equal(budgets(s, '2026-07', 'month').limit, 260000)
})
test('unused defaults drop immediately, while spent annual budgets end in January', () => {
  const { s, add } = setup()
  apply(s, removeCategory(s, 'c1', 0, 'unused', at), 'h', at)
  assert.equal(budgets(s, m, 'month').limit, 250000)
  assert.equal(planBeforeRemoval(s, 'c1')?.budget, 10000)
  add({ cat: 'c6' })
  for (const id of ['c6', 'c7', 'c2']) apply(s, removeCategory(s, id, s.ops.length, id, at), 'h', at)
  assert.equal(budgets(s, m, 'month').limit, 230000)
  assert.equal(budgets(s, m, 'year').limit, 600000)
  assert.equal(budgets(s, '2026-12', 'year').actual, draft.amount)
  assert.equal(budgets(s, '2027-01', 'year').limit, 0)
  assert.equal(removedCategories(s).size, 4)
})
test('concurrent changes, ongoing fixed costs and the last visible category prevent removal', () => {
  const { s, act } = setup()
  const old = removeCategory(s, 'c0', 0, 'stale', at)
  const rule = { ...draft, id: '', day: 1, start: m, end: '', active: true, inherit: true }
  act({ kind: 'rule', rule })
  assert.throws(() => apply(s, old, 'w', at), new RegExp(conflict))
  assert.throws(() => removeCategory(s, 'c0', s.ops.length, 'fixed', at), /固定費/)
  act({ kind: 'rule', rule: { ...s.rules[0], active: false } })
  apply(s, removeCategory(s, 'c0', s.ops.length, 'stopped', at), 'h', at)
  assert.throws(() => act({ kind: 'rule', rule }), /削除済み/)
  for (const c of s.cats.slice(1, -1)) apply(s, removeCategory(s, c.id, s.ops.length, c.id, at), 'h', at)
  assert.throws(() => removeCategory(s, 'c7', s.ops.length, 'last', at), /1件/)
})

test('budget preview and schedule follow the saved month, replacement, cancellation and rollover', () => {
  const { s, act, add } = setup()
  const change = (unit: 'month' | 'year' | 'none', budget: number) =>
    act({ kind: 'category', category: s.cats[0], unit, budget, ratio: 45 })
  assert.equal(budgetStart(s, m, 'month', 'month'), m)
  change('month', 61000)
  assert.equal(plan(s, 'c0', m).budget, 61000)
  assert.equal(scheduledPlan(s, 'c0', m), undefined)
  add()
  assert.equal(budgetStart(s, m, undefined, 'year'), m)
  assert.equal(budgetStart(s, '2026-12', 'month', 'month'), '2027-01')
  assert.equal(budgetStart(s, m, 'year', 'month'), '2027-01')
  change('month', 75000)
  assert.equal(scheduledPlan(s, 'c0', m)?.from, '2026-07')
  change('month', 82000)
  assert.equal(scheduledPlan(s, 'c0', m)?.budget, 82000)
  assert.equal(plan(s, 'c0', m).budget, 61000)
  assert.equal(plan(s, 'c0', '2026-07').budget, 82000)
  assert.equal(scheduledPlan(s, 'c0', '2026-07'), undefined)
  change('year', 900000)
  assert.equal(scheduledPlan(s, 'c0', m)?.from, '2027-01')
  assert.equal(plan(s, 'c0', '2026-07').budget, 61000)
  change('none', 0)
  assert.equal(scheduledPlan(s, 'c0', m)?.unit, 'none')
  change('month', 61000)
  assert.equal(scheduledPlan(s, 'c0', m), undefined)
  assert.equal(plan(s, 'c0', '2027-01').budget, 61000)
})
