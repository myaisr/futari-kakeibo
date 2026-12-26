import { initial, apply, recurring, RuleError } from '../src/ledger'
const fields = 'id date amount cat title payer ratio husband wife memo plan version fixed deleted'
const schema = {
  entries: ['支出明細', fields],
  cats: ['カテゴリマスタ', 'id name icon active'],
  plans: ['予算設定履歴', 'id cat from unit budget ratio cancelled'],
  users: ['ユーザー情報', 'id name'],
  rules: ['固定費設定', 'id start end day amount cat payer inherit ratio memo active'],
  periods: ['精算履歴', 'id month status paidH paidW dueH dueW net prior actor at'],
  lines: ['精算対象明細', 'period ' + fields],
  payments: ['送金記録', 'period month value actor at'],
  ops: ['操作履歴', 'id kind target actor at'],
}
const names = Object.keys(schema)
const columns = (n) => schema[n][1].split(' ')
const props = () => PropertiesService.getScriptProperties()
const book = () => props().getProperty('BOOK')
function withLock(f) {
  const lock = LockService.getScriptLock()
  lock.waitLock(20000)
  try {
    return f()
  } finally {
    lock.releaseLock()
  }
}
export function setup() {
  withLock(() => {
    if (!book()) {
      const ss = SpreadsheetApp.create('ふたりの家計簿')
      ss.setSpreadsheetTimeZone('Asia/Tokyo')
      props().setProperty('BOOK', ss.getId())
      props().setProperty('SIGNING_KEY', Utilities.getUuid() + Utilities.getUuid())
    }
    if (!props().getProperty('READY')) {
      const ss = SpreadsheetApp.openById(book())
      const ids = {}
      names.forEach((n, i) => {
        const title = schema[n][0]
        const sh =
          ss.getSheetByName(title) ||
          (i === 0 ? ss.getSheets()[0].setName(title) : ss.insertSheet(title))
        ids[n] = sh.getSheetId()
        const cols = columns(n)
        sh.getRange(1, 1, 1, cols.length)
          .setValues([cols])
          .setBackground('#087462')
          .setFontColor('#ffffff')
          .setFontWeight('bold')
        sh.setFrozenRows(1)
      })
      SpreadsheetApp.flush()
      props().setProperty('IDS', JSON.stringify(ids))
      persist({}, initial())
      props().setProperty('READY', '1')
    }
    if (!ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === 'runDaily'))
      ScriptApp.newTrigger('runDaily')
        .timeBased()
        .everyDays(1)
        .atHour(4)
        .inTimezone('Asia/Tokyo')
        .create()
  })
}
function load() {
  if (!props().getProperty('READY')) throw Error()
  const res = Sheets.Spreadsheets.Values.batchGet(book(), {
    ranges: names.map((n) => "'" + schema[n][0] + "'!A:Z"),
    valueRenderOption: 'UNFORMATTED_VALUE',
  })
  const db = {}
  names.forEach((n, index) => {
    const [header, ...rows] = res.valueRanges[index].values
    if (header.join(' ') !== schema[n][1]) throw Error('Schema')
    db[n] = rows.map((row) => {
      const obj = {}
      columns(n).forEach((key, i) => {
        const v = row[i]
        obj[key] =
          v === undefined || v === '' ? (['ratio', 'husband', 'wife'].includes(key) ? null : '') : v
      })
      return obj
    })
  })
  return db
}
function cells(row, cols) {
  return {
    values: cols.map((k) => {
      const v = row[k]
      // Always use stringValue for text, even when a memo starts with '='.
      return v == null
        ? {}
        : {
            userEnteredValue:
              typeof v === 'number'
                ? { numberValue: v }
                : typeof v === 'boolean'
                  ? { boolValue: v }
                  : { stringValue: String(v) },
          }
    }),
  }
}
export function changes(before, after, ids) {
  const requests = []
  for (const n of names) {
    const cols = columns(n),
      sheetId = ids[n],
      old = before[n] || []
    const rowData = (r) => cells(r, cols)
    for (let i = 0; i < old.length; i++) {
      const row = after[n][i]
      if (cols.some((k) => old[i][k] !== row[k]))
        requests.push({
          updateCells: {
            start: { sheetId, rowIndex: i + 1, columnIndex: 0 },
            rows: [rowData(row)],
            fields: 'userEnteredValue',
          },
        })
    }
    if (after[n].length > old.length)
      requests.push({
        appendCells: {
          sheetId,
          rows: after[n].slice(old.length).map(rowData),
          fields: 'userEnteredValue',
        },
      })
  }
  return requests
}
function persist(old, db) {
  const requests = changes(old, db, JSON.parse(props().getProperty('IDS')))
  if (requests.length) Sheets.Spreadsheets.batchUpdate({ requests }, book())
}
function process(cmd, actor) {
  const before = load()
  const db = JSON.parse(JSON.stringify(before))
  const now = Date.now()
  recurring(db, now)
  if (cmd) {
    try {
      apply(db, cmd, actor, now)
    } catch (err) {
      if (err instanceof RuleError) {
        // Reject the mutation; still commit any fixed charges due before it.
        const restored = JSON.parse(JSON.stringify(before))
        recurring(restored, now)
        persist(before, restored)
        return { error: err.message, db: restored }
      }
      throw err
    }
    recurring(db, now)
  }
  persist(before, db)
  return { db }
}
export function runDaily() {
  withLock(() => process(null, 'system'))
}
const respond = (value) =>
  ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON)
export function doPost(e) {
  try {
    const { message, mac } = JSON.parse(e.postData.contents)
    const secret = props().getProperty('SIGNING_KEY')
    if (
      !secret ||
      typeof message !== 'string' ||
      message.length > 9000 ||
      typeof mac !== 'string' ||
      mac.length !== 43
    )
      throw Error()
    const expected = Utilities.base64EncodeWebSafe(
      Utilities.computeHmacSha256Signature(message, secret, Utilities.Charset.UTF_8),
    ).replace(/=+$/, '')
    let different = 0
    for (let i = 0; i < 43; i++) different |= expected.charCodeAt(i) ^ mac.charCodeAt(i)
    if (different) throw Error()
    const { at, actor, cmd, nonce } = JSON.parse(message)
    if (
      !['h', 'w'].includes(actor) ||
      !Number.isSafeInteger(at) ||
      Math.abs(Date.now() - at) > 90000 ||
      !nonce
    )
      throw Error()
    return respond(
      withLock(() => {
        const cache = CacheService.getScriptCache()
        if (cache.get(nonce)) throw Error()
        cache.put(nonce, '1', 240)
        return process(cmd, actor)
      }),
    )
  } catch {
    return respond({ unavailable: true })
  }
}
