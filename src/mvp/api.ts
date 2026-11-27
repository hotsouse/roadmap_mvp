import type { MessageKey } from '../lib/i18n'

export type Participant = { id: string; token: string }
const STORAGE = 'roadmap-mvp-participant'
export function getParticipant(): Participant | null {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE) ?? 'null')
    return typeof value?.id === 'string' && typeof value?.token === 'string' ? value : null
  } catch { return null }
}
export function setParticipant(value: Participant | null) {
  if (value) localStorage.setItem(STORAGE, JSON.stringify(value))
  else localStorage.removeItem(STORAGE)
}
export class ResearchError extends Error {
  constructor(public readonly code: string) { super(code); this.name = 'ResearchError' }
}

export function researchErrorMessage(error: unknown): MessageKey {
  if (error instanceof ResearchError) {
    if (error.code === 'not_configured' || error.code === 'not_found') return 'mvp_service_unconfigured'
    if (error.code === 'rate') return 'mvp_rate_limited'
    if (error.code === 'invalid') return 'mvp_invalid_submission'
  }
  return 'mvp_service_unavailable'
}

export async function writeResearch<T = void>(type: string, data: object): Promise<T> {
  const response = await fetch('/.netlify/functions/research', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, ...data }), signal: AbortSignal.timeout(15_000),
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok || !result.ok) {
    throw new ResearchError(response.status === 404 ? 'not_found' : response.status === 429 ? 'rate' : result.error ?? 'unavailable')
  }
  return result.data as T
}

export function acquisitionSource() {
  // URL values and referrer hosts can contain identifying information. Keep only categories.
  if (new URLSearchParams(location.search).has('utm_source')) return 'campaign'
  return document.referrer && !document.referrer.startsWith(location.origin + '/') ? 'referral' : 'direct'
}
