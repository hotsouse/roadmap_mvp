import { supabase } from '../lib/supabase'

type GuestStage = 'visit' | 'explore' | 'attempt' | 'modal' | 'started'
type Visit = { id: string; stages: GuestStage[] }
const KEY = 'roadmap-public-funnel'
let queue = Promise.resolve()
let sent = ''

export function currentVisit(): Visit {
  const current = sessionStorage.getItem(KEY)
  if (current) {
    try { return JSON.parse(current) as Visit } catch { /* start a new visit */ }
  }
  const visit: Visit = { id: crypto.randomUUID(), stages: ['visit'] }
  sessionStorage.setItem(KEY, JSON.stringify(visit))
  return visit
}

export function resetVisit() {
  sessionStorage.removeItem(KEY)
}

export function publicStage(stage: GuestStage) {
  const visit = currentVisit()
  if (!visit.stages.includes(stage)) {
    visit.stages.push(stage)
    sessionStorage.setItem(KEY, JSON.stringify(visit))
  }
  queue = queue.then(async () => {
    const snapshot = `${visit.id}:${visit.stages.length}`
    if (!supabase || sent === snapshot) return
    try {
      const result = await supabase.rpc('research_guest_funnel', { p_visit: visit.id, p_stages: visit.stages })
      if (!result.error) sent = snapshot
    } catch { /* a later event resends the cumulative stages */ }
  })
  return queue
}

export async function linkVisit(visit: string, resumed: boolean) {
  await supabase?.rpc('research_link_funnel', { p_visit: visit, p_resumed: resumed })
}
