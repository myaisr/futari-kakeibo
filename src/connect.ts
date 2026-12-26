import { get, set, del, update, createStore } from 'idb-keyval'
import {
  type Role,
  type DB,
  type Command,
  initial,
  apply,
  localDay,
  shift,
  dayOf,
  recurring,
} from './ledger'
const env = import.meta.env
// Fail closed on the public preview and on unapproved mirrors.
export const api =
  env.VITE_APP_URL === location.origin + location.pathname &&
  /^https:\/\/[a-z0-9.-]+$/.test(env.VITE_WORKER_URL || '') &&
  location.protocol === 'https:'
    ? env.VITE_WORKER_URL
    : ''
export type Session = { actor: Role; token: string; uid: string }
export type Job = Extract<Command, { kind: 'save' }> & { attempted?: boolean }
type Cache = Pick<DB, 'users' | 'cats' | 'plans'> & { actor: Role; queue: Job[] }
const db = createStore('futari-v1-' + location.pathname, 'vault')
const txt = new TextEncoder()
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))
type Sealed = {
  iv: Uint8Array<ArrayBuffer>
  salt: Uint8Array<ArrayBuffer>
  cipher: ArrayBuffer
  version: number
}
export class Vault {
  constructor(
    readonly uid: string,
    private key: CryptoKey,
    private salt: Uint8Array<ArrayBuffer>,
    private version: number,
  ) {}
  static async open(uid: string, pass: string) {
    const record: Sealed | undefined = await get(uid, db)
    const salt = record?.salt || random(16)
    const raw = await crypto.subtle.importKey('raw', txt.encode(pass), 'PBKDF2', false, ['deriveKey'])
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 },
      raw,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    )
    const vault = new Vault(uid, key, salt, record?.version || 0)
    let data: Cache | undefined
    if (record) {
      try {
        const plain = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: record.iv, additionalData: txt.encode(uid) },
          key,
          record.cipher,
        )
        data = JSON.parse(new TextDecoder().decode(plain))
      } catch {
        throw Error('端末のパスフレーズを確認してください')
      }
    }
    return { vault, data }
  }
  async write(s: DB, actor: Role, queue: Job[]) {
    const data: Cache = { users: s.users, cats: s.cats, plans: s.plans, actor, queue }
    const iv = random(12)
    const cipher = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: txt.encode(this.uid) },
      this.key,
      txt.encode(JSON.stringify(data)),
    )
    await update(
      this.uid,
      (prev?: Sealed) => {
        if ((prev?.version || 0) !== this.version)
          throw Error('別の画面で更新されました。再読み込みしてください')
        return { cipher, salt: this.salt, iv, version: this.version + 1 }
      },
      db,
    )
    this.version++
    await set('last', this.uid, db)
  }
  async erase() {
    await del(this.uid, db)
    await del('last', db)
  }
}
export const lastUser = () => get<string>('last', db)
export const exists = async (uid: string) => !!(await get(uid, db))
export class LoginRequired extends Error {}
async function post(path: string, obj: unknown, token?: string) {
  if (!api) throw Error('本番接続は無効です')
  const ctrl = new AbortController(),
    timer = setTimeout(() => ctrl.abort(), 45000)
  try {
    const r = await fetch(api + path, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'omit',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify(obj),
    })
    if (r.status === 401 || r.status === 403) {
      const data = await r.json()
      throw new LoginRequired(
        data.subject
          ? '未登録のアカウントです。本人確認用ID　' + data.subject
          : 'Googleで再ログインしてください',
      )
    }
    if (!r.ok) throw Error()
    return await r.json()
  } catch (e) {
    if (e instanceof LoginRequired) throw e
    throw Error('通信失敗。接続を確認して再試行してください')
  } finally {
    clearTimeout(timer)
  }
}
export const remote = async (token: string, cmd: Command | null): Promise<{ db: DB; error?: string }> =>
  post('/ledger', cmd, token)
export async function login() {
  const { client, nonce } = await post('/config', {})
  const state = crypto.randomUUID()
  sessionStorage.setItem('signin', JSON.stringify({ nonce, state }))
  const params = new URLSearchParams({
    client_id: client,
    nonce,
    state,
    response_type: 'id_token',
    scope: 'openid',
    prompt: 'select_account',
    redirect_uri: location.origin + location.pathname,
  })
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + params)
}
export async function callback(): Promise<Session | undefined> {
  if (!api || !location.hash) return
  const response = new URLSearchParams(location.hash.slice(1))
  history.replaceState(null, '', location.pathname)
  const pending = JSON.parse(sessionStorage.getItem('signin') || 'null')
  sessionStorage.removeItem('signin')
  if (!pending || pending.state !== response.get('state') || !response.get('id_token'))
    throw Error('ログインをやり直してください')
  return post('/login', { token: response.get('id_token'), nonce: pending.nonce })
}
export function sample() {
  const s = initial(),
    today = localDay(),
    m = today.slice(0, 7)
  s.users[0].name = '悠太'
  s.users[1].name = '美咲'
  function add(cat: number, amount: number, payer: Role, memo: string, ago = 0, month = m) {
    const id = 'example-' + s.ops.length
    const date = dayOf(month, Math.max(1, +today.slice(-2) - ago))
    apply(
      s,
      {
        id,
        kind: 'save',
        rev: s.ops.length,
        allowDouble: true,
        draft: { date, payer, cat: 'c' + cat, ratio: s.plans[cat].ratio, memo, amount },
      },
      'w',
    )
  }
  for (let i = 12; i >= 1; i--)
    add(
      0,
      [274000, 228000, 301000, 201000, 235000, 262000][(i - 1) % 6],
      'w',
      'サンプル',
      0,
      shift(m, -i),
    )
  add(6, 32000, 'w', '宿泊費', 15)
  add(4, 150000, 'h', '家賃', 14)
  add(5, 10400, 'w', '電気・水道', 12)
  add(0, 28190, 'w', '食材', 10)
  add(1, 4420, 'w', '消耗品', 8)
  add(2, 5180, 'w', '夕食', 6)
  add(0, 970, 'w', '青果店', 2)
  add(2, 1820, 'h', 'ランチ', 2)
  add(1, 1180, 'h', '洗剤', 2)
  add(3, 12800, 'w', 'デスクライト', 1)
  add(0, 3240, 'w', 'スーパー')
  // Split a grocery payment to keep the sample's paid totals consistent.
  const first = s.entries.find((e) => e.memo === '食材')!
  first.amount -= 1400
  first.husband! -= 840
  first.wife! -= 560
  add(0, 1400, 'h', '朝食', 10)
  return s
}
export function simulate(db: DB, cmd: Command | null, actor: Role) {
  const s: DB = JSON.parse(JSON.stringify(db))
  recurring(s, Date.now())
  if (cmd) apply(s, cmd, actor)
  recurring(s, Date.now())
  return s
}
