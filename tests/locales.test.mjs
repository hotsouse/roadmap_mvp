import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const locales = ['en', 'kk', 'ru']
const messages = Object.fromEntries(locales.map(locale => [
  locale,
  JSON.parse(readFileSync(new URL(`../src/locales/${locale}.json`, import.meta.url), 'utf8')),
]))
const placeholders = message => (message.match(/\{\w+\}/g) ?? []).sort()

for (const locale of locales) {
  test(`${locale} has a complete catalog with the same interpolation variables`, () => {
    const catalog = messages[locale]
    const keys = Object.keys(messages.en).sort()
    assert.deepEqual(Object.keys(catalog).sort(), keys)
    for (const key of keys) {
      assert.equal(typeof catalog[key], 'string', key)
      assert.ok(catalog[key].trim(), key)
      assert.deepEqual(placeholders(catalog[key]), placeholders(messages.en[key]), key)
    }
  })
}

test('count messages include every plural form used by the supported locales', () => {
  for (const locale of locales) {
    const categories = new Intl.PluralRules(locale).resolvedOptions().pluralCategories
    for (const key of ['demo_results', 'recorded_matches', 'tasks_remaining']) {
      for (const category of categories) {
        assert.ok(messages[locale][`${key}_${category}`], `${locale} ${key}_${category}`)
      }
    }
  }
})
