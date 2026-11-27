import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useLocale, type MessageKey } from '../lib/i18n'
import type { Feature } from './rules'

type Analytics = {
  registered: number; tested: number; eligible: number; displayed: number; completed: number
  average_seconds: number; average_score: number | null; discovery_yes: number; intention_yes: number
  postponed: number; dismissed: number
  features: { feature: Feature; uses: number; users: number }[]
  improvements: { improvement: string; mentions: number }[]
}

const funnelRows = [
  'visited', 'explored', 'attempted', 'modal', 'started', 'registered', 'resumed', 'meaningful', 'survey',
] as const
type GuestFunnel = Record<typeof funnelRows[number], number>

const featureLabels: Record<Feature, MessageKey> = {
  scholarship_search: 'research_feature_search',
  opportunity_requirements: 'research_feature_details',
  personalized_matching: 'research_feature_matching',
  saved_opportunity: 'research_feature_saved',
  application_roadmap: 'research_feature_roadmap',
  document_checklist: 'research_feature_documents',
  application_assistant: 'research_feature_assistant',
}

export function ResearchAnalytics() {
  const { t, number, percent } = useLocale()
  const [data, setData] = useState<Analytics | null>(null)
  const [failed, setFailed] = useState(false)
  const [guestFunnel, setGuestFunnel] = useState<GuestFunnel | null>(null)
  useEffect(() => {
    let ignore = false
    void supabase!.rpc('research_analytics').then(result => {
      if (ignore) return
      if (result.error) setFailed(true)
      else setData(result.data as Analytics)
    }, () => { if (!ignore) setFailed(true) })
    void supabase!.rpc('research_funnel_analytics').then(result => {
      if (!ignore && !result.error) setGuestFunnel(result.data as GuestFunnel)
    }, () => {})
    return () => { ignore = true }
  }, [])

  const rate = (part: number, total: number) => total ? percent(Math.round(100 * part / total)) : '—'
  const funnel: [MessageKey, number, number | null][] = data ? [
    ['research_registered', data.registered, null],
    ['research_tested', data.tested, data.registered],
    ['research_eligible', data.eligible, data.tested],
    ['research_displayed', data.displayed, data.eligible],
    ['research_completed', data.completed, data.displayed],
  ] : []
  const measures: [MessageKey, string][] = data ? [
    ['research_not_tested', number(data.registered - data.tested)],
    ['research_usage', t('research_duration', { value: number(data.average_seconds / 60, { maximumFractionDigits: 1 }) })],
    ['research_avg_score', data.average_score === null ? '—' : number(data.average_score)],
    ['research_discovery_rate', rate(data.discovery_yes, data.completed)],
    ['research_intention_rate', rate(data.intention_yes, data.completed)],
    ['research_postponed', number(data.postponed)],
    ['research_dismissed', number(data.dismissed)],
  ] : []

  return <section className="research-analytics">
    <div className="page-heading"><h1>{t('research_analytics')}</h1><p>{t('research_analytics_scope')}</p></div>
    {failed && <p role="alert">{t('research_failed')}</p>}
    {!data && !failed && <p role="status">{t('auth_pending')}</p>}
    {guestFunnel && <div className="form-section"><h2>{t('access_funnel_title')}</h2>
      <div className="research-table"><table>
        <thead><tr><th scope="col">{t('research_stage')}</th><th scope="col">{t('research_users')}</th></tr></thead>
        <tbody>{funnelRows.map(key => <tr key={key}><th scope="row">{t(`access_funnel_${key}`)}</th>
          <td>{number(guestFunnel[key])}</td></tr>)}</tbody>
      </table></div>
    </div>}
    {data && <>
      <div className="form-section"><h2>{t('research_funnel')}</h2><div className="research-table"><table>
        <thead><tr>{(['research_stage','research_users','research_stage_rate','research_dropoff'] as const).map(key => <th key={key} scope="col">{t(key)}</th>)}</tr></thead>
        <tbody>{funnel.map(([key, count, previous]) => <tr key={key}><th scope="row">{t(key)}</th><td>{number(count)}</td>
          <td>{previous === null ? '—' : rate(count, previous)}</td><td>{previous === null ? '—' : rate(previous - count, previous)}</td></tr>)}</tbody>
      </table></div></div>
      <dl className="research-metrics">{measures.map(([key, value]) => <div className="panel" key={key}><dt>{t(key)}</dt><dd>{value}</dd></div>)}</dl>
      <div className="form-section"><h2>{t('research_frequency')}</h2>
        {data.features.length ? <div className="research-table"><table>
          <thead><tr><th scope="col">{t('research_feature')}</th><th scope="col">{t('research_uses')}</th><th scope="col">{t('research_users')}</th></tr></thead>
          <tbody>{data.features.map(row => <tr key={row.feature}>
            <th scope="row">{t(featureLabels[row.feature])}</th><td>{number(row.uses)}</td><td>{number(row.users)}</td>
          </tr>)}</tbody>
        </table></div> : <p>{t('research_no_data')}</p>}
      </div>
      <div className="form-section"><h2>{t('research_improvements')}</h2>
        {data.improvements.length ? <ul>{data.improvements.map(row => <li key={row.improvement}>{row.improvement} <span>({number(row.mentions)})</span></li>)}</ul>
          : <p>{t('research_no_data')}</p>}
      </div>
    </>}
  </section>
}
