import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'

const source = readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8')

function setup() {
  const tables = new Map()
  const sheet = rows => ({
    getLastRow: () => rows.length,
    getRange: (start, col, height = 1, width = 1) => ({
      getValue: () => rows[start - 1]?.[col - 1],
      getValues: () => rows.slice(start - 1, start + height - 1).map(row => row.slice(col - 1, col - 1 + width)),
      setValues: data => { data.forEach((row, i) => { rows[start + i - 1] = row }) },
      createTextFinder: (value) => ({
        matchEntireCell: () => ({
          findNext: () => {
            const index = rows.findIndex((row, i) => i >= start - 1 && i < start - 1 + height && row[col - 1] === value)
            return index < 0 ? null : { getRow: () => index + 1 }
          },
        }),
      }),
    }),
  })
  const book = { getSheetByName: (name) => {
    if (!tables.has(name)) tables.set(name, [[]])
    return sheet(tables.get(name))
  }}
  let locked = false
  const rates = new Map()
  const secret = 'synthetic-test-secret-at-least-32-characters'
  const context = vm.createContext({
    Utilities: { getUuid: randomUUID, base64EncodeWebSafe: value => value.toString('base64url'),
      computeHmacSha256Signature: (text, key) => createHmac('sha256', key).update(text).digest() },
    SpreadsheetApp: { openById: () => book, flush: () => {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => key === 'PROXY_SECRET' ? secret : 'private' }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ setMimeType: () => JSON.parse(text) }) },
    CacheService: { getScriptCache: () => ({ get: key => rates.get(key), put: (key, value) => rates.set(key, value) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => { locked = true; return true },
      hasLock: () => locked, releaseLock: () => { locked = false } }) },
  })
  vm.runInContext(source, context)
  const endpoint = (payload, supplied = secret) => context.doPost({postData:{contents:JSON.stringify({ secret:supplied,bucket:'a'.repeat(64),payload })}})
  return { endpoint, tables }
}

const firstImpression = { discovery:'not_tested', usability:0, feature:'not_tested',
  intention:'no', improvement:'=untrusted text', rewardEmail:'', consent:true }

test('guest feedback records first impression, accepts no rating and creates one reward on retry', () => {
  const { endpoint, tables } = setup()
  const payload = { type:'feedback', id:randomUUID(), session:randomUUID(), answers:firstImpression, trigger:'manual', locale:'kk' }
  assert.equal(endpoint(payload, 'wrong-secret').ok, false)
  assert.equal(endpoint({ ...payload, answers:{ ...firstImpression, consent:false } }).ok, false)
  assert.equal(endpoint(payload).ok, true)
  assert.equal(endpoint(payload).ok, true)
  const [, row] = tables.get('Feedback')
  assert.equal(row[1], '')
  assert.equal(row[3], '')
  assert.equal(row[6], "'=untrusted text")
  assert.equal(row[13], 'first_impression')
  assert.equal(tables.get('Rewards').length, 2)
  assert.equal(tables.get('Rewards')[1][3], 'eligible_no_contact')
})

test('registration retry does not duplicate rows; only a device capability can write participant data', () => {
  const { endpoint, tables } = setup()
  const registration = { type:'register', id:randomUUID(), session:randomUUID(), name:'Example Student',
    email:'student@example.invalid', locale:'ru', consent:true, source:'direct' }
  const participant = endpoint(registration).data
  assert.ok(participant.token)
  assert.deepEqual(endpoint(registration).data, participant)
  assert.equal(endpoint({ ...registration, email:'another@example.invalid' }).ok, false)
  assert.equal(tables.get('Users').length, 2)
  const search = { type:'search', participant, id:randomUUID(), query:'Germany', results:1,
    filters:{country:'Germany',degree:'All degrees',funding:'All funding'} }
  assert.equal(endpoint({ ...search, participant:{ id:participant.id, token:'' } }).ok, false)
  assert.equal(endpoint(search).ok, true)
  assert.equal(endpoint(search).ok, true)
  assert.equal(tables.get('Searches').length, 2)
})

test('behavior classifies distinct modules server-side and controls rate limits', () => {
  const { endpoint, tables } = setup()
  const session = randomUUID()
  const participant = endpoint({ type:'register', id:randomUUID(), session, name:'Example Student',
    email:'student@example.invalid', locale:'en', consent:true, source:'direct' }).data
  const answer = (session, counts) => endpoint({ type:'feedback', id:randomUUID(), participant, session,
    answers:{ ...firstImpression, usability:2 }, trigger:'manual', locale:'en', counts, seconds:45 })
  assert.equal(answer(session, {scholarship_search:1, opportunity_requirements:5}).ok, true)
  assert.equal(tables.get('Feedback')[1][13], 'partial_testing')
  assert.equal(answer(randomUUID(), {scholarship_search:1, document_checklist:3, saved_opportunity:1}).ok, true)
  assert.equal(tables.get('Feedback')[2][13], 'extended_testing')
  assert.equal(tables.get('Rewards').length, 2)
  for (let i=0;i<45;i++) endpoint({ type:'activity', id:randomUUID(), participant, session,
    event:'manual', counts:{}, seconds:0 })
  assert.equal(endpoint({ type:'activity', participant, session }).error, 'rate')
})
