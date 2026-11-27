import assert from 'node:assert/strict'
import { test } from 'node:test'
import { synchronize, sheetRequests } from '../scripts/sync-research-sheets.mjs'

const workbook = ['Users', 'Activity', 'Feedback'].map((title, index) => ({
  properties: { sheetId: index, title, gridProperties: { rowCount: 20, columnCount: 20 } },
}))
const snapshot = { users: [['user', 'Student', 'student@example.invalid', 'date', 'ru', 'early-access-v1']], activity: [],
  feedback: [['user', 'session', 'date', 'no', 1, 'none', 'no', '=1+1', 'premium_trial_30_days', 'date', null, null, 'pending_launch', 'ru', 'early-access-v1']] }

test('the sheet snapshot overwrites rows without duplicating them and treats text as literal', () => {
  const requests = sheetRequests(snapshot, workbook)
  assert.deepEqual(requests, sheetRequests(snapshot, workbook))
  assert.equal(requests[2].updateCells.rows[1].values[7].userEnteredValue.stringValue, '=1+1')
  assert.equal(requests[2].updateCells.rows[1].values[4].userEnteredValue.numberValue, 1)
  assert.equal(requests[0].updateCells.range.endRowIndex, 20)
  assert.equal(requests[0].updateCells.rows.length, 2)
  assert.doesNotMatch(JSON.stringify(requests.slice(1)), /example\.invalid/)
})

test('an export can retry after Google fails without creating duplicate rows', async () => {
  const writes = []
  let calls = 0
  let locked = false
  const database = async name => {
    if (name === 'research_export_lease') { assert.equal(locked, false); locked = true; return 'test-lease' }
    if (name === 'research_export_release') { locked = false; return null }
    return snapshot
  }
  const google = { request: async request => {
    if (!request.method) return { data: { sheets: workbook } }
    writes.push(request.data)
    if (++calls === 1) throw Error('Temporary Google error')
    return {}
  } }
  await assert.rejects(synchronize({ database, google, workbookId: 'workbook' }), /Temporary Google error/)
  assert.equal(locked, false)
  assert.equal(await synchronize({ database, google, workbookId: 'workbook' }), true)
  assert.deepEqual(writes[0], writes[1])
})

test('the optional Funnel tab exports its authorized rows without modifying existing tab ranges', () => {
  const withFunnel = [...workbook, { properties: { sheetId: 9, title: 'Funnel', gridProperties: { rowCount: 20, columnCount: 20 } } }]
  const rows = [['visit', 'user', 'date', null, null, 'date', 'date', 'date', null, 'false', 'false']]
  const requests = sheetRequests({ ...snapshot, funnel: rows }, withFunnel)
  assert.deepEqual(requests.slice(0, 3), sheetRequests(snapshot, workbook))
  assert.equal(requests[3].updateCells.range.sheetId, 9)
  assert.doesNotMatch(JSON.stringify(requests[3]), /example\.invalid/)
})
