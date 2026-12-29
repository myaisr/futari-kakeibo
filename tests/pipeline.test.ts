import test from 'node:test'
import assert from 'node:assert/strict'
import { removeCategory, removedCategories } from '../src/ledger'
import { SignJWT } from 'jose'
import { createHmac } from 'node:crypto'
// @ts-expect-error Runtime module for Cloudflare.
import worker from '../server/worker.js'
// @ts-expect-error Runtime module for Apps Script.
import { setup, doPost } from '../server/gas.js'

test('Worker → Apps Script → Sheets adapter round trip with simulated platform APIs', async () => {
  const g = globalThis as any,
    props: Record<string, string> = {},
    tabs: any[] = [],
    nonces = new Map()
  let locked = false
  function sheet(name: string) {
    const id = tabs.length
    const rows: any[] = []
    const api: any = {
      name,
      rows,
      getSheetId: () => id,
      setName: (t: string) => {
        api.name = t
        return api
      },
      getRange: () => api,
      setValues: (v: any) => {
        rows[0] = v[0]
        return api
      },
      setBackground: () => api,
      setFontColor: () => api,
      setFontWeight: () => api,
      setFrozenRows: () => {},
    }
    tabs.push(api)
    return api
  }
  sheet('Sheet1')
  const ss = {
    setSpreadsheetTimeZone: () => {},
    getId: () => 'book',
    getSheetByName: (n: string) => tabs.find((t) => t.name === n),
    getSheets: () => tabs,
    insertSheet: sheet,
  }
  g.PropertiesService = {
    getScriptProperties: () => ({
      getProperty: (k: string) => props[k],
      setProperty: (k: string, v: string) => (props[k] = v),
    }),
  }
  g.Utilities = {
    getUuid: () => crypto.randomUUID(),
    Charset: { UTF_8: 'UTF-8' },
    computeHmacSha256Signature: (s: string, k: string) =>
      createHmac('sha256', k).update(s).digest('base64url'),
    base64EncodeWebSafe: (v: string) => v,
  }
  g.SpreadsheetApp = { create: () => ss, openById: () => ss, flush: () => {} }
  g.LockService = {
    getScriptLock: () => ({
      waitLock: () => {
        assert.equal(locked, false)
        locked = true
      },
      releaseLock: () => {
        locked = false
      },
    }),
  }
  g.ScriptApp = { getProjectTriggers: () => [{ getHandlerFunction: () => 'runDaily' }] }
  g.ContentService = {
    MimeType: { JSON: 1 },
    createTextOutput: (v: string) => ({ setMimeType: () => v }),
  }
  g.CacheService = {
    getScriptCache: () => ({
      get: (k: string) => nonces.get(k),
      put: (k: string, v: string) => nonces.set(k, v),
    }),
  }
  g.Sheets = {
    Spreadsheets: {
      Values: { batchGet: () => ({ valueRanges: tabs.map((t) => ({ values: t.rows })) }) },
      batchUpdate: ({ requests }: any) => {
        assert(locked)
        for (const req of requests) {
          const { sheetId, rows, start } = req.appendCells || req.updateCells
          const target = tabs[sheetId ?? start.sheetId].rows
          for (const row of rows) {
            const values = row.values.map((x: any) => Object.values(x.userEnteredValue || {})[0] ?? '')
            if (start) target[start.rowIndex] = values
            else target.push(values)
          }
        }
      },
    },
  }
  setup()
  setup()
  assert.equal(tabs.length, 9)
  const env = {
    ORIGIN: 'https://app.example',
    GAS_URL: 'https://script.google.com/macros/s/mock/exec',
    SIGNING_KEY: props.SIGNING_KEY,
    SESSION_KEY: crypto.randomUUID(),
    CLIENT_ID: 'test',
    SUB_H: 'one',
    SUB_W: 'two',
  }
  const address = 'https://script.googleusercontent.com/content'
  let response = ''
  const old = g.fetch
  g.fetch = async (url: any, opts: any) => {
    if (String(url) === env.GAS_URL) {
      response = doPost({ postData: { contents: opts.body } })
      return Response.redirect(address, 302)
    }
    assert.equal(String(url), address)
    return new Response(response)
  }
  async function send(actor: string, cmd: unknown) {
    const token = await new SignJWT({ actor })
      .setSubject(actor === 'h' ? 'one' : 'two')
      .setAudience(env.ORIGIN)
      .setExpirationTime('5m')
      .setProtectedHeader({ alg: 'HS256' })
      .sign(new TextEncoder().encode(env.SESSION_KEY))
    const request = new Request('https://api.example/ledger', {
      method: 'POST',
      headers: {
        Origin: env.ORIGIN,
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + token,
      },
      body: JSON.stringify(cmd),
    })
    const r = await worker.fetch(request, env)
    assert.equal(r.status, 200)
    return r.json()
  }
  try {
    const cmd = {
      id: 'message-1',
      kind: 'save',
      draft: { cat: 'c3', date: '2026-01-02', payer: 'w', amount: 101, ratio: null, memo: '=10+2' },
    }
    await send('h', cmd)
    await send('h', cmd)
    const { db } = await send('w', null)
    assert.equal(db.entries.length, 1)
    assert.equal(db.entries[0].ratio, null)
    assert.equal(db.entries[0].memo, '=10+2')
    assert.equal(db.ops[0].actor, 'h')
    await send('w', {
      ...cmd,
      id: 'message-2',
      edit: cmd.id,
      version: 1,
      draft: { ...cmd.draft, ratio: 0 },
    })
    const updated = (await send('h', null)).db
    assert.equal(updated.entries[0].husband, 0)
    assert.equal(updated.entries[0].wife, 101)
    assert.equal(updated.ops.length, 2)
    const removal = removeCategory(updated, 'c3', updated.ops.length, crypto.randomUUID())
    await send('h', removal)
    await send('h', removal)
    const other = (await send('w', null)).db
    assert.equal(other.ops.length, 3)
    assert.equal(other.cats[3].active, false)
    assert.ok(removedCategories(other).has('c3'))
    assert.deepEqual(other.entries, updated.entries)
  } finally {
    g.fetch = old
  }
})
