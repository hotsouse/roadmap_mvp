import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocale } from '../lib/i18n'
import { activeInterval, surveyTrigger, type Counts, type Feature, type Outcome, type Trigger } from '../research/rules'
import { writeResearch, type Participant } from './api'

export type Answers = {
  discovery: string; usability: number; feature: string; intention: string; improvement: string;
  rewardEmail: string; consent: boolean
}
type Exposure = { id: string; counts: Counts; ms: number; bottom: boolean; offered: boolean }
const SESSION = 'roadmap-mvp-exposure'
const COMPLETE = 'roadmap-mvp-feedback'
const OFFER = 'roadmap-mvp-last-offer'
const DAY = 86_400_000
export function getExposure(): Exposure {
  try {
    const value = JSON.parse(sessionStorage.getItem(SESSION) ?? 'null')
    if (value?.id) return value
  } catch { /* start a new session */ }
  const value = { id: crypto.randomUUID(), counts: {}, ms: 0, bottom: false, offered: false }
  sessionStorage.setItem(SESSION, JSON.stringify(value))
  return value
}
export function useMvpResearch(participant: Participant | null, blocked: boolean) {
  const { locale } = useLocale()
  const [activity, setActivity] = useState(getExposure)
  const current = useRef(activity)
  const [submitted, setSubmitted] = useState(() => Boolean(localStorage.getItem(COMPLETE)))
  const [dialog, setDialog] = useState<Trigger | 'thanks' | null>(null)
  const responseId = useRef<string | null>(null)
  const rewardContact = useRef(false)
  const update = useCallback((value: Exposure) => {
    current.current = value
    sessionStorage.setItem(SESSION, JSON.stringify(value))
    setActivity(value)
  }, [])
  const used = useCallback((feature: Feature) => {
    if (!participant) return
    const previous = current.current
    update({ ...previous, counts: { ...previous.counts, [feature]: (previous.counts[feature] ?? 0) + 1 } })
  }, [participant, update])
  const reachedBottom = useCallback(() => {
    const previous = current.current
    if (!previous.bottom && Object.keys(previous.counts).length) update({ ...previous, bottom: true })
  }, [update])
  useEffect(() => {
    if (!participant || blocked || dialog) return
    let tick = performance.now()
    let interaction = -Infinity
    const sawInput = (e: Event) => { if (e.isTrusted) interaction = performance.now() }
    const reset = () => { interaction = -Infinity; tick = performance.now() }
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart']
    events.forEach(event => window.addEventListener(event, sawInput, { passive: true }))
    document.addEventListener('visibilitychange', reset)
    window.addEventListener('blur', reset)
    const timer = window.setInterval(() => {
      const now = performance.now()
      const previous = current.current
      const elapsed = activeInterval(now, tick, interaction, !document.hidden && document.hasFocus() && Object.keys(previous.counts).length > 0)
      tick = now
      if (elapsed > 0) update({ ...previous, ms: previous.ms + elapsed })
    }, 1000)
    return () => {
      events.forEach(event => window.removeEventListener(event, sawInput))
      document.removeEventListener('visibilitychange', reset)
      window.removeEventListener('blur', reset)
      window.clearInterval(timer)
    }
  }, [participant, blocked, dialog, update])
  const sync = useCallback((event: string) => {
    if (!participant) return
    const value = current.current
    void writeResearch('activity', { participant, session: value.id, counts: value.counts,
      seconds: Math.min(28800, Math.floor(value.ms / 1000)), event, id: event === 'usage' ? value.id : crypto.randomUUID() }).catch(() => {})
  }, [participant])
  useEffect(() => {
    if (!participant || !Object.keys(activity.counts).length) return
    const timeout = window.setTimeout(() => sync('usage'), 500)
    return () => window.clearTimeout(timeout)
  }, [participant, activity.counts, sync])
  useEffect(() => {
    if (!participant) return
    const timer = window.setInterval(() => sync('usage'), 15_000)
    return () => window.clearInterval(timer)
  }, [participant, sync])
  const auto = surveyTrigger(activity.counts, Math.floor(activity.ms / 1000), activity.bottom)
  useEffect(() => {
    if (!participant || submitted || dialog || blocked || !auto || activity.offered) return
    const past = JSON.parse(localStorage.getItem(OFFER) ?? '{"count":0,"time":0}')
    if (past.count >= 2 || Date.now() - past.time < DAY) return
    const timer = window.setTimeout(() => {
      update({ ...current.current, offered: true })
      localStorage.setItem(OFFER, JSON.stringify({ count: past.count + 1, time: Date.now() }))
      setDialog(auto)
      sync(auto)
    }, 400)
    return () => window.clearTimeout(timer)
  }, [participant, submitted, dialog, blocked, auto, activity.offered, update, sync])

  async function submit(answers: Answers) {
    const value = current.current
    responseId.current ??= crypto.randomUUID()
    await writeResearch('feedback', { id: responseId.current, session: value.id, participant,
      answers, counts: value.counts, seconds: Math.min(28800, Math.floor(value.ms / 1000)), trigger: dialog ?? 'manual', locale })
    rewardContact.current = Boolean(participant || answers.rewardEmail.trim())
    localStorage.setItem(COMPLETE, 'true')
    setSubmitted(true)
    setDialog('thanks')
  }
  return {
    used, reachedBottom, submitted, dialog, submit, rewardContact: rewardContact.current,
    requestSurvey: () => { setDialog('manual'); sync('manual') },
    closeSurvey: async (outcome: Outcome) => { setDialog(null); sync(outcome) },
    dismissThanks: () => setDialog(null),
  }
}
