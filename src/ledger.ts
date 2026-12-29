// Shared by the authoritative Apps Script handler and the in-memory sandbox.
export type Role = 'h' | 'w'
export type Unit = 'month' | 'year' | 'none'
export type Ratio = number | null
export type Plan = {
  cancelled?: boolean
  id: string
  cat: string
  from: string
  unit: Unit
  budget: number
  ratio: Ratio
}
export type Category = { id: string; name: string; icon: string; active: boolean }
export type Draft = {
  date: string
  amount: number
  cat: string
  payer: Role
  ratio: Ratio
  memo: string
}
export type Entry = Draft & {
  id: string
  version: number
  title: string
  deleted: string
  fixed: string
  plan: string
  husband: Ratio
  wife: Ratio
}
export type Rule = Omit<Draft, 'date'> & {
  id: string
  day: number
  start: string
  end: string
  inherit: boolean
  active: boolean
}
export type Period = {
  month: string
  id: string
  at: string
  actor: Role
  status: 'closed' | 'paid' | 'open'
  paidH: number
  paidW: number
  dueH: number
  dueW: number
  net: number
  prior: number
}
export type DB = {
  users: { id: Role; name: string }[]
  cats: Category[]
  plans: Plan[]
  rules: Rule[]
  entries: Entry[]
  periods: Period[]
  lines: (Entry & { period: string })[]
  payments: { period: string; month: string; value: number; actor: Role; at: string }[]
  ops: { id: string; actor: string; kind: string; target: string; at: string }[]
}
export type Mutation =
  | { kind: 'save'; draft: Draft; edit?: string; version?: number; allowDouble?: boolean }
  | { kind: 'delete'; edit: string; version: number }
  | { kind: 'names'; h: string; w: string }
  | { kind: 'category'; category: Category; unit: Unit; budget: number; ratio: Ratio }
  | { kind: 'move'; cat: string; offset: number }
  | { kind: 'rule'; rule: Rule }
  | { kind: 'close' | 'pay' | 'reopen'; month: string }
export type Command = Mutation & { id: string; rev: number }
export const seed = [
  ['食費', 'basket', 60000],
  ['日用品', 'bag', 10000],
  ['外食', 'meal', 20000],
  ['家具・家電', 'sofa', 0],
  ['家賃', 'home', 150000],
  ['水道光熱費', 'water', 20000],
  ['国内旅行', 'case', 600000],
  ['海外旅行', 'globe', 500000],
] as const
export function initial(): DB {
  return {
    users: [
      { id: 'h', name: '夫' },
      { id: 'w', name: '妻' },
    ],
    cats: seed.map(([name, icon], i) => ({ id: 'c' + i, name, icon, active: true })),
    plans: seed.map(([, , budget], i) => ({
      id: 'p' + i,
      cat: 'c' + i,
      from: '2000-01',
      unit: i > 5 ? 'year' : i === 3 ? 'none' : 'month',
      budget,
      ratio: i === 3 ? null : i === 0 ? 60 : 50,
    })),
    entries: [],
    rules: [],
    periods: [],
    lines: [],
    payments: [],
    ops: [],
  }
}
export const localDay = (time = Date.now()) => new Date(time + 32400000).toISOString().slice(0, 10)
export const shift = (m: string, n: number) =>
  new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7)
export const dayOf = (m: string, d: number) =>
  m +
  '-' +
  String(Math.min(d, new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate())).padStart(
    2,
    '0',
  )
export const plan = (s: DB, cat: string, m: string) =>
  s.plans
    .filter((x) => !x.cancelled && x.cat === cat && x.from <= m)
    .sort((a, b) => b.from.localeCompare(a.from) || s.plans.indexOf(b) - s.plans.indexOf(a))[0]
// A category edit replaces any previously scheduled revision.
export const scheduledPlan = (s: DB, cat: string, month: string) =>
  s.plans.find((p) => p.cat === cat && !p.cancelled && p.from > month)

export const budgetStart = (s: DB, current: string, previous: Unit | undefined, next: Unit) => {
  if (!previous || (!s.entries.length && !s.periods.length)) return current
  return previous === 'year' || next === 'year'
    ? shift(current.slice(0, 4) + '-01', 12)
    : shift(current, 1)
}

export const entries = (s: DB, m: string) => s.entries.filter((e) => !e.deleted && e.date.startsWith(m))
export const sum = (rows: { amount: number }[]) => rows.reduce((a, b) => a + b.amount, 0)
export const period = (s: DB, m: string) => s.periods.filter((p) => p.month === m).slice(-1)[0]
export function summary(s: DB, m: string) {
  const all = entries(s, m),
    pending = all.filter((x) => x.ratio === null),
    known = all.filter((x) => x.ratio !== null)
  const paidH = sum(known.filter((x) => x.payer === 'h')),
    paidW = sum(known) - paidH,
    dueH = known.reduce((v, x) => v + x.husband!, 0),
    dueW = sum(known) - dueH
  const prior = s.payments.filter((x) => x.month === m).reduce((v, x) => v + x.value, 0)
  return { pending, known, calc: { paidH, paidW, dueH, dueW, prior, net: paidH - dueH - prior } }
}
// Apps Script already persists the operation ID on each new plan (including
// the "_now" revision). Tag deletions so existing deployments and offline
// caches can distinguish them from simply unchecking "入力画面に表示".
const removalPrefix = 'remove-category-'
export function removedCategories(s: DB) {
  const ids = new Set<string>()
  for (const p of s.plans) {
    if (p.cancelled) continue
    if (p.id.startsWith(removalPrefix)) ids.add(p.cat)
    else ids.delete(p.cat)
  }
  return ids
}
export function planBeforeRemoval(s: DB, id: string) {
  return s.plans.filter((p) => p.cat === id && !p.cancelled && !p.id.startsWith(removalPrefix)).at(-1)
}
export function removalBlocker(s: DB, id: string) {
  if (!s.cats.some((c) => c.id !== id && c.active))
    return '入力用のカテゴリが1件必要です。先に別のカテゴリを追加するか、表示してください。'
  if (s.rules.some((r) => r.cat === id && r.active))
    return '固定費で使用中です。「設定」の「固定費」でカテゴリを変更するか、固定費を停止してください。'
  return ''
}
export function removeCategory(
  s: DB,
  cat: string,
  rev: number,
  uuid: string,
  now = Date.now(),
): Command {
  const category = s.cats.find((c) => c.id === cat)
  check(category && !removedCategories(s).has(cat) && s.ops.length === rev, conflict)
  const reason = removalBlocker(s, cat)
  check(!reason, reason)
  return {
    kind: 'category',
    id: removalPrefix + uuid,
    rev,
    category: { ...category, active: false },
    unit: 'none',
    budget: 0,
    ratio: plan(s, cat, localDay(now).slice(0, 7)).ratio,
  }
}
export function budgets(s: DB, m: string, u: Unit) {
  const all = entries(s, u === 'year' ? m.slice(0, 4) : m)
  const rows = s.cats.flatMap((c) => {
    const p = plan(s, c.id, m)
    if (!p || p.unit !== u) return []
    const actual = sum(all.filter((e) => e.cat === c.id))
    // Keep a used budget for the rest of its period, but drop unused ones immediately.
    if (!actual && p.id.startsWith(removalPrefix)) return []
    return [{ ...c, limit: p.budget, actual }]
  })
  return {
    rows,
    actual: rows.reduce((v, x) => v + x.actual, 0),
    limit: rows.reduce((v, x) => v + x.limit, 0),
  }
}
export class RuleError extends Error {}
function check(value: unknown, message = '入力内容を確認してください'): asserts value {
  if (!value) throw new RuleError(message)
}
function int(n: number, max = 999999999, min = 0) {
  check(Number.isInteger(n) && n >= min && n <= max)
}
function text(t: string, max = 24, required = true) {
  check(typeof t === 'string' && t.length <= max && (!required || t.trim().length > 0))
  return t.trim()
}
function ratio(r: Ratio) {
  if (r !== null) int(r, 100)
}
function month(m: string) {
  check(typeof m === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(m))
}
function day(d: string) {
  month(d.slice(0, 7))
  check(/^20\d\d-\d\d-(0[1-9]|[12]\d|3[01])$/.test(d) && dayOf(d.slice(0, 7), +d.slice(-2)) === d)
}
function draft(s: DB, d: Draft) {
  int(d.amount, 999999999, 1)
  ratio(d.ratio)
  day(d.date)
  check(d.payer === 'h' || d.payer === 'w')
  const c = s.cats.find((x) => x.id === d.cat)
  check(c, 'カテゴリを選んでください')
  const p = plan(s, d.cat, d.date.slice(0, 7))
  check(p, 'カテゴリの適用開始前です')
  const husband = d.ratio === null ? null : Math.round((d.amount * d.ratio) / 100)
  return {
    date: d.date,
    amount: d.amount,
    payer: d.payer,
    cat: c.id,
    title: c.name,
    memo: text(d.memo, 300, false),
    ratio: d.ratio,
    husband,
    wife: husband === null ? null : d.amount - husband,
    plan: p.id,
  }
}
export function locked(s: DB, m: string) {
  const p = period(s, m)
  return !!p && p.status !== 'open'
}
function open(s: DB, m: string) {
  check(!locked(s, m), m + ' は確定済みです。精算画面で再開してください')
}
export const conflict = '他の操作で内容が変わりました。最新の内容を確認してください'
export const duplicate = '同じ日・金額・カテゴリ・支払者の明細があります'
export function due(s: DB, today: string) {
  const list: { r: Rule; date: string; key: string }[] = []
  const keys = new Set(s.entries.map((x) => x.fixed))
  for (const r of s.rules.filter((r) => r.active)) {
    for (let m = r.start; m <= today.slice(0, 7) && (!r.end || m <= r.end); m = shift(m, 1)) {
      const date = dayOf(m, r.day),
        key = r.id + '_' + m
      if (date <= today && !keys.has(key)) list.push({ r, date, key })
    }
  }
  return list
}
export function recurring(s: DB, now: number) {
  for (const { r, date, key } of due(s, localDay(now))) {
    if (locked(s, date.slice(0, 7))) continue
    const d = draft(s, {
      ...r,
      date,
      ratio: r.inherit ? plan(s, r.cat, date.slice(0, 7)).ratio : r.ratio,
    })
    s.entries.push({ ...d, id: key, version: 1, fixed: key, deleted: '' })
    s.ops.push({ id: key, kind: 'auto', actor: 'system', target: key, at: new Date(now).toISOString() })
  }
}
export function apply(s: DB, cmd: Command, actor: Role, now = Date.now()) {
  const at = new Date(now).toISOString(),
    today = localDay(now),
    current = today.slice(0, 7)
  const { kind, id } = cmd
  check(typeof id === 'string' && /^[\w-]{8,64}$/.test(id))
  if (s.ops.some((x) => x.id === id)) return
  if (kind !== 'save' && kind !== 'delete') check(s.ops.length === cmd.rev, conflict)
  let target = id
  switch (cmd.kind) {
    case 'save':
    case 'delete': {
      const e = s.entries.find((x) => x.id === cmd.edit)
      if (cmd.edit || cmd.kind === 'delete') {
        check(e && !e.deleted && e.version === cmd.version, conflict)
        open(s, e.date.slice(0, 7))
        target = e.id
      }
      if (cmd.kind === 'delete') {
        e!.deleted = at
        e!.version++
        break
      }
      const d = draft(s, cmd.draft)
      open(s, d.date.slice(0, 7))
      if (!cmd.allowDouble)
        check(
          !s.entries.some(
            (x) =>
              !x.deleted &&
              x.id !== e?.id &&
              x.date === d.date &&
              x.cat === d.cat &&
              x.amount === d.amount &&
              x.payer === d.payer,
          ),
          duplicate,
        )
      if (e) {
        if (e.cat === d.cat && e.date === d.date) {
          d.title = e.title
          d.plan = e.plan
        }
        Object.assign(e, d)
        e.version++
      } else {
        check(!s.entries.some((x) => x.id === id))
        s.entries.push({ ...d, id, version: 1, fixed: '', deleted: '' })
      }
      break
    }
    case 'names': {
      const a = text(cmd.h, 12),
        b = text(cmd.w, 12)
      check(a !== b, '異なる表示名を指定してください')
      s.users[0].name = a
      s.users[1].name = b
      break
    }
    case 'move': {
      const i = s.cats.findIndex((c) => c.id === cmd.cat),
        j = i + cmd.offset
      check(i >= 0 && Math.abs(cmd.offset) === 1 && Number.isInteger(j) && j >= 0 && j < s.cats.length)
      ;[s.cats[i], s.cats[j]] = [s.cats[j], s.cats[i]]
      target = cmd.cat
      break
    }
    case 'category': {
      const { unit, budget, ratio: r, category: c } = cmd
      check(['month', 'year', 'none'].includes(unit) && typeof c.active === 'boolean')
      int(budget, 999999999, unit === 'none' ? 0 : 1)
      ratio(r)
      const existing = s.cats.find((x) => x.id === c.id)
      check(!c.id || existing)
      if (id.startsWith(removalPrefix)) {
        const reason = removalBlocker(s, c.id)
        check(!reason, reason)
        check(existing && !c.active && unit === 'none')
      }
      target = existing?.id || id
      const row = { id: target, name: text(c.name), icon: text(c.icon), active: c.active }
      check(!s.cats.some((x) => x.id !== target && x.name === row.name), '同じカテゴリ名があります')
      const prev = plan(s, target, current)
      check(
        row.active || s.cats.some((other) => other.active && other.id !== target),
        '入力用に1件以上のカテゴリを表示してください',
      )
      if (existing) Object.assign(existing, row)
      else s.cats.push(row)
      const next = { unit, budget: unit === 'none' ? 0 : budget, ratio: r, cat: target }
      const from = budgetStart(s, current, prev?.unit, unit)
      if (!prev || from === current) {
        s.plans.push({ ...next, from: unit === 'year' ? current.slice(0, 4) + '-01' : current, id })
        break
      }
      // Replace any pending version while preserving previous periods.
      for (const p of s.plans) if (p.cat === target && p.from > current) p.cancelled = true
      s.plans.push({ ...prev, ratio: r, id: id + '_now', from: current })
      if (unit !== prev.unit || prev.budget !== next.budget) {
        s.plans.push({ ...next, from, id })
      }
      break
    }
    case 'rule': {
      const r = cmd.rule
      check(
        !r.active || !removedCategories(s).has(r.cat),
        '削除済みのカテゴリです。別のカテゴリを選んでください',
      )
      month(r.start)
      if (r.end) {
        month(r.end)
        check(r.end >= r.start)
      }
      check(typeof r.active === 'boolean' && typeof r.inherit === 'boolean' && typeof r.end === 'string')
      int(r.day, 31, 1)
      const old = s.rules.find((x) => x.id === r.id)
      check(old || (!r.id && r.start >= current), '新しい固定費の開始は今月以降です')
      check(!old || r.start >= old.start || r.start >= current)
      draft(s, { ...r, date: r.start + '-01' })
      target = old?.id || id
      const row = {
        id: target,
        cat: r.cat,
        amount: r.amount,
        payer: r.payer,
        ratio: r.ratio,
        memo: r.memo,
        day: r.day,
        start: r.start,
        end: r.end,
        active: r.active,
        inherit: r.inherit,
      }
      if (old) Object.assign(old, row)
      else s.rules.push(row)
      break
    }
    case 'reopen':
    case 'pay':
    case 'close': {
      const m = cmd.month
      month(m)
      target = m
      const last = period(s, m)
      if (cmd.kind === 'reopen') {
        check(locked(s, m))
        s.periods.push({ ...last, id, status: 'open', actor, at })
        break
      }
      if (cmd.kind === 'pay') {
        check(last?.status === 'closed' && last.net !== 0)
        s.payments.push({ period: last.id, month: m, value: last.net, actor, at })
        last.status = 'paid'
        break
      }
      open(s, m)
      check(m <= current)
      const { known, pending, calc } = summary(s, m)
      check(!pending.length, '未定の負担割合を決めてください')
      check(known.length || calc.prior, '支出がありません')
      check(
        !s.rules.some(
          (r) =>
            r.active &&
            r.start <= m &&
            (!r.end || r.end >= m) &&
            !s.entries.some((e) => e.fixed === r.id + '_' + m),
        ),
        '未登録の固定費があります',
      )
      s.periods.push({ id, month: m, actor, at, status: calc.net ? 'closed' : 'paid', ...calc })
      s.lines.push(...known.map((e) => ({ ...e, period: id })))
      break
    }
    default:
      throw new RuleError('未対応の操作です')
  }
  s.ops.push({ id, actor, kind, target, at })
}
