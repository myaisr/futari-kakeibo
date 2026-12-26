import assert from 'node:assert/strict'
import test from 'node:test'
import { SignJWT } from 'jose'
// @ts-expect-error Plain JS targets different runtimes.
import worker, { role, signMessage } from '../server/worker.js'
// @ts-expect-error Apps Script runtime entry points.
import { changes, doPost } from '../server/gas.js'
import { apply, initial } from '../src/ledger'
test('reject unregistered and misconfigured users', () => {
  const env = { SUB_H: 'h1', SUB_W: 'w1' }
  assert.equal(role(env, 'h1'), 'h')
  assert.equal(role(env, 'w1'), 'w')
  assert.equal(role(env, 'other'), null)
  assert.equal(role({ ...env, SUB_W: 'h1' }, 'h1'), null)
})
test('origin and authentication enforced, also after revocation', async () => {
  const origin = 'https://app.example',
    session = crypto.randomUUID()
  const env = { ORIGIN: origin, CLIENT_ID: 'client', SESSION_KEY: session, SUB_H: 'one', SUB_W: 'two' }
  const query = (o: string, t: string) =>
    worker.fetch(
      new Request('https://api.example/ledger', {
        method: 'POST',
        body: 'null',
        headers: { Origin: o, 'Content-Type': 'application/json', Authorization: 'Bearer ' + t },
      }),
      env,
    )
  assert.equal((await query('https://other.example', '')).status, 403)
  assert.equal((await query(origin, 'missing')).status, 401)
  const jwt = await new SignJWT({ actor: 'h' })
    .setSubject('one')
    .setAudience(origin)
    .setExpirationTime('5m')
    .setProtectedHeader({ alg: 'HS256' })
    .sign(new TextEncoder().encode(session))
  assert.equal((await query(origin, jwt)).status, 503)
  env.SUB_H = 'replacement'
  assert.equal((await query(origin, jwt)).status, 403)
})
test('Apps Script rejects direct, altered and expired envelopes', async () => {
  const secret = crypto.randomUUID()
  const g = globalThis as any
  const macs = new Map()
  g.PropertiesService = { getScriptProperties: () => ({ getProperty: () => secret }) }
  g.ContentService = {
    MimeType: { JSON: 1 },
    createTextOutput: (value: string) => ({ setMimeType: () => JSON.parse(value) }),
  }
  g.Utilities = {
    base64EncodeWebSafe: (v: string) => v,
    computeHmacSha256Signature: (v: string) => macs.get(v),
    Charset: { UTF_8: 'utf8' },
  }
  let hits = 0
  g.LockService = {
    getScriptLock: () => {
      hits++
      throw Error()
    },
  }
  const send = (message: string, mac: string) =>
    doPost({ postData: { contents: JSON.stringify({ message, mac }) } })
  for (const at of [0, Date.now()]) {
    const payload = JSON.stringify({ at, actor: 'w', nonce: crypto.randomUUID(), cmd: null })
    const mac = await signMessage(secret, payload)
    macs.set(payload, mac)
    send(payload, '')
    send(payload, '_'.repeat(43))
    assert.equal(hits, 0)
    send(payload, mac)
  }
  assert.equal(hits, 1)
})
test('one atomic write combines operation and row, memo remains literal', () => {
  const a = initial(),
    b = initial()
  apply(
    b,
    {
      kind: 'save',
      rev: 0,
      id: 'new-record',
      draft: { cat: 'c0', payer: 'h', date: '2026-02-12', ratio: null, memo: '=1+1', amount: 300 },
    },
    'h',
  )
  const result = changes(a, b, { entries: 1, ops: 2 })
  assert.equal(result.length, 2)
  assert.equal(result[0].appendCells.rows[0].values[9].userEnteredValue.stringValue, '=1+1')
  assert.equal(result[1].appendCells.sheetId, 2)
})
