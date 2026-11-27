import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useLocale } from '../lib/i18n'
import {
  activeInterval, MVP_VERSION, surveyTrigger,
  type Feature, type Trigger, type Outcome, type Counts,
} from './rules'

export type Reward = {
  status: 'pending_launch' | 'active' | 'expired'
  available_to_activate: boolean
  activated_at: string | null
  expires_at: string | null
}
type State = { submitted: boolean; reward: Reward | null; is_admin: boolean; export_consent: boolean }
export type Answers = {
  discovery: string; usability: number; feature: string; intention: string; improvement: string
}
type Activity = { id: string; counts: Counts; activeMs: number; reachedBottom: boolean; lastSeenAt: number }
const SESSION_IDLE_MS = 30 * 60 * 1000

function loadActivity(userId: string | null): Activity {
  const key = `roadmap-research-session:${userId}`
  const stored = userId ? sessionStorage.getItem(key) : null
  if (stored) {
    try {
      const previous = JSON.parse(stored) as Activity
      if (Date.now() - previous.lastSeenAt < SESSION_IDLE_MS) return previous
    } catch { /* start a fresh session */ }
  }
  const activity = { id: crypto.randomUUID(), counts: {}, activeMs: 0, reachedBottom: false, lastSeenAt: Date.now() }
  if (userId) sessionStorage.setItem(key, JSON.stringify(activity))
  return activity
}

async function rpc<T>(name: string, args: Record<string, unknown> = {}) {
  const result = await supabase!.rpc(name, args)
  if (result.error) throw result.error
  return result.data as T
}

export function useResearch(userId: string | null, blocked: boolean) {
  const { locale } = useLocale()
  const [activity, setActivity] = useState(() => loadActivity(userId))
  const [state, setState] = useState<State | null>(null)
  const [failed, setFailed] = useState(false)
  const [dialog, setDialog] = useState<Trigger | 'thanks' | null>(null)
  const [retryTick, setRetryTick] = useState(0)
  const [early, setEarly] = useState(false)
  const operation = useRef(false)
  const retryAfter = useRef(0)
  const offerGuard = useRef<string | null>(null)
  const current = useRef(activity)
  const allowed = useRef(!blocked)
  allowed.current = !blocked

  const refresh = useCallback(async () => {
    if (!userId) return
    setFailed(false)
    try { setState(await rpc<State>('research_status')) }
    catch { setFailed(true) }
  }, [userId])
  useEffect(() => { void refresh() }, [refresh])

  const updateActivity = useCallback((apply: (value: Activity) => Activity) => {
    const next = { ...apply(current.current), lastSeenAt: Date.now() }
    current.current = next
    setActivity(next)
    sessionStorage.setItem(`roadmap-research-session:${userId}`, JSON.stringify(next))
  }, [userId])

  const used = useCallback((feature: Feature) => {
    if (!userId) return
    updateActivity(previous => ({
      ...previous, counts: { ...previous.counts, [feature]: (previous.counts[feature] ?? 0) + 1 },
    }))
  }, [updateActivity, userId])

  const reachedBottom = useCallback(() => {
    if (!current.current.reachedBottom && surveyTrigger(current.current.counts, 0, true)) {
      updateActivity(previous => ({ ...previous, reachedBottom: true }))
    }
  }, [updateActivity])

  useEffect(() => {
    if (blocked || dialog) return
    let lastInput = -Infinity
    let tick = performance.now()
    const input = (event: Event) => { if (event.isTrusted) lastInput = performance.now() }
    const reset = () => { tick = performance.now(); lastInput = -Infinity }
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const
    events.forEach(event => window.addEventListener(event, input, { passive: true }))
    window.addEventListener('blur', reset)
    document.addEventListener('visibilitychange', reset)
    const timer = window.setInterval(() => {
      const now = performance.now()
      const elapsed = activeInterval(now, tick, lastInput,
        !document.hidden && document.hasFocus() && Object.keys(current.current.counts).length > 0)
      tick = now
      if (elapsed > 0) updateActivity(previous => ({ ...previous, activeMs: previous.activeMs + elapsed }))
    }, 1000)
    return () => {
      window.clearInterval(timer)
      events.forEach(event => window.removeEventListener(event, input))
      window.removeEventListener('blur', reset)
      document.removeEventListener('visibilitychange', reset)
    }
  }, [blocked, dialog, updateActivity])

  const sendActivity = useCallback(async () => {
    const value = current.current
    await rpc('research_activity', {
      p_session: value.id, p_counts: value.counts, p_seconds: Math.floor(value.activeMs / 1000),
      p_locale: locale, p_bottom: value.reachedBottom, p_version: MVP_VERSION,
    })
  }, [locale])
  const hasActivity = Object.keys(activity.counts).length > 0
  useEffect(() => {
    if (!state || !hasActivity) return
    const sync = () => { void sendActivity().catch(() => { /* absolute counters retry on the next interval */ }) }
    sync()
    const timer = window.setInterval(sync, 15_000)
    const onVisibilityChange = () => { if (document.hidden) sync() }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [state, hasActivity, sendActivity])

  useEffect(() => {
    if (!state || !hasActivity) return
    const timer = window.setTimeout(() => { void sendActivity().catch(() => {}) }, 900)
    return () => window.clearTimeout(timer)
  }, [state, hasActivity, sendActivity, activity.counts, activity.reachedBottom])

  const trigger = surveyTrigger(activity.counts, Math.floor(activity.activeMs / 1000), activity.reachedBottom)
  const offer = useCallback(async (reason: Trigger) => {
    if (!state || state.submitted || operation.current || !allowed.current) return
    operation.current = true
    setEarly(false)
    try {
      await sendActivity()
      if (!allowed.current) return
      const offered = await rpc<boolean>('research_offer', { p_session: current.current.id, p_trigger: reason })
      if (offered) setDialog(reason)
      else await refresh()
    } catch {
      retryAfter.current = Date.now() + 15_000
      if (reason === 'manual') setFailed(true)
    } finally {
      operation.current = false
    }
  }, [state, sendActivity, refresh])

  useEffect(() => {
    if (!state || state.submitted || blocked || dialog || !trigger || offerGuard.current === activity.id) return
    const timer = window.setTimeout(() => {
      if (operation.current) {
        setRetryTick(value => value + 1)
        return
      }
      offerGuard.current = activity.id
      void offer(trigger).finally(() => {
        if (retryAfter.current > Date.now()) {
          offerGuard.current = null
          setRetryTick(value => value + 1)
        }
      })
    }, Math.max(400, retryAfter.current - Date.now()))
    return () => window.clearTimeout(timer)
  }, [state, blocked, dialog, trigger, offer, activity.id, retryTick])

  useEffect(() => {
    if (!dialog || dialog === 'thanks' || blocked) return
    const sync = () => { void rpc('research_shown', { p_session: activity.id }).catch(() => {}) }
    sync()
    const timer = window.setInterval(sync, 15_000)
    return () => window.clearInterval(timer)
  }, [activity.id, blocked, dialog])

  function requestSurvey() {
    if (!hasActivity || blocked) { setEarly(true); return }
    if (!state) { void refresh(); return }
    void offer('manual')
  }

  const syncOutcomes = useCallback(async () => {
    const prefix = `roadmap-research-outcome:${userId}:`
    for (const key of Object.keys(localStorage).filter(key => key.startsWith(prefix))) {
      const pending = localStorage.getItem(key)
      if (!pending) continue
      try {
        await rpc('research_outcome', JSON.parse(pending))
        localStorage.removeItem(key)
      } catch { /* retry while this account is active */ }
    }
  }, [userId])
  useEffect(() => {
    if (!state) return
    void syncOutcomes()
    const timer = window.setInterval(syncOutcomes, 15_000)
    return () => window.clearInterval(timer)
  }, [state, syncOutcomes])

  async function redeemReward() {
    const reward = await rpc<Reward>('redeem_early_access_reward')
    setState(previous => previous && { ...previous, reward })
  }

  async function updateConsent(value: boolean) {
    await rpc('research_set_export', { p_consent: value })
    setState(previous => previous && { ...previous, export_consent: value })
  }

  async function closeSurvey(outcome: Outcome) {
    setDialog(null)
    const key = `roadmap-research-outcome:${userId}:${current.current.id}:${outcome}`
    localStorage.setItem(key, JSON.stringify({ p_session: current.current.id, p_outcome: outcome }))
    void syncOutcomes()
  }

  async function submit(answers: Answers) {
    const reward = await rpc<Reward>('research_submit', {
      p_session: current.current.id, p_answers: answers, p_locale: locale,
    })
    setState(previous => previous && { ...previous, submitted: true, reward })
    setDialog('thanks')
  }

  return {
    used, reachedBottom, requestSurvey, closeSurvey, submit, dialog, early, failed,
    submitted: state?.submitted ?? false, ready: state !== null, reward: state?.reward,
    isAdmin: state?.is_admin ?? false, exportConsent: state?.export_consent, updateConsent, redeemReward, dismissThanks: () => setDialog(null), refresh,
  }
}
