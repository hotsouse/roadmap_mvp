import assert from 'node:assert/strict'
import { test } from 'node:test'
import handler from '../netlify/functions/research.mjs'

test('Netlify research proxy serves no reads and refuses other origins', async () => {
  const url = 'https://example.invalid/.netlify/functions/research'
  const context = { ip: '192.0.2.1' }
  assert.equal((await handler(new Request(url), context)).status, 405)
  assert.equal((await handler(new Request(url, { method: 'POST',
    headers: { Origin: 'https://outside.invalid', 'Content-Type': 'application/json' },
    body: '{"type":"feedback"}' }), context)).status, 403)
  assert.equal((await handler(new Request(url, { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: '{"type":"read"}' }), context)).status, 400)
})

const endpoint = 'https://script.google.com/macros/s/synthetic_deployment/exec'
const secret = 'synthetic-test-secret-at-least-32-characters'
const url = 'https://example.invalid/.netlify/functions/research'
const post = body => new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

test('missing configuration returns an actionable error without calling upstream', async t => {
  t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected upstream request') })
  const old = process.env.ROADMAP_APPS_SCRIPT_URL
  delete process.env.ROADMAP_APPS_SCRIPT_URL
  try {
    const result = await handler(post({ type: 'feedback' }), { ip: '192.0.2.1' })
    assert.equal(result.status, 503)
    assert.equal((await result.json()).error, 'not_configured')
  } finally {
    if (old === undefined) delete process.env.ROADMAP_APPS_SCRIPT_URL
    else process.env.ROADMAP_APPS_SCRIPT_URL = old
  }
})

test('proxy forwards feedback and registration, handles upstream failures, and trims configuration', async t => {
  const oldUrl = process.env.ROADMAP_APPS_SCRIPT_URL
  const oldSecret = process.env.ROADMAP_PROXY_SECRET
  process.env.ROADMAP_APPS_SCRIPT_URL = ' ' + endpoint + '\n'
  process.env.ROADMAP_PROXY_SECRET = ' ' + secret + '\n'
  let upstreamResult = { ok: true }
  let upstreamStatus = 200
  const requests = []
  t.mock.method(globalThis, 'fetch', async (target, options) => {
    assert.equal(target, endpoint)
    requests.push(JSON.parse(options.body))
    return typeof upstreamResult === 'string'
      ? new Response(upstreamResult, { status: upstreamStatus })
      : Response.json(upstreamResult, { status: upstreamStatus })
  })
  try {
    const payload = { type: 'feedback', id: 'synthetic-response', answers: { consent: true } }
    const sent = await handler(post(payload), { ip: '192.0.2.1' })
    assert.equal(sent.status, 200)
    assert.deepEqual(requests[0].payload, payload)
    assert.equal(requests[0].secret, secret)
    assert.match(requests[0].bucket, /^[0-9a-f]{64}$/)
    assert.equal((await sent.json()).ok, true)
    upstreamResult = { ok: true, data: { id: 'synthetic-user', token: 'synthetic-token' } }
    const registered = await handler(post({ type: 'register' }), {})
    assert.deepEqual((await registered.json()).data, upstreamResult.data)
    for (const [error, status] of [['rate', 429], ['invalid', 400], ['unavailable', 503]]) {
      upstreamResult = { ok: false, error }
      const failed = await handler(post(payload), {})
      assert.equal(failed.status, status)
      assert.equal((await failed.json()).error, error)
    }
    upstreamResult = '<html>Sign in</html>'
    assert.equal((await handler(post(payload), {})).status, 503)
    upstreamResult = { ok: true }
    upstreamStatus = 503
    assert.equal((await handler(post(payload), {})).status, 503)
    const malformed = new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' })
    assert.equal((await handler(malformed, {})).status, 400)
  } finally {
    if (oldUrl === undefined) delete process.env.ROADMAP_APPS_SCRIPT_URL
    else process.env.ROADMAP_APPS_SCRIPT_URL = oldUrl
    if (oldSecret === undefined) delete process.env.ROADMAP_PROXY_SECRET
    else process.env.ROADMAP_PROXY_SECRET = oldSecret
  }
})
