import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

const source = readFileSync(new URL('../src/account/intent.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2020 } }).outputText
const { rememberIntent, takeIntent } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))

test('action recovery preserves drafts and can only be consumed once by the matching account', async () => {
  const values = new Map()
  globalThis.localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  }
  const intent = { action: { type: 'search' }, page: 'explore', search: 'Germany', country: 'Germany' }
  const discard = await rememberIntent('Student@example.invalid', intent)
  assert.equal(await takeIntent('other@example.invalid'), null)
  assert.ok([...values.keys()].every(key => !key.includes('Student@example.invalid')))
  assert.deepEqual(await takeIntent('student@example.invalid'), intent)
  assert.equal(await takeIntent('student@example.invalid'), null)
  discard()
  assert.equal(values.size, 0)
})
