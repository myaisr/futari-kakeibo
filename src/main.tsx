import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  api,
  callback,
  login,
  lastUser,
  exists,
  simulate,
  remote,
  Vault,
  LoginRequired,
  sample,
  type Session,
  type Job,
} from './connect'
import {
  type Command,
  type DB,
  type Role,
  type Mutation,
  initial,
  duplicate,
  conflict,
  RuleError,
  removeCategory,
  removedCategories,
} from './ledger'
import { Ledger, categoryNotice } from './view'
import './app.css'
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  navigator.serviceWorker.register('./sw.js').catch(() => {})
type Start = { db: DB; actor: Role; session?: Session; vault?: Vault; jobs: Job[] }
const message = (e: unknown) => (e instanceof Error ? e.message : 'もう一度お試しください')
function Gate() {
  const [app, start] = useState<Start | undefined>(() =>
    !api ? { db: sample(), actor: 'w', jobs: [] } : undefined,
  )
  const [session, setSession] = useState<Session>(),
    [uid, setUid] = useState(''),
    [error, setError] = useState(''),
    [pass, setPass] = useState(''),
    [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(true),
    [newUser, setNew] = useState(false)
  useEffect(() => {
    if (!api) return
    callback()
      .then(async (s) => {
        setSession(s)
        const id = s?.uid || (await lastUser())
        if (id) {
          setUid(id)
          setNew(!(await exists(id)))
        }
      })
      .catch((e) => setError(message(e)))
      .finally(() => setBusy(false))
  }, [])
  async function unlock() {
    setBusy(true)
    setError('')
    try {
      if (newUser && (pass.length < 10 || pass !== repeat))
        throw Error('10文字以上の同じパスフレーズを入力してください')
      const { vault, data } = await Vault.open(uid, pass)
      if (!session && !data) throw Error('最初にオンラインでログインしてください')
      const actor = session?.actor || data!.actor
      if (data && data.actor !== actor) throw Error('利用者設定が変更されています')
      const state = session
        ? (await remote(session.token, null)).db
        : { ...initial(), users: data!.users, cats: data!.cats, plans: data!.plans }
      const jobs = data?.queue || []
      await vault.write(state, actor, jobs)
      setPass('')
      setRepeat('')
      start({ db: state, session, actor, jobs, vault })
    } catch (e) {
      setError(message(e))
      if (e instanceof LoginRequired) setSession(undefined)
    } finally {
      setBusy(false)
    }
  }
  if (app) return <Controller {...app} />
  return (
    <main className="gate">
      <img src="./icon.svg" width="80" alt="" />
      <h1>ふたりの家計簿</h1>
      <p>ふたりで記録して、月ごとに精算。</p>
      {error && <aside>{error}</aside>}
      {!session && (
        <button
          className="primary"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            login().catch((e) => {
              setError(message(e))
              setBusy(false)
            })
          }}
        >
          Google でログイン
        </button>
      )}
      {uid && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            unlock()
          }}
        >
          <p>
            {newUser
              ? 'オフライン用のパスフレーズを設定します。忘れた場合、未送信分は復元できません。'
              : 'この端末の保存データを開きます。'}
          </p>
          <input
            type="password"
            required
            autoComplete={newUser ? 'new-password' : 'current-password'}
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            placeholder="端末用パスフレーズ"
          />
          {newUser && (
            <input
              type="password"
              required
              autoComplete="new-password"
              value={repeat}
              onChange={(e) => setRepeat(e.target.value)}
              placeholder="もう一度入力"
            />
          )}
          <button className={session ? 'primary' : 'secondary'} disabled={busy}>
            {session ? '家計簿を開く' : 'オフライン入力を開く'}
          </button>
        </form>
      )}
      {session && (
        <button onClick={() => login().catch((e) => setError(message(e)))}>
          別のアカウントでログイン
        </button>
      )}
    </main>
  )
}
export type UserAction = Mutation | { kind: 'removeCategory'; cat: string }
export type Controls = {
  db: DB
  actor: Role
  online: boolean
  preview: boolean
  status: string
  jobs: Job[]
  busy: boolean
  commit: (m: UserAction, rev?: number) => Promise<boolean>
  sync: () => Promise<void>
  discard: (j: Job, draft?: Job['draft']) => Promise<boolean>
  exit: () => void
}
function Controller(initial: Start) {
  const [db, setDB] = useState(initial.db),
    [jobs, setJobs] = useState(initial.jobs),
    [status, say] = useState(''),
    [busy, setBusy] = useState(false)
  const [online, setOnline] = useState(!api || (!!initial.session && navigator.onLine))
  const lock = useRef(false),
    session = useRef(initial.session),
    vault = initial.vault,
    actor = initial.actor
  const state = useRef(db),
    queue = useRef(jobs)
  const flash = useRef(0)
  function notify(t: string) {
    clearTimeout(flash.current)
    say(t)
    flash.current = window.setTimeout(() => say(''), 3500)
  }
  async function persist(next: DB, list: Job[]) {
    await vault?.write(next, actor, list)
    state.current = next
    queue.current = list
    setDB(next)
    setJobs(list)
  }
  async function run(fn: () => Promise<boolean>) {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    try {
      return await fn()
    } catch (e) {
      if (e instanceof LoginRequired) {
        session.current = undefined
        setOnline(false)
      }
      if (e instanceof RuleError || e instanceof LoginRequired || document.querySelector('dialog[open]'))
        alert(message(e))
      else
        notify(
          queue.current.length ? '未送信 ' + queue.current.length + '件 ・ ' + message(e) : message(e),
        )
      return false
    } finally {
      setBusy(false)
      lock.current = false
    }
  }
  async function send(cmd: Command | null) {
    if (!api) {
      await persist(simulate(state.current, cmd, actor), [])
      return
    }
    if (!session.current) throw new LoginRequired('Googleで再ログインしてください')
    const result = await remote(session.current.token, cmd)
    await persist(
      result.db,
      queue.current.filter((j) => !result.db.ops.some((o) => o.id === j.id)),
    )
    setOnline(true)
    if (result.error) throw new RuleError(result.error)
  }
  async function flush() {
    let issue = ''
    for (const j of [...queue.current]) {
      if (!queue.current.some((x) => x.id === j.id)) continue
      const job = { ...j, attempted: true }
      await persist(
        state.current,
        queue.current.map((x) => (x.id === j.id ? job : x)),
      )
      try {
        await send(job)
      } catch (e) {
        if (!(e instanceof RuleError)) throw e
        // A definite rejection is editable. Network-ambiguous submissions retain their ID.
        await persist(
          state.current,
          queue.current.map((x) => (x.id === j.id ? { ...x, attempted: false } : x)),
        )
        if (e.message === duplicate && confirm(duplicate + '。別の支出として保存しますか？')) {
          const confirmed = { ...job, allowDouble: true }
          await persist(
            state.current,
            queue.current.map((x) => (x.id === j.id ? confirmed : x)),
          )
          await send(confirmed)
        } else issue = e.message
      }
    }
    if (issue) notify(issue + '。未送信一覧を確認してください')
  }
  async function sync() {
    if (api && !session.current) {
      await login().catch((e) => notify(message(e)))
      return
    }
    await run(async () => {
      await send(null)
      await flush()
      if (!queue.current.length) notify('同期しました')
      return true
    })
  }
  const syncRef = useRef(sync)
  syncRef.current = sync
  useEffect(() => {
    const refresh = () => {
      if (session.current && navigator.onLine && document.visibilityState === 'visible')
        syncRef.current()
    }
    const offline = () => {
      if (api) setOnline(false)
    }
    if (initial.jobs.length && session.current) refresh()
    window.addEventListener('online', refresh)
    window.addEventListener('offline', offline)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', offline)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  useEffect(() => {
    if (!initial.session) return
    const timer = window.setTimeout(
      () => {
        session.current = undefined
        setOnline(false)
        notify('安全のため再ログインしてください')
      },
      45 * 60 * 1000,
    )
    return () => window.clearTimeout(timer)
  }, [])
  const commit: Controls['commit'] = (m, rev = db.ops.length) =>
    run(async () => {
      const cmd =
        m.kind === 'removeCategory'
          ? removeCategory(state.current, m.cat, rev, crypto.randomUUID())
          : { ...m, id: crypto.randomUUID(), rev }
      if (m.kind === 'removeCategory' && queue.current.some((j) => j.draft.cat === m.cat))
        throw new RuleError('このカテゴリの未送信の支出を先に同期してください')
      if (cmd.kind === 'save' && !cmd.edit && api) {
        await persist(state.current, [...queue.current, cmd])
        if (online) {
          try {
            await flush()
          } catch (e) {
            if (e instanceof LoginRequired) {
              session.current = undefined
              setOnline(false)
            }
            notify(message(e) + ' ・ 端末に保存済み')
            return true
          }
        }
        if (!online) notify('端末に保存 ・ 未送信 ' + queue.current.length + '件')
        else if (!queue.current.length) notify('保存しました')
        return true
      }
      if (!online) throw new RuleError('この操作にはオンラインでの再ログインが必要です')
      if (cmd.kind === 'close' && queue.current.length)
        throw new RuleError('先に未送信分を同期してください')
      try {
        if (cmd.kind === 'move') {
          // The deployed service swaps adjacent rows. Cross deleted rows
          // first, so only the final swap changes the visible order.
          const removed = removedCategories(state.current)
          const cats = state.current.cats
          let i = cats.findIndex((x) => x.id === cmd.cat) + cmd.offset
          let next = cmd
          while (cats[i] && removed.has(cats[i].id)) {
            await send(next)
            next = { ...cmd, id: crypto.randomUUID(), rev: next.rev + 1 }
            i += cmd.offset
          }
          await send(next)
        } else await send(cmd)
      } catch (e) {
        if (e instanceof RuleError && e.message === duplicate && cmd.kind === 'save') {
          if (!confirm(duplicate + '。別の支出として保存しますか？')) return false
          await send({ ...cmd, allowDouble: true })
        } else {
          if (e instanceof RuleError && e.message === conflict && cmd.kind === 'save') {
            const latest = state.current.entries.find((x) => x.id === cmd.edit)
            if (
              latest &&
              !latest.deleted &&
              confirm(
                '最新の明細　' +
                  latest.date +
                  ' ' +
                  latest.title +
                  ' ¥' +
                  latest.amount +
                  ' ' +
                  latest.memo +
                  ' 夫 ' +
                  (latest.ratio ?? '未定') +
                  ' 支払者 ' +
                  (latest.payer === 'h' ? '夫' : '妻') +
                  '\n入力中　' +
                  cmd.draft.date +
                  ' ¥' +
                  cmd.draft.amount +
                  ' ' +
                  cmd.draft.memo +
                  '\n入力内容で上書きしますか？',
              )
            )
              await send({ ...cmd, version: latest.version })
            else return false
          } else throw e
        }
      }
      if (m.kind === 'category' && m.category.id)
        notify(categoryNotice(db, state.current, m.category.id))
      else notify(m.kind === 'delete' || m.kind === 'removeCategory' ? '削除しました' : '保存しました')
      return true
    })
  const discard: Controls['discard'] = (j, draft) =>
    run(async () => {
      if (!queue.current.some((x) => x.id === j.id))
        throw new RuleError('この明細は同期済みです。履歴から編集してください')
      if (queue.current.find((x) => x.id === j.id)?.attempted)
        throw new RuleError('保存結果が不明です。先に再同期してください')
      await persist(
        state.current,
        draft
          ? queue.current.map((x) => (x.id === j.id ? { ...x, draft } : x))
          : queue.current.filter((x) => x.id !== j.id),
      )
      notify('端末の記録を更新しました')
      return true
    })
  function exit() {
    run(async () => {
      if (queue.current.length && !confirm('未送信分も端末から破棄します。続けますか？')) return false
      await vault?.erase()
      location.reload()
      return true
    })
  }
  return (
    <Ledger {...{ db, jobs, busy, actor, online, commit, sync, discard, exit, preview: !api, status }} />
  )
}
createRoot(document.getElementById('root')!).render(<Gate />)
