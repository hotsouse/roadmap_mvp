import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import en from '../locales/en.json'
import kk from '../locales/kk.json'
import ru from '../locales/ru.json'

export const languages = [
  { locale: 'en', code: 'EN', name: 'English' },
  { locale: 'kk', code: 'KZ', name: 'Қазақша' },
  { locale: 'ru', code: 'RU', name: 'Русский' },
] as const

export type Locale = typeof languages[number]['locale']
export type MessageKey = keyof typeof en
type Variables = Record<string, string | number>
export type Translate = (key: MessageKey, variables?: Variables) => string
type CountKey = 'demo_results' | 'recorded_matches' | 'tasks_remaining'

const catalogues: Record<Locale, Record<MessageKey, string>> = { en, kk, ru }
const localeKey = 'roadmap-abroad-locale'

export function isLocale(value: unknown): value is Locale {
  return languages.some(language => language.locale === value)
}

function initialLocale(): Locale {
  const saved = localStorage.getItem(localeKey)
  return isLocale(saved) ? saved : 'en'
}

export function translator(locale: Locale): Translate {
  return (key, variables) => catalogues[locale][key].replace(
    /\{(\w+)\}/g,
    (placeholder, name: string) => String(variables?.[name] ?? placeholder),
  )
}

// Older browser records use their original catalogue values as identifiers.
const labelKeys = (Object.keys(en) as MessageKey[]).filter(key => key.startsWith('label_'))
const keyByLabel = new Map(labelKeys.map(key => [en[key], key]))
export function labels(t: Translate, value: string) {
  const key = keyByLabel.get(value)
  return key ? t(key) : value
}

export function searchLabels(value: string): string[] {
  const key = keyByLabel.get(value)
  return key ? languages.map(({ locale }) => catalogues[locale][key]) : [value]
}

function normalized(value: string) {
  return value.trim().normalize('NFC').toLowerCase()
}

const canonicalProfileValues = new Map(
  (['label_kazakhstan', 'label_software_engineering'] as const).flatMap(key =>
    languages.map(({ locale }) => [normalized(catalogues[locale][key]), normalized(en[key])] as const)),
)
export function profileComparisonValue(value: string) {
  const text = normalized(value)
  return canonicalProfileValues.get(text) ?? text
}

export function createLocaleTools(locale: Locale) {
  const t = translator(locale)
  const rules = new Intl.PluralRules(locale)
  const dateFormatter = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' })
  const listFormatter = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' })
  const percentFormatter = new Intl.NumberFormat(locale, { style: 'percent' })
  const number = (value: number, options?: Intl.NumberFormatOptions) =>
    new Intl.NumberFormat(locale, options).format(value)

  return {
    t, locale, number,
    date: (value: string) => {
      const parsed = new Date(value)
      return Number.isNaN(parsed.getTime()) ? value : dateFormatter.format(parsed)
    },
    list: (values: string[]) => listFormatter.format(values),
    percent: (value: number) => percentFormatter.format(value / 100),
    plural: (key: CountKey, count: number) => {
      const category = rules.select(count)
      const form = category === 'one' || category === 'few' || category === 'many' ? category : 'other'
      return t(`${key}_${form}`, { count: number(count) })
    },
  }
}

const LocaleContext = createContext<(ReturnType<typeof createLocaleTools> & {
  setLocale: (locale: Locale) => void
}) | null>(null)

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, changeLocale] = useState(initialLocale)
  const setLocale = useCallback((value: Locale) => {
    localStorage.setItem(localeKey, value)
    changeLocale(value)
  }, [])
  const tools = useMemo(() => createLocaleTools(locale), [locale])

  useEffect(() => {
    document.documentElement.lang = locale
    document.title = tools.t('page_metadata_title')
    document.querySelector('meta[name="description"]')?.setAttribute('content', tools.t('page_metadata_description'))
  }, [locale, tools])

  return <LocaleContext.Provider value={{ ...tools, setLocale }}>{children}</LocaleContext.Provider>
}

export function useLocale() {
  const context = useContext(LocaleContext)
  if (!context) throw new Error('LocaleProvider is required')
  return context
}
