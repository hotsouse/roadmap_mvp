import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

const source = readFileSync(new URL('../src/research/rules.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2020 } }).outputText
const { surveyTrigger, distinctModules, activeInterval } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))

test('registration, profile, scrolling or time alone cannot trigger the survey', () => {
  assert.equal(surveyTrigger({}, 0, false), null)
  assert.equal(surveyTrigger({}, 600, true), null)
})

test('the bottom of a substantive page can trigger independently after one real interaction', () => {
  assert.equal(surveyTrigger({ document_checklist: 1 }, 0, true), 'page_bottom')
})

test('three functional modules can trigger independently without a roadmap', () => {
  assert.equal(surveyTrigger({ scholarship_search: 1, personalized_matching: 1, document_checklist: 1 }, 0, false), 'distinct_modules')
  const scholarshipOnly = { scholarship_search: 40, opportunity_requirements: 10 }
  assert.equal(distinctModules(scholarshipOnly), 1)
  assert.equal(surveyTrigger(scholarshipOnly, 0, false), null)
})

test('active time can trigger independently at three minutes', () => {
  assert.equal(surveyTrigger({ scholarship_search: 1 }, 179, false), null)
  assert.equal(surveyTrigger({ scholarship_search: 1 }, 180, false), 'active_time')
})

test('idle, hidden and suspended intervals do not contribute active time', () => {
  assert.equal(activeInterval(2000, 1000, 1000, true), 1000)
  assert.equal(activeInterval(31000, 30000, 500, true), 500)
  assert.equal(activeInterval(41000, 40000, 500, true), 0)
  assert.equal(activeInterval(2000, 1000, 1000, false), 0)
  assert.equal(activeInterval(10000, 1000, 9000, true), 0)
})
