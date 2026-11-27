import { useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { Eye, EyeOff, X } from 'lucide-react'
import { useLocale, type MessageKey } from '../lib/i18n'
import { supabase } from '../lib/supabase'
import { publicStage } from '../research/publicFunnel'
import { rememberIntent, type Intent } from './intent'

export type AuthMode = 'signup' | 'login'
export const ACCOUNT_TERMS_VERSION = 'account-v1'
const authErrors: Partial<Record<string, MessageKey>> = {
  invalid_credentials: 'auth_invalid_credentials', email_not_confirmed: 'auth_email_unconfirmed',
  email_address_invalid: 'auth_invalid_email', weak_password: 'auth_weak_password',
  user_already_exists: 'auth_email_registered', email_exists: 'auth_email_registered',
  over_email_send_rate_limit: 'auth_rate_limited', over_request_rate_limit: 'auth_rate_limited',
  signup_disabled: 'access_signup_disabled', email_provider_disabled: 'access_signup_disabled',
}

export function registrationName(user: User | null) {
  const value: unknown = user?.user_metadata.full_name
  return typeof value === 'string' && value.trim().length >= 2 && value.trim().length <= 120 ? value.trim() : ''
}

export function AuthModal({ start, user, intent, close, language, contextual }: {
  start: AuthMode; user: User | null; intent: Intent; close: () => void; language: React.ReactNode; contextual: boolean
}) {
  const { locale, t } = useLocale()
  const complete = Boolean(user?.email_confirmed_at && !registrationName(user))
  const dialog = useRef<HTMLDialogElement>(null)
  const busy = useRef(false)
  const [mode, setMode] = useState(start)
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const [terms, setTerms] = useState(false)
  const [research, setResearch] = useState(false)
  const [message, setMessage] = useState<MessageKey | null>(null)
  const [pending, setPending] = useState(false)
  const signup = mode === 'signup'
  const accountTerms = signup || complete

  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [])

  async function submit() {
    if (busy.current) return
    if (!supabase) { setMessage('access_setup_required'); return }
    if (accountTerms && fullName.trim().length < 2) { setMessage('research_name_required'); return }
    if (accountTerms && !terms) { setMessage('access_accept_required'); return }
    busy.current = true
    setPending(true)
    setMessage(null)
    try {
      const address = (complete ? user?.email ?? '' : email).trim()
      const discardIntent = await rememberIntent(address, intent)
      const metadata = {
        full_name: fullName.trim(), locale, research_export: research,
        terms_version: ACCOUNT_TERMS_VERSION, acquisition_visit: intent.visit,
      }
      if (signup && !complete) void publicStage('started')
      const result = complete
        ? await supabase.auth.updateUser({ data: metadata })
        : signup
          ? await supabase.auth.signUp({ email: address, password, options: {
            data: metadata,
            emailRedirectTo: new URL('/', window.location.origin).href,
          } })
          : await supabase.auth.signInWithPassword({ email: address, password })
      if (result.error) {
        discardIntent()
        setMessage(authErrors[result.error.code ?? ''] ?? 'auth_failed')
      }
      else if (signup && !complete && 'session' in result.data && !result.data.session) setMessage('access_confirm_to_resume')
    } catch { setMessage('auth_failed') }
    finally { busy.current = false; setPending(false) }
  }

  return <dialog ref={dialog} className="research-dialog auth-dialog" aria-labelledby="auth-title"
    onCancel={event => { event.preventDefault(); close() }}
    onClick={event => { if (event.target === event.currentTarget) {
      const bounds = event.currentTarget.getBoundingClientRect()
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close()
    } }}>
    <div className="modal-top">
      <h2 id="auth-title">{t(complete ? 'research_complete_registration' : signup ? 'access_signup' : 'access_login')}</h2>
      <div className="modal-tools">{language}<button className="icon-button" aria-label={t('close_details')} onClick={close}><X size={19}/></button></div>
    </div>
    {contextual && <p>{t('access_resume_intro')}</p>}
    {!supabase && <p className="form-message" role="status">{t('access_setup_required')}</p>}
    <form className="access-card" onSubmit={event => { event.preventDefault(); void submit() }}>
      {accountTerms && <label className="field"><span>{t('research_full_name')}</span><input autoComplete="name"
        value={fullName} onChange={event => setFullName(event.target.value)} minLength={2} maxLength={120} required/></label>}
      {!complete && <>
        <label className="field"><span>{t('email_address')}</span><input type="email" autoComplete="email"
          value={email} onChange={event => setEmail(event.target.value)} required/></label>
        <label className="field"><span>{t('password')}</span><input type={visible ? 'text' : 'password'} autoComplete={signup ? 'new-password' : 'current-password'}
          value={password} onChange={event => setPassword(event.target.value)} minLength={signup ? 6 : undefined} required/></label>
        <button type="button" className="text-button password-toggle" onClick={() => setVisible(!visible)}>
          {visible ? <EyeOff size={15}/> : <Eye size={15}/>} {t(visible ? 'access_hide_password' : 'access_show_password')}
        </button>
      </>}
      {accountTerms && <>
        <details className="account-terms"><summary>{t('access_terms_title')}</summary><p>{t('access_account_terms')}</p><p>{t('access_account_privacy')}</p></details>
        <label className="access-consent"><input type="checkbox" checked={terms} onChange={event => setTerms(event.target.checked)} required/>{t('access_accept_terms')}</label>
        <label className="access-consent"><input type="checkbox" checked={research} onChange={event => setResearch(event.target.checked)}/>{t('research_consent')}</label>
      </>}
      {message && <p role="status" className="form-message">{t(message)}</p>}
      <button className="button button-primary" type="submit" disabled={pending}>{t(pending ? 'auth_pending' : complete ? 'research_continue' : signup ? 'access_signup' : 'access_login')}</button>
      {complete && <button type="button" className="text-button" disabled={pending} onClick={async () => {
        try {
          const result = await supabase?.auth.signOut()
          if (result?.error) setMessage('auth_sign_out_failed')
        } catch { setMessage('auth_sign_out_failed') }
      }}>{t('sign_out')}</button>}
      {!complete && <button className="text-button" type="button" disabled={pending} onClick={() => {
        setMode(signup ? 'login' : 'signup')
        setMessage(null)
      }}>{t(signup ? 'research_existing_account' : 'research_need_account')}</button>}
    </form>
  </dialog>
}
