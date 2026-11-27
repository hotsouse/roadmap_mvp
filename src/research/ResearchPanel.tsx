import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Gift } from 'lucide-react'
import { useLocale, type MessageKey } from '../lib/i18n'
import type { Reward } from './useResearch'
import { researchErrorMessage } from '../mvp/api'
import type { Answers } from '../mvp/useMvpResearch'
import type { Outcome } from './rules'

type Option = readonly [string, MessageKey]
const discovery = [['yes', 'research_yes'], ['partially', 'research_partially'], ['no', 'research_no'], ['not_tested', 'mvp_not_tested']] as const
const intention = [['yes', 'research_yes'], ['maybe', 'research_maybe'], ['no', 'research_no'], ['not_tested', 'mvp_not_tested']] as const
const features = [
  ['scholarship_search', 'research_feature_search'],
  ['personalized_matching', 'research_feature_matching'],
  ['application_roadmap', 'research_feature_roadmap'],
  ['document_checklist', 'research_feature_documents'],
  ['none', 'research_feature_none'],
  ['not_tested', 'mvp_not_tested'],
] as const

export function ResearchBanner({ request }: { request: () => void }) {
  const { t } = useLocale()
  const [mode, setMode] = useState<'auto' | 'expanded' | 'collapsed'>(() =>
    sessionStorage.getItem('roadmap-banner-collapsed') === 'true' ? 'collapsed' : 'auto')
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const update = () => setScrolled(previous => window.scrollY > (previous ? 80 : 150))
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [])
  const compact = mode === 'collapsed' || (mode === 'auto' && scrolled)
  return <section className={`research-banner ${compact ? 'research-compact' : ''}`} aria-label={t('research_program')}>
    <Gift className="research-gift" size={21} aria-hidden="true"/>
    <div className="research-copy">
      <strong>{t('research_program')}</strong>
      {!compact && <><h2>{t('research_heading')}</h2><p>{t('research_pitch')}</p></>}
    </div>
    <button type="button" className="button button-primary" onClick={request}>{t('mvp_feedback')}</button>
    <button type="button" className="icon-button" aria-expanded={!compact}
      aria-label={t(compact ? 'research_expand' : 'research_collapse')}
      onClick={() => {
        sessionStorage.setItem('roadmap-banner-collapsed', String(!compact))
        setMode(compact ? 'expanded' : 'collapsed')
      }}>
      {compact ? <ChevronDown size={18}/> : <ChevronUp size={18}/>}
    </button>
  </section>
}

function Choices({ name, legend, items, value, update }: {
  name: string; legend: string; items: readonly Option[]; value: string; update: (value: string) => void
}) {
  const { t } = useLocale()
  return <fieldset><legend>{legend}</legend><div className="research-choices">
    {items.map(([id, label]) => <label key={id}>
      <input type="radio" name={name} value={id} checked={id === value} onChange={() => update(id)} required/>
      {t(label)}
    </label>)}
  </div></fieldset>
}

export function ResearchDialog({ thanks, close, submit, finish, participant, rewardContact }: {
  participant: boolean; rewardContact: boolean;
  thanks: boolean; close: (outcome: Outcome) => Promise<void>; submit: (answers: Answers) => Promise<void>; finish: () => void
}) {
  const { t, number } = useLocale()
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<MessageKey | null>(null)
  const [answers, setAnswers] = useState<Answers>({ discovery: '', usability: -1, feature: '', intention: '', improvement: '', rewardEmail: '', consent: participant })

  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [])
  useEffect(() => { heading.current?.focus() }, [thanks])

  function update(key: 'discovery' | 'feature' | 'intention' | 'improvement', value: string) {
    setAnswers(previous => ({ ...previous, [key]: value }))
  }
  async function perform(action: () => Promise<void>) {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setFailure(null)
    try { await action() }
    catch (error) { setFailure(researchErrorMessage(error)) }
    finally { busy.current = false; setPending(false) }
  }

  return <dialog ref={dialog} className="research-dialog" aria-labelledby="research-title" onCancel={event => {
    event.preventDefault()
    if (thanks) finish()
    else void perform(() => close('dismissed'))
  }}>
    {thanks ? <div className="research-thanks">
      <Gift className="research-gift" size={26} aria-hidden="true"/>
      <h2 ref={heading} tabIndex={-1} id="research-title">{t('research_thanks_title')}</h2>
      <p>{t('research_thanks_body')}</p>
      <p><strong>{t(rewardContact ? 'research_reward' : 'mvp_reward_without_email')}</strong></p>
      <p>{t('mvp_reward_terms')}</p>
      <button type="button" className="button button-primary" onClick={finish}>{t('research_done')}</button>
    </div> : <form onSubmit={event => {
      event.preventDefault()
      void perform(() => submit(answers))
    }}>
      <h2 ref={heading} tabIndex={-1} id="research-title">{t('mvp_feedback')}</h2>
      <p>{t('research_intro')}</p>
      <Choices name="discovery" legend={t('research_q1')} items={discovery} value={answers.discovery} update={value => update('discovery', value)}/>
      <fieldset><legend>{t('research_q2')}</legend><div className="research-choices">
        {[1, 2, 3, 4, 5, 0].map(value => <label key={value}>
          <input type="radio" name="usability" value={value} checked={answers.usability === value}
            onChange={() => setAnswers(previous => ({ ...previous, usability: value }))} required/>{value === 0 ? t('mvp_not_tested') : number(value)}
        </label>)}
      </div><small>{t('research_rating_scale')}</small></fieldset>
      <Choices name="feature" legend={t('research_q3')} items={features} value={answers.feature} update={value => update('feature', value)}/>
      <Choices name="intention" legend={t('research_q4')} items={intention} value={answers.intention} update={value => update('intention', value)}/>
      <label className="research-text">{t('research_q5')}<textarea rows={3} maxLength={1000} value={answers.improvement}
        onChange={event => update('improvement', event.target.value)}/></label>
      {!participant && <label className="research-text">{t('mvp_reward_email')}
        <input type="email" maxLength={254} value={answers.rewardEmail} onChange={e => setAnswers(old => ({ ...old, rewardEmail: e.target.value }))}/>
      </label>}
      <p className="research-terms">{t('mvp_reward_terms')}</p>
      {!participant && <label className="access-consent"><input type="checkbox" required checked={answers.consent}
        onChange={e => setAnswers(old => ({ ...old, consent: e.target.checked }))}/>{t('mvp_feedback_consent')}</label>}
      {failure && <p role="alert">{t(failure)}</p>}
      <div className="research-actions">
        <button type="submit" className="button button-primary" disabled={pending}>{t(pending ? 'auth_pending' : 'research_submit_label')}</button>
        <button type="button" className="button button-ghost" disabled={pending} onClick={() => void perform(() => close('postponed'))}>{t('research_later')}</button>
        <button type="button" className="text-button" disabled={pending} onClick={() => void perform(() => close('dismissed'))}>{t('research_dismiss')}</button>
      </div>
    </form>}
  </dialog>
}

export function RewardDetails({ reward, redeem }: { reward: Reward; redeem: () => Promise<void> }) {
  const { t, date } = useLocale()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  return <section className="form-section reward-details">
    <h3><Gift size={17} aria-hidden="true"/> {t('research_participant')}</h3>
    <p>{t(reward.status === 'active' ? 'research_reward_active' : reward.status === 'expired' ? 'research_reward_expired' : 'research_reward')}</p>
    {reward.status === 'pending_launch' && <p>{t(reward.available_to_activate ? 'research_activation_terms' : 'research_terms')}</p>}
    {reward.available_to_activate && <button className="button button-primary" disabled={pending} onClick={async () => {
      setPending(true)
      setFailed(false)
      try { await redeem() } catch { setFailed(true) }
      finally { setPending(false) }
    }}>{t(pending ? 'auth_pending' : 'research_activate')}</button>}
    {failed && <p role="alert">{t('research_failed')}</p>}
    {reward.expires_at && <p>{t('research_expires', { date: date(reward.expires_at) })}</p>}
  </section>
}

export function ResearchPrivacy({ consent, updateConsent }: { consent: boolean; updateConsent: (value: boolean) => Promise<void> }) {
  const { t } = useLocale()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  return <section className="form-section">
    <h3>{t('research_privacy_heading')}</h3>
    <p>{t('research_privacy')}</p>
    <label className="access-consent"><input type="checkbox" checked={consent} disabled={pending} onChange={async event => {
      const value = event.target.checked
      setPending(true)
      setFailed(false)
      try { await updateConsent(value) } catch { setFailed(true) }
      finally { setPending(false) }
    }}/>{t('research_consent')}</label>
    {failed && <p role="alert">{t('research_failed')}</p>}
  </section>
}
