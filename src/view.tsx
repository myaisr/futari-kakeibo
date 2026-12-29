import { useState, useEffect, useRef, type ReactNode } from 'react'
import {
  House,
  ReceiptText,
  ChartColumn,
  ArrowRightLeft,
  SlidersHorizontal,
  Plus,
  ChevronRight,
  ChevronDown,
  ArrowRight,
  CloudCheck,
  CloudOff,
  ShoppingBasket,
  ShoppingBag,
  Utensils,
  Sofa,
  Droplet,
  Briefcase,
  Globe,
  TrainFront,
  Heart,
  Gift,
  Coffee,
  Car,
  Shirt,
  Music,
  Book,
  Search,
  Wallet,
  Grid2X2,
  Repeat,
  CircleDivide,
  Moon,
  CircleAlert,
  X,
  Check,
  Delete,
  Calendar,
  User,
  PenLine,
  ArrowUp,
  ArrowDown,
  Trash2,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react'
import {
  type DB,
  type Ratio,
  type Plan,
  type Category,
  type Entry,
  type Draft,
  type Unit,
  type Role,
  type Rule,
  localDay,
  entries,
  summary,
  sum,
  period,
  budgets,
  shift,
  plan,
  scheduledPlan,
  budgetStart,
  dayOf,
  due,
  removedCategories,
  removalBlocker,
  planBeforeRemoval,
} from './ledger'
import type { Controls, UserAction } from './main'
import type { Job } from './connect'
const icons: Record<string, LucideIcon> = {
  basket: ShoppingBasket,
  bag: ShoppingBag,
  meal: Utensils,
  sofa: Sofa,
  home: House,
  water: Droplet,
  case: Briefcase,
  globe: Globe,
  train: TrainFront,
  heart: Heart,
  gift: Gift,
  coffee: Coffee,
  car: Car,
  shirt: Shirt,
  music: Music,
  book: Book,
}
const tabs = [House, ReceiptText, ChartColumn, ArrowRightLeft, SlidersHorizontal]
const tabNames = ['ホーム', '履歴', '予算・分析', '精算', '設定']
const yen = (v: number) => '¥' + Math.abs(v).toLocaleString('ja-JP')
const signed = (v: number) => (v < 0 ? '−' : v > 0 ? '+' : '') + yen(v)
const percent = (a: number, b: number) => (b ? Math.round((a / b) * 100) + '%' : '—')
const monthLabel = (m: string) => m.slice(0, 4) + '年' + Number(m.slice(-2)) + '月'
const shortDate = (d: string) => Number(d.slice(5, 7)) + '/' + Number(d.slice(-2))
const unitNames = { month: '月間', year: '年間', none: '予算なし' }
const budgetLabel = ({ unit, budget }: Pick<Plan, 'unit' | 'budget'>) =>
  unit === 'none' ? unitNames.none : unitNames[unit] + ' ' + yen(budget)
const scheduleLabel = (p: Plan) => monthLabel(p.from) + 'から ' + budgetLabel(p)

export function categoryNotice(before: DB, saved: DB, id: string) {
  const now = localDay().slice(0, 7)
  const future = scheduledPlan(saved, id, now)
  if (future) return '保存しました。' + scheduleLabel(future)
  if (scheduledPlan(before, id, now) && !removedCategories(before).has(id))
    return '予算の変更予定を取り消しました'
  return '保存しました'
}
const ratioLabel = (r: Ratio) => (r === null ? '割合未定' : r + ' : ' + (100 - r))
function Badge({ icon }: { icon: string }) {
  const I = icons[icon] || Grid2X2
  return (
    <i className={'icon ' + icon}>
      <I size={21} />
    </i>
  )
}
function Amount({ n }: { n: number }) {
  return (
    <div className="money">
      <span>¥</span>
      {Math.abs(n).toLocaleString('ja-JP')}
    </div>
  )
}
function Meter({ a, b }: { a: number; b: number }) {
  return (
    <div className={'meter ' + (a > b ? 'excess' : '')}>
      <div style={{ width: (b ? Math.min((a / b) * 100, 100) : 0) + '%' }} />
    </div>
  )
}
function Remaining({ v }: { v: number }) {
  return (
    <span className={v < 0 ? 'warning' : ''}>
      {v < 0 ? '超過' : '残り'} <strong>{yen(v)}</strong>
    </span>
  )
}
function NumberField({ v, set, label }: { v: number; set: (v: number) => void; label: string }) {
  return (
    <input
      aria-label={label}
      type="text"
      inputMode="numeric"
      value={v || ''}
      placeholder="0"
      onChange={(e) => set(+e.target.value.replace(/\D/g, '').slice(0, 9))}
    />
  )
}
function RatioField({ v, set, names }: { v: Ratio; set: (r: Ratio) => void; names: string[] }) {
  return (
    <div className="ratio">
      <div className="row">
        <b>負担割合</b>
        <label className="inline">
          <input
            type="checkbox"
            checked={v === null}
            onChange={(e) => set(e.target.checked ? null : 50)}
          />
          未定
        </label>
      </div>
      {v !== null && (
        <>
          <div className="row">
            <span>
              {names[0]} {v}%
            </span>
            <span>
              {names[1]} {100 - v}%
            </span>
          </div>
          <input
            aria-label="夫の割合"
            type="range"
            min="0"
            max="100"
            value={v}
            onChange={(e) => set(+e.target.value)}
          />
          <div className="row">
            {[0, 40, 50, 60, 100].map((n) => (
              <button
                type="button"
                className={n === v ? 'chip chosen' : 'chip'}
                key={n}
                onClick={() => set(n)}
              >
                {n}%
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
function Dialog({
  title,
  children,
  onClose,
  entry = false,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  entry?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [])
  return (
    <dialog
      className={entry ? 'editor' : ''}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className="modalHead">
        <button aria-label="閉じる" onClick={onClose}>
          <X />
        </button>
        <b>{title}</b>
        <span />
      </div>
      {children}
    </dialog>
  )
}
type Panel =
  | 'new'
  | 'members'
  | 'cats'
  | 'cat'
  | 'rules'
  | 'rule'
  | 'appearance'
  | 'sync'
  | 'periods'
  | 'details'
  | 'breakdown'
  | 'about'
function Delta({ a, b }: { a: number; b: number }) {
  return <b>{b ? (a > b ? '+' : '') + ((a / b - 1) * 100).toFixed(1) + '%' : signed(a - b)}</b>
}
export function Ledger(c: Controls) {
  const { db: s, online, actor, busy, jobs, preview } = c
  const today = localDay(),
    now = today.slice(0, 7)
  const [m, month] = useState(now),
    [tab, page] = useState(0),
    [unit, unitSet] = useState<'month' | 'year'>('month')
  const [panel, show] = useState<Panel>(),
    [edit, setEdit] = useState<Entry>(),
    [job, setJob] = useState<Job>(),
    [cat, setCat] = useState<Category>(),
    [rule, setRule] = useState<Rule>()
  const [keyword, search] = useState(''),
    [category, filterCat] = useState(''),
    [payer, filterPayer] = useState(''),
    [theme, themeSet] = useState(localStorage.getItem('futari-theme') || 'auto')
  const [rev, version] = useState(0)
  const names = s.users.map((x) => x.name),
    name = (r: Role) => names[r === 'h' ? 0 : 1]
  const removed = removedCategories(s)
  const categories = s.cats.filter((x) => !removed.has(x.id))
  const getCat = (id: string) => s.cats.find((x) => x.id === id)!
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('futari-theme', theme)
  }, [theme])
  const go = (t: number) => {
    page(t)
    show(undefined)
    window.scrollTo(0, 0)
  }
  const open = (p: Panel) => {
    version(s.ops.length)
    show(p)
  }
  const close = () => {
    if (!busy) show(undefined)
  }
  const newEntry = (e?: Entry, j?: Job) => {
    setEdit(e)
    setJob(j)
    open('new')
  }
  const list = entries(s, m)
    .reverse()
    .sort((a, b) => b.date.localeCompare(a.date))
  const total = sum(list),
    { pending, known, calc: k } = summary(s, m),
    p = period(s, m),
    fixed = due(s, today)
  const status = p?.status === 'paid' ? '精算済み' : p?.status === 'closed' ? '送金待ち' : '未精算'
  const reverse = k.net < 0
  const direction = (v: number) =>
    v === 0 ? '送金不要' : v > 0 ? names[1] + ' → ' + names[0] : names[0] + ' → ' + names[1]
  const months = (
    <label className="month">
      {monthLabel(m)}
      <ChevronDown size={15} />
      <input
        type="month"
        min="2000-01"
        max="2099-12"
        aria-label="表示年月"
        value={m}
        onChange={(e) => {
          if (/^20\d\d-\d\d$/.test(e.target.value)) month(e.target.value)
        }}
      />
    </label>
  )
  const row = (e: Entry, history = false) => (
    <button key={e.id} className="entry row" onClick={() => newEntry(e)}>
      <Badge icon={getCat(e.cat).icon} />
      <div className="grow">
        <b>{e.title}</b>
        <small>
          {!history && shortDate(e.date) + '　'}
          {e.memo && e.memo + ' · '}
          {name(e.payer)}
        </small>
      </div>
      <div className="right">
        <strong>{yen(e.amount)}</strong>
        {(history || e.ratio === null) && (
          <small className={e.ratio === null ? 'warning' : ''}>{ratioLabel(e.ratio)}</small>
        )}
      </div>
    </button>
  )
  const filtered = list.filter(
    (x) =>
      (!category || x.cat === category) &&
      (!payer || payer === x.payer) &&
      (x.title + ' ' + x.memo + ' ' + getCat(x.cat).name)
        .toLowerCase()
        .includes(keyword.trim().toLowerCase()),
  )
  const budget = (u: 'month' | 'year') => {
    const { actual, limit } = budgets(s, m, u)
    return (
      <button
        className="budget"
        onClick={() => {
          unitSet(u)
          go(2)
        }}
      >
        <div className="row">
          {unitNames[u]}予算<b>{percent(actual, limit)}</b>
        </div>
        <Meter a={actual} b={limit} />
        <small>
          <Remaining v={limit - actual} />
        </small>
      </button>
    )
  }
  const home = (
    <>
      <header>
        {months}
        <button className="link" onClick={() => open(preview ? 'about' : 'sync')}>
          {preview ? (
            'デモ · 保存なし'
          ) : !online || jobs.length ? (
            <>
              <CloudOff />
              未送信 {jobs.length}件
            </>
          ) : (
            <>
              <CloudCheck />
              同期済み
            </>
          )}
        </button>
      </header>
      <div className="sum">
        <small>{m === now ? '今月' : monthLabel(m)}の総支出</small>
        <Amount n={total} />
      </div>
      <div className="card budgets">
        {budget('month')}
        {budget('year')}
      </div>
      <button className="card balance" onClick={() => go(3)}>
        <div className="row">
          <b className="grow">{status === '未精算' ? '精算見込み' : status}</b>
          {pending.length > 0 && <span className="warn">要確認 {pending.length}件</span>}
          <ChevronRight size={17} />
        </div>
        <div className="row">
          <b>{direction(k.net)}</b>
          <strong>{yen(k.net)}</strong>
        </div>
      </button>
      <h2>
        最近の支出
        <button
          className="link"
          onClick={() => {
            search('')
            filterCat('')
            filterPayer('')
            go(1)
          }}
        >
          すべて見る <ChevronRight />
        </button>
      </h2>
      {list.slice(0, 3).map((e) => row(e))}
      {!list.length && <p>まだ支出がありません</p>}
      <div className="add">
        <button className="primary" onClick={() => newEntry()}>
          <Plus />
          支出を追加
        </button>
      </div>
    </>
  )
  const history = (
    <>
      <header>
        支出履歴
        <button aria-label="支出を追加" className="round" onClick={() => newEntry()}>
          <Plus />
        </button>
      </header>
      <label className="search">
        <Search size={20} />
        <input
          type="search"
          value={keyword}
          placeholder="メモ・カテゴリを検索"
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <div className="filters row">
        {months}
        <select aria-label="カテゴリ" value={category} onChange={(e) => filterCat(e.target.value)}>
          <option value="">カテゴリ</option>
          {s.cats
            .filter((x) => !removed.has(x.id) || category === x.id || list.some((e) => e.cat === x.id))
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
                {removed.has(x.id) && '（削除済み）'}
              </option>
            ))}
        </select>
        <select aria-label="支払者" value={payer} onChange={(e) => filterPayer(e.target.value)}>
          <option value="">支払者</option>
          {s.users.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </div>
      <h2>
        <small>表示中の合計</small>
        {yen(sum(filtered))}
      </h2>
      {filtered.map((e, i) => (
        <div key={e.id}>
          {filtered[i - 1]?.date !== e.date && (
            <h3>
              {Number(e.date.slice(5, 7))}月{Number(e.date.slice(-2))}日（
              {'日月火水木金土'[new Date(e.date).getUTCDay()]}）
            </h3>
          )}
          {row(e, true)}
        </div>
      ))}
      {!filtered.length && <p>該当する支出はありません</p>}
    </>
  )
  const b = budgets(s, m, unit),
    rate = b.limit ? Math.round((b.actual / b.limit) * 100) : 0
  const trend = Array.from({ length: 6 }, (_, i) => {
    const key = shift(m, i - 5)
    return { key, n: sum(entries(s, key)) }
  })
  const comp = (n: number) =>
    sum(entries(s, shift(m, n)).filter((e) => m !== now || e.date.slice(-2) <= today.slice(-2)))
  const analysis = (
    <>
      <header>予算・分析{months}</header>
      <div className="switch">
        {(['month', 'year'] as const).map((u) => (
          <button key={u} className={unit === u ? 'selected' : ''} onClick={() => unitSet(u)}>
            {unitNames[u]}
          </button>
        ))}
      </div>
      <div className="card breakdown row">
        <div
          className="donut"
          style={{
            background: 'conic-gradient(var(--green) ' + Math.min(rate, 100) + '%,var(--light) 0)',
          }}
        >
          <b>{percent(b.actual, b.limit)}</b>
        </div>
        <div className="grow">
          <small>
            {unitNames[unit]}予算の{b.limit >= b.actual ? '残り' : '超過'}
          </small>
          <strong className={b.limit < b.actual ? 'warning' : ''}>{yen(b.limit - b.actual)}</strong>
          <small>
            {yen(b.actual)} / {yen(b.limit)}
          </small>
        </div>
      </div>
      <h2>
        総支出の推移
        <button className="link" onClick={() => open('breakdown')}>
          内訳を見る
          <ChevronRight />
        </button>
      </h2>
      <div className="card chart">
        <div className="row">
          <strong>{yen(total)}</strong>
          <small>
            前月比 <Delta a={comp(0)} b={comp(-1)} />
            　前年比 <Delta a={comp(0)} b={comp(-12)} />
          </small>
        </div>
        <div className="bars">
          {trend.map((x) => (
            <button key={x.key} title={yen(x.n)} onClick={() => month(x.key)}>
              <span
                style={{ height: Math.max(2, (72 * x.n) / Math.max(1, ...trend.map((t) => t.n))) }}
              />
              {+x.key.slice(-2)}月
            </button>
          ))}
        </div>
      </div>
      <h2>
        カテゴリ別予算 <small>全{b.rows.length}件</small>
      </h2>
      {b.rows.map((x) => (
        <button
          key={x.id}
          className="row bud"
          onClick={() => {
            filterCat(x.id)
            search('')
            filterPayer('')
            go(1)
          }}
        >
          <Badge icon={x.icon} />
          <div className="grow">
            <div className="row">
              <b>{x.name}</b>
              <Remaining v={x.limit - x.actual} />
            </div>
            <Meter a={x.actual} b={x.limit} />
            <div className="row">
              <small>
                {yen(x.actual)} / {yen(x.limit)}
              </small>
              <small>{percent(x.actual, x.limit)}</small>
            </div>
          </div>
        </button>
      ))}
      <p>総支出には予算なしの支出も含みます。当月の比較は各月の同日までです。</p>
    </>
  )
  const mat = (title: string, a: string, b: string) => (
    <div className="matrix">
      <span>{title}</span>
      <b>{a}</b>
      <b>{b}</b>
    </div>
  )
  const face = (idx: number) => (
    <span className="inline">
      <i className={'face f' + idx}>{names[idx][0]}</i>
      {names[idx]}
    </span>
  )
  const settle = (
    <>
      <header>精算{months}</header>
      <div className="card transfer">
        <small>
          {status}
          {status === '未精算' ? ' · 見込み' : ''}
        </small>
        <div className="people">
          {k.net === 0 ? (
            '送金不要'
          ) : (
            <>
              {face(reverse ? 0 : 1)}
              <ArrowRight />
              {face(reverse ? 1 : 0)}
            </>
          )}
        </div>
        <Amount n={k.net} />
      </div>
      <h2>
        計算の内訳
        <button className="link" onClick={() => open('details')}>
          明細を見る
          <ChevronRight />
        </button>
      </h2>
      <div className="card">
        {mat('精算対象', names[0], names[1])}
        {mat('支払実績', yen(k.paidH), yen(k.paidW))}
        {mat('本来の負担額', yen(k.dueH), yen(k.dueW))}
        {mat('差額', signed(k.paidH - k.dueH), signed(k.paidW - k.dueW))}
      </div>
      {k.prior !== 0 && (
        <p>
          送金済み　{direction(k.prior)}　{yen(k.prior)}
          <br />
          送金済みの金額を差し引いています。
        </p>
      )}
      {pending.length > 0 && (
        <button className="notice" onClick={() => open('details')}>
          <CircleAlert />
          <div className="grow">
            負担割合が未定の支出が{pending.length}件あります
            <small>{yen(sum(pending))} を精算から除外中</small>
          </div>
          <ChevronRight />
        </button>
      )}
      {fixed.some((x) => x.date.startsWith(m)) && (
        <aside>固定費が未登録です。精算を再開して同期してください。</aside>
      )}
      {status === '未精算' ? (
        <button
          disabled={
            busy ||
            !!pending.length ||
            !!jobs.length ||
            !online ||
            (!known.length && !k.prior) ||
            m > now
          }
          className="primary"
          onClick={() =>
            confirm(
              '2人とも未送信の支出がないことを確認しましたか？ ' +
                monthLabel(m) +
                'の金額を確定します。',
            ) && c.commit({ kind: 'close', month: m })
          }
        >
          精算を確定
        </button>
      ) : (
        <>
          {status === '送金待ち' && (
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                confirm(
                  direction(k.net) +
                    ' ' +
                    yen(k.net) +
                    ' の送金を記録します。実際の送金は済みましたか？',
                ) && c.commit({ kind: 'pay', month: m })
              }
            >
              送金済みにする
            </button>
          )}
          <button
            className="secondary"
            disabled={busy}
            onClick={() =>
              confirm('送金記録を保持して精算を再開しますか？') && c.commit({ kind: 'reopen', month: m })
            }
          >
            修正・再精算のために再開
          </button>
        </>
      )}
      <button className="past" onClick={() => open('periods')}>
        <ReceiptText />
        過去の精算履歴
        <ChevronRight />
      </button>
    </>
  )
  const setting = (Icon: LucideIcon, t: string, d: string, dest: Panel, color = '') => (
    <button className="setting row" onClick={() => open(dest)}>
      <i className={'icon ' + color}>
        <Icon size={20} />
      </i>
      <b className="grow">{t}</b>
      <small>{d}</small>
      <ChevronRight size={16} />
    </button>
  )
  const themes: Record<string, string> = { auto: 'システムに合わせる', light: 'ライト', dark: 'ダーク' }
  const settings = (
    <>
      <header>設定</header>
      <h3>メンバー</h3>
      <button className="card row members" onClick={() => open('members')}>
        {face(actor === 'h' ? 0 : 1)}
        <small>自分</small>
        <div className="grow" />
        {face(actor === 'h' ? 1 : 0)}
        <ChevronRight size={16} />
      </button>
      <h3>家計の設定</h3>
      <div className="card">
        {setting(Grid2X2, 'カテゴリ管理', categories.length + '件', 'cats')}
        {setting(Wallet, '予算管理', '月間・年間', 'cats', 'bag')}
        {setting(CircleDivide, '負担割合', 'カテゴリごと', 'cats', 'sofa')}
        {setting(
          Repeat,
          '固定費',
          '毎月 ' + s.rules.filter((x) => x.active).length + '件',
          'rules',
          'case',
        )}
      </div>
      <h3>アプリの設定</h3>
      <div className="card">
        {setting(Moon, '外観', themes[theme], 'appearance', 'bag')}
        {setting(
          CloudCheck,
          'データ同期',
          preview
            ? 'デモ'
            : jobs.length
              ? '未送信 ' + jobs.length + '件'
              : online
                ? '同期済み'
                : 'オフライン',
          'sync',
        )}
      </div>
      <button className="past" onClick={() => open('about')}>
        <img src="./icon.svg" width="26" alt="" />
        ふたりの家計簿
      </button>
    </>
  )
  const done = async (mutation: UserAction) => {
    if (await c.commit(mutation, rev)) show(undefined)
  }
  function simple(title: string, children: ReactNode) {
    return (
      <Dialog title={title} onClose={close}>
        {children}
      </Dialog>
    )
  }
  const activeMonth = entries(s, unit === 'year' ? m.slice(0, 4) : m)
  const totals = s.cats
    .map((x) => ({ ...x, n: sum(activeMonth.filter((e) => e.cat === x.id)) }))
    .filter((x) => x.n)
    .sort((x, y) => y.n - x.n)
  return (
    <div className={'shell t' + tab}>
      <main>
        {!online && tab !== 4 ? (
          <>
            <header>オフライン入力</header>
            <p>履歴の確認、編集、精算にはログインが必要です。</p>
            <button className="primary" onClick={() => newEntry()}>
              支出を追加
            </button>
            <button className="secondary" onClick={() => open('sync')}>
              未送信分を確認
            </button>
          </>
        ) : (
          [home, history, analysis, settle, settings][tab]
        )}
      </main>
      <nav>
        {tabs.map((I, i) => (
          <button key={i} className={i === tab ? 'active' : ''} onClick={() => go(i)}>
            <I size={23} />
            {tabNames[i]}
          </button>
        ))}
      </nav>
      {preview && tab !== 0 && (
        <button className="demo" onClick={() => open('about')}>
          デモ
        </button>
      )}
      {!preview && jobs.length > 0 && (
        <button className="pending" onClick={() => open('sync')}>
          未送信 {jobs.length}件
        </button>
      )}
      {panel === 'new' && <Editor {...{ s, names, actor, busy, edit, job, close, done, c }} />}
      {panel === 'members' &&
        simple(
          'メンバー',
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              done({ kind: 'names', h: String(data.get('h')), w: String(data.get('w')) })
            }}
          >
            {s.users.map((u) => (
              <label key={u.id}>
                {u.id === 'h' ? '夫' : '妻'}の表示名
                <input maxLength={12} required name={u.id} defaultValue={u.name} />
              </label>
            ))}
            <button className="primary" disabled={busy}>
              保存する
            </button>
          </form>,
        )}
      {panel === 'appearance' &&
        simple(
          '外観',
          Object.entries(themes).map(([id, t]) => (
            <button
              className="setting row"
              key={id}
              onClick={() => {
                themeSet(id)
                close()
              }}
            >
              {t}
              {theme === id && <Check />}
            </button>
          )),
        )}
      {panel === 'cats' &&
        simple(
          'カテゴリ・予算・負担割合',
          <>
            {categories.map((x, i) => {
              const q = plan(s, x.id, now)
              const future = scheduledPlan(s, x.id, now)
              return (
                <div className="row setting" key={x.id}>
                  <button
                    className="grow row"
                    onClick={() => {
                      setCat(x)
                      open('cat')
                    }}
                  >
                    <Badge icon={x.icon} />
                    <div className="grow">
                      {x.name}
                      {!x.active && '（非表示）'}
                      <small>
                        {future && '現在 '}
                        {budgetLabel(q)} · {ratioLabel(q.ratio)}
                      </small>
                      {future && <small className="budgetSchedule">{scheduleLabel(future)}</small>}
                    </div>
                  </button>
                  {[-1, 1].map((offset) => (
                    <button
                      key={offset}
                      className="move"
                      disabled={busy || !categories[i + offset]}
                      aria-label={x.name + (offset === 1 ? 'を下へ' : 'を上へ')}
                      onClick={() => c.commit({ kind: 'move', cat: x.id, offset })}
                    >
                      {offset === 1 ? <ArrowDown /> : <ArrowUp />}
                    </button>
                  ))}
                </div>
              )
            })}
            <button
              className="primary"
              onClick={() => {
                setCat(undefined)
                open('cat')
              }}
            >
              <Plus />
              カテゴリを追加
            </button>
            {removed.size > 0 && (
              <details>
                <summary>削除済みのカテゴリ（{removed.size}件）</summary>
                {s.cats
                  .filter((x) => removed.has(x.id))
                  .map((x) => (
                    <button
                      className="row setting"
                      key={x.id}
                      onClick={() => {
                        setCat({ ...x, active: true })
                        open('cat')
                      }}
                    >
                      <Badge icon={x.icon} />
                      <span className="grow">{x.name}</span>
                      <b className="link">復元</b>
                    </button>
                  ))}
              </details>
            )}
          </>,
        )}
      {panel === 'cat' &&
        simple(
          !cat ? 'カテゴリを追加' : removed.has(cat.id) ? 'カテゴリを復元' : 'カテゴリを編集',
          <CategoryForm {...{ s, names, cat, busy, done }} restoring={!!cat && removed.has(cat.id)} />,
        )}
      {panel === 'rules' &&
        simple(
          '毎月の固定費',
          <>
            {!s.rules.length && <p>家賃など、毎月決まった日に支払う費用を登録できます。</p>}
            {s.rules.map((r) => (
              <button
                key={r.id}
                className="row setting"
                onClick={() => {
                  setRule(r)
                  open('rule')
                }}
              >
                <Badge icon={getCat(r.cat).icon} />
                <div className="grow">
                  {getCat(r.cat).name}
                  <small>
                    {r.active ? '毎月' + r.day + '日' : '停止中'} · {r.memo}
                  </small>
                </div>
                {yen(r.amount)}
                <ChevronRight />
              </button>
            ))}
            <button
              className="primary"
              onClick={() => {
                setRule(undefined)
                open('rule')
              }}
            >
              <Plus />
              固定費を追加
            </button>
          </>,
        )}
      {panel === 'rule' &&
        simple(
          rule ? '固定費を編集' : '固定費を追加',
          <RuleForm {...{ s, names, actor, rule, busy, done }} />,
        )}
      {panel === 'about' &&
        simple(
          'ふたりの家計簿',
          <div className="about">
            <img src="./icon.svg" width={64} alt="" />
            <p>
              {preview
                ? '体験用デモです。表示・入力内容はこの画面だけで扱い、再読み込みでリセットします。Googleへの接続は無効です。実際の家計情報は入力しないでください。'
                : '共有家計簿・日本円 / 日本時間'}
            </p>
            <p>iPhoneのSafariで共有ボタンから「ホーム画面に追加」を選び、ホーム画面から起動できます。</p>
            {preview && (
              <button className="secondary" onClick={c.exit}>
                デモをリセット
              </button>
            )}
          </div>,
        )}
      {panel === 'sync' &&
        simple(
          'データ同期',
          <>
            <p>
              {preview
                ? 'デモの操作内容は、再読み込みで消去されます。'
                : '未送信 ' + jobs.length + '件。端末のデータを消去する前に同期してください。'}
            </p>
            {jobs.map((j) => (
              <button
                className="setting row"
                key={j.id}
                disabled={j.attempted}
                onClick={() => newEntry(undefined, j)}
              >
                {shortDate(j.draft.date)} {getCat(j.draft.cat)?.name} {yen(j.draft.amount)}{' '}
                {j.attempted ? '再確認中' : '編集'}
              </button>
            ))}
            {!preview && (
              <button
                className="primary"
                disabled={busy}
                onClick={async () => {
                  close()
                  await c.sync()
                }}
              >
                <RefreshCw />
                {!online ? '再ログイン・同期' : '今すぐ同期'}
              </button>
            )}
            <button
              className="secondary"
              disabled={busy}
              onClick={() =>
                confirm(
                  preview ? 'デモをリセットしますか？' : 'この端末のデータを消してログアウトしますか？',
                ) && c.exit()
              }
            >
              {preview ? 'リセット' : 'ログアウト'}
            </button>
          </>,
        )}
      {panel === 'details' &&
        simple(
          '精算の内訳',
          <>
            {pending.length > 0 && <h3>要確認 · タップして修正</h3>}
            {pending.map((e) => row(e, true))}
            <h3>精算対象　{yen(sum(known))}</h3>
            <p>
              {names[0]}の負担額を1円単位で四捨五入し、残額を{names[1]}が負担します。
            </p>
            {known.map((e) => (
              <div key={e.id}>
                {row(e, true)}
                <small>
                  {names[0]} {yen(e.husband!)}　{names[1]} {yen(e.wife!)}
                </small>
              </div>
            ))}
          </>,
        )}
      {panel === 'periods' &&
        simple(
          '精算履歴',
          <>
            {!s.periods.length && <p>精算履歴はありません。</p>}
            {[...s.periods].reverse().map((x) => (
              <details key={x.id}>
                <summary>
                  {x.month}　{x.status === 'open' ? '再開' : x.status === 'paid' ? '精算済み' : '確定'}　
                  {yen(x.net)}
                </summary>
                <p>
                  {new Date(x.at).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })}　{name(x.actor)}
                  <br />
                  {direction(x.net)}　{yen(x.net)}
                </p>
                {s.lines
                  .filter((l) => l.period === x.id)
                  .map((l) => (
                    <small key={l.id}>
                      {l.date} {l.title} {yen(l.amount)} · {name(l.payer)} · {ratioLabel(l.ratio)}
                    </small>
                  ))}
                {s.payments
                  .filter((v) => v.period === x.id)
                  .map((v) => (
                    <p key={v.at}>
                      送金記録　{v.at.slice(0, 10)} {yen(v.value)}
                    </p>
                  ))}
                <button
                  className="secondary"
                  onClick={() => {
                    month(x.month)
                    close()
                  }}
                >
                  この月の精算へ
                </button>
              </details>
            ))}
          </>,
        )}
      {panel === 'breakdown' &&
        simple(
          '支出内訳',
          <>
            <h2>
              {unit === 'year' ? m.slice(0, 4) + '年' : monthLabel(m)}　{yen(sum(activeMonth))}
            </h2>
            {totals.map((x) => (
              <div className="row bud" key={x.id}>
                <Badge icon={x.icon} />
                <div className="grow">
                  <div className="row">
                    {x.name}{' '}
                    <b>
                      {yen(x.n)} · {percent(x.n, sum(activeMonth))}
                    </b>
                  </div>
                  <Meter a={x.n} b={sum(activeMonth)} />
                </div>
              </div>
            ))}
          </>,
        )}
      {(busy || c.status) && (
        <div className="toast" role="status">
          {busy ? '保存・同期中…' : c.status}
        </div>
      )}
    </div>
  )
}
type Props = {
  s: DB
  names: string[]
  busy: boolean
  done: (m: UserAction) => Promise<void>
}
function Editor({
  s,
  names,
  actor,
  busy,
  edit,
  job,
  close,
  done,
  c,
}: Props & { actor: Role; edit?: Entry; job?: Job; close: () => void; c: Controls }) {
  const start = edit || job?.draft
  const [d, change] = useState<Draft>(
    start || { date: localDay(), cat: '', payer: actor, amount: 0, ratio: null, memo: '' },
  )
  const [ratio, expand] = useState(false),
    [note, write] = useState(!!start?.memo),
    [manual, override] = useState(!!start)
  const cats = s.cats.filter((x) => x.active || x.id === d.cat)
  function update(p: Partial<Draft>) {
    const v = { ...d, ...p }
    if ((p.cat && p.cat !== d.cat && (!manual || !!d.cat)) || (p.date && !manual)) {
      v.ratio = plan(s, v.cat, v.date.slice(0, 7))?.ratio ?? null
      override(false)
    }
    change(v)
  }
  function input(k: string) {
    const t = d.amount ? String(d.amount) : ''
    update({ amount: +(k === 'del' ? t.slice(0, -1) : (t + k).slice(0, 9)) })
  }
  async function save() {
    if (job) {
      if (await c.discard(job, d)) close()
    } else await done({ kind: 'save', draft: d, edit: edit?.id, version: edit?.version })
  }
  const remove = async () => {
    if (!confirm('この明細を削除しますか？')) return
    if (edit) await done({ kind: 'delete', edit: edit.id, version: edit.version })
    if (job && (await c.discard(job))) close()
  }
  return (
    <Dialog entry title={job ? '未送信の支出' : edit ? '支出を編集' : '支出を追加'} onClose={close}>
      <div className="editorBody">
        <label className="amount">
          <small>金額</small>
          <span>
            ¥
            <input
              aria-label="金額"
              inputMode="numeric"
              placeholder="0"
              value={d.amount ? d.amount.toLocaleString('ja-JP') : ''}
              style={{
                width: Math.max(1, d.amount.toLocaleString('ja-JP').length) * 0.57 + 'em',
                fontSize: d.amount > 9999999 ? '32px' : '46px',
              }}
              onFocus={(e) => e.target.select()}
              onChange={(e) => update({ amount: +e.target.value.replace(/\D/g, '').slice(0, 9) })}
            />
          </span>
        </label>
        <div className="row">
          <b>カテゴリ</b>
          {(job || edit) && (
            <button className="danger" disabled={busy} onClick={remove}>
              <Trash2 size={17} />
              削除
            </button>
          )}
        </div>
        <div className="tiles">
          {cats.map((x) => {
            const I = icons[x.icon] || Grid2X2
            return (
              <button
                type="button"
                key={x.id}
                className={d.cat === x.id ? 'chosen' : ''}
                onClick={() => update({ cat: x.id })}
              >
                <I size={22} />
                <span>{x.name}</span>
              </button>
            )
          })}
        </div>
        <div className="card fields">
          <div className="row">
            <label className="picker">
              <Calendar />
              {d.date === localDay() ? '今日 ' : ''}
              {shortDate(d.date)}
              <ChevronDown />
              <input
                aria-label="日付"
                type="date"
                min="2000-01-01"
                max="2099-12-31"
                value={d.date}
                onChange={(e) => e.target.value && update({ date: e.target.value })}
              />
            </label>
            <label className="picker">
              <User />
              {names[d.payer === 'h' ? 0 : 1]}
              {d.payer === actor ? '（自分）' : ''}
              <ChevronDown />
              <select
                aria-label="支払者"
                value={d.payer}
                onChange={(e) => update({ payer: e.target.value as Role })}
              >
                {s.users.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button className="row" onClick={() => expand(!ratio)}>
            <CircleDivide />
            <span className="grow">負担割合</span>
            <b>
              {d.cat || manual
                ? d.ratio === null
                  ? '未定'
                  : names[0] + ' ' + d.ratio + '%　' + names[1] + ' ' + (100 - d.ratio) + '%'
                : '自動'}
            </b>
            <ChevronRight />
          </button>
          {ratio && (
            <RatioField
              names={names}
              v={d.ratio}
              set={(r) => {
                override(true)
                update({ ratio: r })
              }}
            />
          )}
          {note ? (
            <input
              aria-label="メモ"
              maxLength={300}
              autoFocus={!start?.memo}
              value={d.memo}
              onChange={(e) => update({ memo: e.target.value })}
              placeholder="メモ（任意）"
            />
          ) : (
            <button className="row" onClick={() => write(true)}>
              <PenLine />
              <span className="grow">メモを追加</span>
              <ChevronRight />
            </button>
          )}
        </div>
      </div>
      <button className="primary" disabled={busy || !d.cat || !d.amount} onClick={save}>
        <Check />
        保存する
      </button>
      <div className="pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'del'].map((k) => (
          <button key={k} aria-label={k === 'del' ? '1桁消す' : k} onClick={() => input(k)}>
            {k === 'del' ? <Delete /> : k}
          </button>
        ))}
      </div>
      {busy && <div className="toast">保存中…</div>}
    </Dialog>
  )
}
function CategoryForm({
  s,
  cat,
  names,
  busy,
  done,
  restoring,
}: Props & { cat?: Category; restoring: boolean }) {
  const blocker = cat && removalBlocker(s, cat.id)
  const now = localDay().slice(0, 7)
  const current = cat && plan(s, cat.id, now)
  const future = !restoring && cat && scheduledPlan(s, cat.id, now)
  const p = restoring && cat ? planBeforeRemoval(s, cat.id) : future || current
  const [v, set] = useState<Category>(cat || { id: '', name: '', icon: 'basket', active: true })
  const [unit, change] = useState<Unit>(p?.unit || 'month'),
    [budget, amount] = useState(p?.budget || 0),
    [r, ratio] = useState<Ratio>(p ? p.ratio : 50)
  const start = budgetStart(s, now, current?.unit, unit)
  const changed = current && (unit !== current.unit || (unit !== 'none' && budget !== current.budget))
  let preview = '予算の変更は' + monthLabel(start) + 'から適用されます'
  if (future && !changed) preview = '保存すると予算の変更予定を取り消します'
  else if (start === now) preview = '保存するとすぐに反映されます'
  else if (changed && (unit === 'none' || budget))
    preview = monthLabel(start) + 'から ' + budgetLabel({ unit, budget })
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (
          s.cats.some((x) => x.id !== v.id && x.name === v.name.trim() && removedCategories(s).has(x.id))
        ) {
          alert(
            '同名のカテゴリが削除済みです。「カテゴリ管理」の「削除済みのカテゴリ」から復元できます。',
          )
          return
        }
        done({ kind: 'category', category: v, unit, budget, ratio: r })
      }}
    >
      <label>
        カテゴリ名
        <input
          maxLength={24}
          value={v.name}
          onChange={(e) => set({ ...v, name: e.target.value })}
          required
        />
      </label>
      <b>アイコン</b>
      <div className="icons">
        {Object.keys(icons).map((key) => (
          <button
            key={key}
            type="button"
            aria-label={key}
            className={v.icon === key ? 'chosen' : ''}
            onClick={() => set({ ...v, icon: key })}
          >
            <Badge icon={key} />
          </button>
        ))}
      </div>
      <label>
        予算の単位
        <select value={unit} onChange={(e) => change(e.target.value as Unit)}>
          {Object.entries(unitNames).map(([key, t]) => (
            <option key={key} value={key}>
              {t}
            </option>
          ))}
        </select>
      </label>
      {unit !== 'none' && (
        <label>
          予算額（円）
          <NumberField v={budget} set={amount} label="予算額" />
        </label>
      )}
      {current && !restoring && (
        <div className="budgetPreview">
          <div>現在の予算　{budgetLabel(current)}</div>
          <div className="budgetSchedule" aria-live="polite">
            {preview}
          </div>
          {future && changed && (
            <button
              type="button"
              className="link"
              onClick={() => {
                change(current.unit)
                amount(current.budget)
              }}
            >
              現在の予算に戻す
            </button>
          )}
        </div>
      )}
      <RatioField v={r} set={ratio} names={names} />
      <label className="inline">
        <input
          type="checkbox"
          checked={v.active}
          onChange={(e) => set({ ...v, active: e.target.checked })}
        />
        入力画面に表示
      </label>
      {cat && <p>負担割合の変更は、保存後に入力する支出から適用されます。</p>}
      <button className="primary" disabled={busy || (!budget && unit !== 'none')}>
        {restoring ? '復元する' : '保存する'}
      </button>
      {cat && !restoring && (
        <>
          <button
            type="button"
            className="removeCategory danger"
            disabled={busy || !!blocker}
            onClick={() => {
              if (
                confirm(
                  '「' +
                    cat.name +
                    '」を削除しますか？\nふたりの入力候補から外れます。過去の支出と精算履歴は残ります。支出がある場合、月間予算は今月末、年間予算は今年末まで残ります。',
                )
              )
                done({ kind: 'removeCategory', cat: cat.id })
            }}
          >
            <Trash2 size={18} />
            カテゴリを削除
          </button>
          {blocker && <p>{blocker}</p>}
        </>
      )}
    </form>
  )
}
function RuleForm({ s, names, actor, rule, busy, done }: Props & { actor: Role; rule?: Rule }) {
  const m = localDay().slice(0, 7)
  const removed = removedCategories(s)
  const categories = s.cats.filter((x) => !removed.has(x.id))
  const [r, change] = useState<Rule>(
    rule || {
      id: '',
      amount: 0,
      cat: categories[0].id,
      day: 1,
      payer: actor,
      inherit: true,
      ratio: 50,
      memo: '',
      active: true,
      start: m,
      end: '',
    },
  )
  const set = (p: Partial<Rule>) => change({ ...r, ...p })
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (r.active && removed.has(r.cat)) {
          alert('削除済みのカテゴリです。別のカテゴリを選んでください。')
          return
        }
        done({ kind: 'rule', rule: r })
      }}
    >
      <label>
        カテゴリ
        <select value={r.cat} onChange={(e) => set({ cat: e.target.value })}>
          {removed.has(r.cat) && (
            <option value={r.cat} disabled>
              削除済み（変更してください）
            </option>
          )}
          {categories.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        金額（円）
        <NumberField v={r.amount} set={(amount) => set({ amount })} label="固定費の金額" />
      </label>
      <label>
        支払者
        <select value={r.payer} onChange={(e) => set({ payer: e.target.value as Role })}>
          {s.users.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        毎月の支払日
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={31}
          required
          value={r.day || ''}
          onChange={(e) => set({ day: +e.target.value })}
        />
      </label>
      <p>該当日がない月は月末に登録します。すでに登録した明細は変更されません。</p>
      <label>
        開始月
        <input
          type="month"
          required
          min={rule?.start || m}
          value={r.start}
          onChange={(e) => set({ start: e.target.value })}
        />
      </label>
      <label>
        終了月（任意）
        <input type="month" min={r.start} value={r.end} onChange={(e) => set({ end: e.target.value })} />
      </label>
      <label>
        メモ
        <input maxLength={300} value={r.memo} onChange={(e) => set({ memo: e.target.value })} />
      </label>
      <label className="inline">
        <input
          type="checkbox"
          checked={r.inherit}
          onChange={(e) => set({ inherit: e.target.checked })}
        />
        カテゴリの負担割合を使う
      </label>
      {!r.inherit && <RatioField v={r.ratio} set={(ratio) => set({ ratio })} names={names} />}
      <label className="inline">
        <input type="checkbox" checked={r.active} onChange={(e) => set({ active: e.target.checked })} />
        毎月自動で登録する
      </label>
      <button className="primary" disabled={busy || !r.amount}>
        保存する
      </button>
    </form>
  )
}
