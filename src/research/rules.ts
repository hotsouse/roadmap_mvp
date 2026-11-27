export const MVP_VERSION = 'early-access-v1'
export const IDLE_MS = 30_000
export const ACTIVE_THRESHOLD_SECONDS = 180

export const featureIds = [
  'scholarship_search', 'opportunity_requirements', 'personalized_matching',
  'saved_opportunity', 'application_roadmap', 'document_checklist', 'application_assistant',
] as const
export type Feature = typeof featureIds[number]
export type Trigger = 'page_bottom' | 'distinct_modules' | 'active_time' | 'manual'
export type Outcome = 'postponed' | 'dismissed'
export type Counts = Partial<Record<Feature, number>>

const modules: Record<Feature, string> = {
  scholarship_search: 'scholarships',
  opportunity_requirements: 'scholarships',
  personalized_matching: 'matching',
  saved_opportunity: 'saved',
  application_roadmap: 'roadmap',
  document_checklist: 'documents',
  application_assistant: 'assistant',
}

export function distinctModules(counts: Counts) {
  return new Set(featureIds.filter(feature => counts[feature]).map(feature => modules[feature])).size
}

export function activeInterval(
  now: number, lastTick: number, lastInput: number, enabled: boolean,
) {
  if (!enabled || now - lastTick > 2_500) return 0
  return Math.max(0, Math.min(now, lastInput + IDLE_MS) - lastTick)
}

export function surveyTrigger(counts: Counts, activeSeconds: number, reachedBottom: boolean): Trigger | null {
  if (distinctModules(counts) >= 3) return 'distinct_modules'
  if (activeSeconds >= ACTIVE_THRESHOLD_SECONDS && distinctModules(counts)) return 'active_time'
  if (reachedBottom && distinctModules(counts)) return 'page_bottom'
  return null
}

