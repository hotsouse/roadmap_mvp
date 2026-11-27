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
