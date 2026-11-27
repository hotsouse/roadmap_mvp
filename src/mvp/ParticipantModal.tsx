import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useLocale, type MessageKey } from '../lib/i18n'
import { acquisitionSource, researchErrorMessage, writeResearch, type Participant } from './api'

export function ParticipantModal({ close, done, language, session }: {
  close: () => void; done: (participant: Participant) => void; language: React.ReactNode; session: string
}) {
  const { locale, t } = useLocale()
  const dialog = useRef<HTMLDialogElement>(null)
  const [requestId] = useState(() => {
    const key = `roadmap-mvp-registration:${session}`
    const existing = sessionStorage.getItem(key)
    if (existing) return existing
    const value = crypto.randomUUID()
    sessionStorage.setItem(key, value)
    return value
  })
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [consent, setConsent] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<MessageKey | null>(null)
  const busy = useRef(false)
  useEffect(() => {
    dialog.current?.showModal()
    const node = dialog.current
    return () => node?.close()
  }, [])
  async function register() {
    if (busy.current || !consent || name.trim().length < 2) { setFailure('mvp_invalid_submission'); return }
    busy.current = true
    setPending(true)
    setFailure(null)
    try {
      done(await writeResearch<Participant>('register', { id: requestId, session, name: name.trim(),
        email: email.trim(), locale, consent, source: acquisitionSource() }))
    } catch (error) { setFailure(researchErrorMessage(error)) }
    finally { busy.current = false; setPending(false) }
  }
  return <dialog className="research-dialog auth-dialog" ref={dialog} aria-labelledby="participant-title"
    onCancel={event => { event.preventDefault(); if (!pending) close() }}>
    <div className="modal-top"><h2 id="participant-title">{t('mvp_register')}</h2>
      <div className="modal-tools">{language}<button className="icon-button" aria-label={t('close_details')} disabled={pending} onClick={close}><X size={19}/></button></div>
    </div>
    <p>{t('mvp_device_notice')}</p>
    <form className="access-card" onSubmit={event => { event.preventDefault(); void register() }}>
      <label className="field"><span>{t('research_full_name')}</span><input autoComplete="name" required minLength={2} maxLength={120} value={name} onChange={e => setName(e.target.value)}/></label>
      <label className="field"><span>{t('email_address')}</span><input type="email" autoComplete="email" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)}/></label>
      <p className="research-terms">{t('mvp_privacy')}</p>
      <label className="access-consent"><input type="checkbox" required checked={consent} onChange={e => setConsent(e.target.checked)}/>{t('mvp_consent')}</label>
      {failure && <p role="alert" className="form-message">{t(failure)}</p>}
      <button type="submit" className="button button-primary" disabled={pending}>{t(pending ? 'auth_pending' : 'mvp_start')}</button>
    </form>
  </dialog>
}
