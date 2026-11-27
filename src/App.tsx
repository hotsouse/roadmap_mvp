import { useEffect, useMemo, useState, useRef } from 'react'
import {
  ArrowRight, BookOpen, CalendarDays, Check, CheckCircle2, ChevronDown, CircleHelp,
  Compass, FileText, Filter, Globe, GraduationCap, LayoutDashboard, LogOut, Menu,
  MessageCircle, Plus, Search, Settings, ShieldCheck, Sparkles, Target, Trash2,
  X, Users
} from 'lucide-react'
import { defaultProfile, matchOpportunity, type StudentProfile, type Opportunity } from './lib/matching'
import { opportunities as seedOpportunities } from './data/opportunities'
import { isLocale, labels, languages, searchLabels, useLocale, type Locale, type MessageKey, type Translate } from './lib/i18n'
import { ResearchBanner, ResearchDialog } from './research/ResearchPanel'
import type { Action, Intent } from './account/intent'
import { getParticipant, setParticipant, writeResearch, type Participant } from './mvp/api'
import { getExposure, useMvpResearch } from './mvp/useMvpResearch'
import { ParticipantModal } from './mvp/ParticipantModal'

type Task = { id: string; title: string; description: string; templateIndex?: number; status: 'Not Started'|'In Progress'|'Completed'; dueDate: string; opportunityId: string; notes: string }
type Saved = { opportunityId: string; savedAt: string }
type UserState = { profile: StudentProfile; saved: Saved[]; tasks: Task[]; viewed: string[]; profileCompleted: boolean; legacyImported: boolean }
const allOpportunities = seedOpportunities
const STORE = 'roadmap-abroad-demo-v1'
const nav = [
  { id: 'dashboard', label: 'label_overview', icon: LayoutDashboard },
  { id: 'explore', label: 'label_explore', icon: Compass },
  { id: 'universities', label: 'access_universities', icon: BookOpen },
  { id: 'matching', label: 'research_feature_matching', icon: Target },
  { id: 'saved', label: 'label_saved', icon: GraduationCap },
  { id: 'roadmap', label: 'label_roadmap', icon: CalendarDays },
  { id: 'documents', label: 'research_feature_documents', icon: FileText },
  { id: 'community', label: 'access_community', icon: Users },
  { id: 'assistant', label: 'label_assistant', icon: MessageCircle },
  { id: 'profile', label: 'label_profile', icon: Settings }
] as const
const blankState: UserState = { profile: defaultProfile, saved: [], tasks: [], viewed: [], profileCompleted: false, legacyImported: false }
function loadState(key: string): UserState {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return blankState
    const parsed = JSON.parse(raw) as Partial<UserState>
    return { ...blankState, ...parsed, profile: { ...defaultProfile, ...parsed.profile } }
  } catch { return blankState }
}
const taskTemplates = [
  ['Verify eligibility and deadline', 'Open the official provider page and confirm citizenship, degree, subject, funding and deadline.'],
  ['Confirm language requirements', 'Check the program’s accepted tests, minimum score and any exemptions.'],
  ['Prepare academic transcripts', 'Request official transcripts and confirm translation or certification requirements.'],
  ['Prepare CV or résumé', 'Tailor an academic or professional CV to the program requirements.'],
  ['Draft motivation letter', 'Write a program-specific motivation letter and check the provider instructions.'],
  ['Request recommendation letters', 'Confirm the number, format and submission method before contacting referees.'],
  ['Prepare language-test evidence', 'Add a valid score report or confirm an accepted alternative.'],
  ['Complete application form', 'Review all entries and required attachments before submitting.']
] as const

const assistantPrompts = {
  deadline: 'assistant_prompt_deadline',
  documents: 'assistant_prompt_documents',
  eligibility: 'assistant_prompt_eligibility',
} as const
type AssistantPreset = keyof typeof assistantPrompts
type AssistantTopic = AssistantPreset | 'general'
const assistantTopics = {
  deadline: 'assistant_topic_deadline',
  documents: 'assistant_topic_documents',
  eligibility: 'assistant_topic_eligibility',
} as const

type TemplateIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7
function taskTemplateIndex(task: Task): TemplateIndex | undefined {
  // Older generated records stored only the English copy and a generated ID.
  const prefix = `${task.opportunityId}-`
  const legacy = task.id.startsWith(prefix) ? /^\d+-([0-7])$/.exec(task.id.slice(prefix.length)) : null
  const candidate = task.templateIndex ?? legacy?.[1]
  if (candidate === undefined) return undefined
  const index = Number(candidate)
  return taskTemplates[index] ? index as TemplateIndex : undefined
}

function taskTitle(t: Translate, task: Task) {
  if (task.id === 'example-completed' && task.title === 'Practice task') return t('access_example_title')
  const index = taskTemplateIndex(task)
  return index !== undefined && task.title === taskTemplates[index][0] ? t(`task_${index}_title`) : task.title
}

function taskDescription(t: Translate, task: Task) {
  const index = taskTemplateIndex(task)
  if (index !== undefined && task.description === taskTemplates[index][1]) return t(`task_${index}_description`)
  return task.id.startsWith('custom-') && task.description === 'User-created task' ? t('task_custom') : task.description
}

function LanguageSelector({ onChange }: { onChange: (locale: Locale) => void }) {
  const { locale, t } = useLocale()
  const currentLanguage = languages.find(language => language.locale === locale)
  return <label className="language-selector">
    <Globe size={16} aria-hidden="true"/>
    <span aria-hidden="true">{currentLanguage?.code}</span>
    <ChevronDown size={13} aria-hidden="true"/>
    <select aria-label={t('language_selector')} value={locale} onChange={event => {
      const value = event.target.value
      if (isLocale(value)) onChange(value)
    }}>
      {languages.map(language => <option key={language.locale} lang={language.locale} value={language.locale}>
        {language.code} — {language.name}
      </option>)}
    </select>
  </label>
}

export default function App() {
  const { setLocale } = useLocale()
  const [participant, updateParticipant] = useState(getParticipant)
  const [resume, setResume] = useState<Intent | null>(null)
  return <Workspace key={participant?.id ?? 'guest'} account={participant} resume={resume}
    selectLocale={setLocale} activate={(value, intent) => {
      setParticipant(value)
      setResume(intent)
      updateParticipant(value)
    }} leave={() => {
      setParticipant(null)
      sessionStorage.removeItem('roadmap-mvp-exposure')
      setResume(null)
      updateParticipant(null)
    }}/>
}

function Workspace({ account, resume, selectLocale, activate, leave }: {
  account: Participant | null; resume: Intent | null;
  selectLocale: (locale: Locale) => void; activate: (value: Participant, intent: Intent) => void; leave: () => void
}) {
  const { t, locale, number, percent, date, list, plural } = useLocale()
  const storeKey = account ? `${STORE}:${account.id}` : null
  const guest = !account
  const toastTimer = useRef<number | undefined>(undefined)
  const [state, setState] = useState<UserState>(() => storeKey ? loadState(storeKey) : blankState)
  const [page, setPage] = useState('dashboard')
  const [legacyState] = useState(() => account && !state.legacyImported && localStorage.getItem(STORE) ? loadState(STORE) : null)
  const [search, setSearch] = useState('')
  const [country, setCountry] = useState('All destinations')
  const [funding, setFunding] = useState('All funding')
  const [degree, setDegree] = useState('All degrees')
  const [selected, setSelected] = useState<string | null>(null)
  const [mobileNav, setMobileNav] = useState(false)
  const [taskText, setTaskText] = useState('')
  const [assistantQuestion, setAssistantQuestion] = useState('')
  const [assistantAnswer, setAssistantAnswer] = useState<AssistantTopic | null>(null)
  const [assistantPreset, setAssistantPreset] = useState<AssistantPreset | null>(null)
  const [profileDraft, setProfileDraft] = useState<StudentProfile>(state.profile)
  const [citizenshipEdited, setCitizenshipEdited] = useState(false)
  const [fieldEdited, setFieldEdited] = useState(false)
  const [residence, setResidence] = useState('Kazakhstan')
  const [residenceEdited, setResidenceEdited] = useState(false)
  const [docChecklist, setDocChecklist] = useState<string[]>([])
  const [toast, setToast] = useState<MessageKey | null>(null)

  const [auth, setAuth] = useState<Intent | null>(null)
  const [showMatches, setShowMatches] = useState(false)
  const [matchAfterProfile, setMatchAfterProfile] = useState(false)
  const lastTrackedSearch = useRef('')
  const resumeStarted = useRef(false)
  const replay = useRef<(intent: Intent) => void>(() => {})
  const researchBlocked = guest || auth !== null || page === 'profile' || page === 'analytics' || selected !== null
  const research = useMvpResearch(account, researchBlocked)
  const { used, reachedBottom } = research

  useEffect(() => { if (storeKey) localStorage.setItem(storeKey, JSON.stringify(state)) }, [state, storeKey])
  useEffect(() => {
    if (!resume || !account || resumeStarted.current) return
    resumeStarted.current = true
    replay.current(resume)
  }, [resume, account])
  useEffect(() => {
    if (researchBlocked || !['dashboard', 'explore', 'matching', 'saved', 'roadmap', 'documents', 'assistant'].includes(page)) return
    const onScroll = () => {
      const element = document.scrollingElement
      if (element && window.scrollY > 48 && element.scrollHeight - window.innerHeight - window.scrollY <= 32) reachedBottom()
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [page, researchBlocked, reachedBottom])
  useEffect(() => {
    if (guest || page !== 'explore' || !search.trim() || lastTrackedSearch.current === search) return
    const timer = window.setTimeout(() => {
      lastTrackedSearch.current = search
      used('scholarship_search')
      recordSearch({ search, country, funding, degree })
    }, 450)
    return () => window.clearTimeout(timer)
  }, [guest, page, search, used])
  useEffect(() => () => window.clearTimeout(toastTimer.current), [])
  const savedIds = new Set(state.saved.map(s => s.opportunityId))
  const matched = useMemo(() => allOpportunities.map(opportunity => !guest && state.profileCompleted
    ? matchOpportunity(state.profile, opportunity, t, list) : { opportunity, met: [], missing: [], notMet: [], reasons: [] }),
    [guest, state.profileCompleted, state.profile, t, list])
  const filtered = useMemo(() => guest ? matched : matched.filter(m => {
    const o = m.opportunity
    const terms = [o.name, o.organization, o.country, ...o.fields]
    const text = terms.flatMap(searchLabels).join(' ').toLocaleLowerCase(locale)
    return text.includes(search.trim().toLocaleLowerCase(locale)) &&
      (country === 'All destinations' || o.country === country) &&
      (funding === 'All funding' || o.funding.includes(funding)) &&
      (degree === 'All degrees' || o.degrees.includes(degree))
  }), [guest, matched, search, country, funding, degree, locale])
  const activeOpportunity = allOpportunities.find(o => o.id === selected) ?? null
  const activeMatch = activeOpportunity ? matched.find(item => item.opportunity.id === activeOpportunity.id) : null
  const completed = state.tasks.filter(t => t.status === 'Completed').length
  const progress = state.tasks.length ? Math.round(completed / state.tasks.length * 100) : 0

  function goToPage(destination: string) {
    if (guest && destination !== 'dashboard') {
      openRegistration(null, { page: destination, selected: null, scroll: 0 })
      setMobileNav(false)
      return
    }
    if (destination === 'profile' && page !== 'profile') {
      setProfileDraft(state.profile)
      setCitizenshipEdited(false)
      setFieldEdited(false)
    }
    setPage(destination)
    setMobileNav(false)
  }
  function notify(message: MessageKey) {
    setToast(message)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 2600)
  }
  function updateProfile<K extends keyof StudentProfile>(key: K, value: StudentProfile[K]) {
    setProfileDraft(prev => ({ ...prev, [key]: value }))
  }
  function saveProfile() {
    if (account) void writeResearch('profile', { participant: account, profile: {
      gpa: profileDraft.gpa, englishScore: profileDraft.englishTest === 'IELTS' ? profileDraft.englishScore : '',
      intendedDegree: profileDraft.intendedDegree, field: profileDraft.field,
      destinations: profileDraft.destinations, funding: profileDraft.funding, intake: profileDraft.intake,
    } }).catch(() => notify('mvp_sync_failed'))
    setState(previous => ({ ...previous, profile: profileDraft, profileCompleted: true }))
    if (matchAfterProfile) {
      setPage('matching')
      setShowMatches(true)
      setMatchAfterProfile(false)
      used('personalized_matching')
    } else setPage('dashboard')
    notify('profile_saved')
  }
  function importBrowserData() {
    if (!legacyState) return
    setState(previous => ({
      ...previous,
      profile: previous.profileCompleted ? previous.profile : legacyState.profile,
      saved: [...previous.saved, ...legacyState.saved.filter(saved => !previous.saved.some(item => item.opportunityId === saved.opportunityId))],
      tasks: [...previous.tasks, ...legacyState.tasks.filter(task => !previous.tasks.some(item => item.id === task.id))],
      viewed: [...new Set([...previous.viewed, ...legacyState.viewed])].slice(0, 5),
      legacyImported: true,
    }))
    if (!state.profileCompleted) {
      setProfileDraft(legacyState.profile)
      setCitizenshipEdited(false)
      setFieldEdited(false)
    }
    notify('research_import_done')
  }
  function openOpportunity(id: string | null, fromMatching = false) {
    if (guest && id) {
      openRegistration(null, { selected: id })
      return
    }
    setSelected(id)
    if (!id) return
    if (guest) return
    used(fromMatching ? 'personalized_matching' : 'opportunity_requirements')
    setState(previous => ({ ...previous, viewed: [id, ...previous.viewed.filter(value => value !== id)].slice(0, 5) }))
  }
  function toggleSave(o: Opportunity) {
    if (!savedIds.has(o.id)) used('saved_opportunity')
    setState(prev => {
      const exists = prev.saved.some(s => s.opportunityId === o.id)
      return { ...prev, saved: exists ? prev.saved.filter(s => s.opportunityId !== o.id) : [...prev.saved, { opportunityId: o.id, savedAt: new Date().toISOString() }] }
    })
    notify(savedIds.has(o.id) ? 'opportunity_removed' : 'opportunity_saved')
  }
  function generateRoadmap(o: Opportunity) {
    setSelected(null)
    const existing = state.tasks.some(t => t.opportunityId === o.id)
    if (existing) { setPage('roadmap'); notify('roadmap_exists'); return }
    used('application_roadmap')
    const tasks: Task[] = taskTemplates.map(([title, description], i) => ({
      id: `${o.id}-${Date.now()}-${i}`, title, description, templateIndex: i,
      status: 'Not Started', dueDate: '', opportunityId: o.id, notes: ''
    }))
    setState(prev => ({ ...prev, saved: prev.saved.some(s => s.opportunityId === o.id) ? prev.saved : [...prev.saved, { opportunityId: o.id, savedAt: new Date().toISOString() }], tasks: [...prev.tasks, ...tasks] }))
    setPage('roadmap'); notify('roadmap_created')
  }
  function patchTask(id: string, patch: Partial<Task>) {
    if (patch.status === 'Completed' && state.tasks.find(task => task.id === id)?.status !== 'Completed') used('application_roadmap')
    setState(prev => ({ ...prev, tasks: prev.tasks.map(t => t.id === id ? { ...t, ...patch } : t) }))
  }
  function addTask(draft = taskText, opportunityId = selected) {
    if (!draft.trim()) return
    setState(prev => ({ ...prev, tasks: [...prev.tasks, { id: `custom-${Date.now()}`, title: draft.trim(), description: 'User-created task', status: 'Not Started', dueDate: '', opportunityId: opportunityId ?? state.saved[0]?.opportunityId ?? '', notes: '' }] }))
    setTaskText(''); notify('task_added')
  }
  function answerAssistant(draft = assistantQuestion, preset = assistantPreset) {
    const question = preset ? t(assistantPrompts[preset]) : draft.trim()
    if (!question) return
    const lower = question.toLocaleLowerCase(locale)
    const topic = preset ?? (/(deadline|when|мерзім|қашан|срок|когда)/u.test(lower) ? 'deadline'
      : /(document|cv|letter|құжат|түйіндеме|хат|документ|резюме|письм)/u.test(lower) ? 'documents'
      : /(match|eligible|eligibility|сәйкес|талап|критери|соответ|подхож)/u.test(lower) ? 'eligibility' : 'general')
    setAssistantAnswer(topic)
    used('application_assistant')
  }

  function openRegistration(action: Action | null, overrides: Partial<Intent> = {}) {
    setAuth({
      action, page, selected, scroll: window.scrollY, search, country, funding, degree, taskText,
      assistantQuestion, assistantPreset, visit: getExposure().id, ...overrides,
    })
  }

  function recordSearch(snapshot: Pick<Intent, 'search' | 'country' | 'funding' | 'degree'>) {
    if (!account) return
    const results = matched.filter(({ opportunity: o }) =>
      [o.name, o.organization, o.country, ...o.fields].flatMap(searchLabels)
        .join(' ').toLocaleLowerCase(locale).includes(snapshot.search.trim().toLocaleLowerCase(locale))
      && (snapshot.country === 'All destinations' || snapshot.country === o.country)
      && (snapshot.funding === 'All funding' || o.funding.includes(snapshot.funding))
      && (snapshot.degree === 'All degrees' || o.degrees.includes(snapshot.degree)))
    void writeResearch('search', { participant: account, id: crypto.randomUUID(), query: snapshot.search,
      filters: { country: snapshot.country, funding: snapshot.funding, degree: snapshot.degree }, results: results.length }).catch(() => {})
  }

  function runAction(action: Action, snapshot?: Intent) {
    switch (action.type) {
      case 'search':
        lastTrackedSearch.current = snapshot?.search ?? search
        used('scholarship_search')
        recordSearch(snapshot ?? { search, country, funding, degree })
        break
      case 'save': {
        const opportunity = allOpportunities.find(value => value.id === action.id)
        if (opportunity && !savedIds.has(opportunity.id)) toggleSave(opportunity)
        else if (!snapshot && opportunity) toggleSave(opportunity)
        break
      }
      case 'roadmap': {
        const opportunity = allOpportunities.find(value => value.id === action.id)
        if (opportunity) generateRoadmap(opportunity)
        break
      }
      case 'document':
        setDocChecklist(previous => action.checked ? [...new Set([...previous, action.name])] : previous.filter(name => name !== action.name))
        used('document_checklist')
        break
      case 'assistant': answerAssistant(snapshot?.assistantQuestion, snapshot ? snapshot.assistantPreset : assistantPreset); break
      case 'add_task': addTask(snapshot?.taskText, snapshot?.selected); break
      case 'complete_example':
        setState(previous => previous.tasks.some(task => task.id === 'example-completed')
          ? previous : { ...previous, tasks: [...previous.tasks, {
              id: 'example-completed', title: 'Practice task', description: '', status: 'Completed',
              dueDate: '', opportunityId: '', notes: '',
            }] })
        break
      case 'matching':
        setSelected(null)
        if (!state.profileCompleted) {
          setMatchAfterProfile(true)
          setPage('profile')
        } else {
          setPage('matching')
          setShowMatches(true)
          used('personalized_matching')
        }
        break
      case 'profile': setPage('profile'); break
    }
  }

  function perform(action: Action, overrides: Partial<Intent> = {}) {
    if (guest) openRegistration(action, overrides)
    else if (action.type === 'search') {
      lastTrackedSearch.current = search
      used('scholarship_search')
      recordSearch({ search, country, funding, degree, ...overrides })
    } else runAction(action)
  }

  replay.current = intent => {
    setPage(nav.some(item => item.id === intent.page) ? intent.page : 'dashboard')
    setSelected(intent.selected)
    setSearch(intent.search)
    setCountry(intent.country)
    setDegree(intent.degree)
    setFunding(intent.funding)
    setTaskText(intent.taskText)
    setAssistantQuestion(intent.assistantQuestion)
    setAssistantPreset(intent.assistantPreset)
    if (intent.action) runAction(intent.action, intent)
    if (!intent.action || !['roadmap', 'matching'].includes(intent.action.type)) {
      requestAnimationFrame(() => window.scrollTo(0, intent.scroll))
    }
  }

  const assistantResponse = assistantAnswer && [
    t("assistant_scope"),
    assistantAnswer !== 'general' ? t(assistantTopics[assistantAnswer]) : '',
    t("assistant_records"),
    ...allOpportunities.map(o => t("assistant_record", {
      name: labels(t, o.name), summary: labels(t, o.summary), url: o.officialUrl, status: labels(t, o.verification)
    }))
  ].filter(Boolean).join('\n\n')
  const countries = ['All destinations', ...Array.from(new Set(allOpportunities.map(o => o.country)))]
  const fundingOptions = ['All funding', 'Full scholarship', 'Partial scholarship', 'Tuition waiver', 'Living expenses']
  const degrees = ['All degrees', "Master's", 'PhD']
  const pageTitle = t(page === 'analytics' ? 'research_analytics' : nav.find(n => n.id === page)?.label ?? 'label_overview')

  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
      <div className="brand"><div className="brand-mark"><Compass size={21}/></div><div><strong>RoadMap</strong><span>ABROAD</span></div><button className="icon-button close-nav" onClick={() => setMobileNav(false)} aria-label={t("close_navigation")}><X size={18}/></button></div>
      <div className="workspace-label">{t("your_workspace")}</div>
      <nav>{nav.map(item => <button key={item.id} className={`nav-item ${page === item.id ? 'active' : ''}`} onClick={() => goToPage(item.id)}><item.icon size={18}/><span>{t(item.label)}</span>{item.id === 'saved' && state.saved.length > 0 && <em>{number(state.saved.length)}</em>}</button>)}</nav>
      <div className="sidebar-bottom">
        <div className="trust-card"><div className="trust-icon"><ShieldCheck size={18}/></div><strong>{t("plan_with_clarity")}</strong><p>{t("every_requirement_should_lead_back_to_an")}</p><button onClick={() => goToPage('assistant')}>{t("ask_the_assistant")} <ArrowRight size={14}/></button></div>
        <div className="profile-mini"><div className="avatar">{'R'}</div><div className="profile-mini-text"><strong>{t(guest ? "access_guest" : "mvp_participant")}</strong><span>{t(guest ? "access_public_preview" : "mvp_device_only")}</span></div><button className="icon-button" aria-label={t("settings")} onClick={() => goToPage('profile')}><Settings size={17}/></button></div>
      </div>
    </aside>
    {mobileNav && <div className="scrim" onClick={() => setMobileNav(false)} />}
    <main className="main-area">
      <div className="sticky-shell"><header className="topbar"><button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label={t("open_navigation")} aria-expanded={mobileNav}><Menu size={20}/></button><div className="breadcrumbs">{t("workspace")} <span>/</span> <strong>{pageTitle}</strong></div><div className="topbar-actions"><LanguageSelector onChange={selectLocale}/>{guest
        ? <button className="button button-primary button-small" onClick={() => openRegistration(null)}>{t('mvp_register')}</button>
        : <button className="button button-ghost button-small" onClick={leave}><LogOut size={15}/> {t('mvp_leave')}</button>}
      </div></header>
      {!research.submitted && <ResearchBanner request={research.requestSurvey}/>}
      </div>
      <div className="content">
        {page === 'dashboard' && <Dashboard guest={guest} state={state} matched={matched} tasks={state.tasks} progress={progress} setPage={goToPage} setSelected={id => openOpportunity(id, !guest && state.profileCompleted)} generateRoadmap={generateRoadmap} />}
        {page === 'explore' && <section>
          <PageHeading eyebrow={t("discover_your_options")} title={t("find_your_next_opportunity")} description={t("explore_starting_points_compare_recorded_criteria_and")}/>
          {guest && <p className="guest-note">{t('access_search_preview')}</p>}
          <form className="filter-bar" onSubmit={event => {
            event.preventDefault()
            perform({ type: 'search' })
          }}><div className="search-box"><Search size={17}/><input placeholder={t("search_scholarships_countries_fields")} value={search} maxLength={180} aria-label={t("search_scholarships_countries_fields")} onChange={e => setSearch(e.target.value)}/>{search && <button type="button" className="icon-button" onClick={() => setSearch('')} aria-label={t("clear_search")}><X size={15}/></button>}</div><div className="select-wrap"><Filter size={15}/><select value={country} onChange={e => { setCountry(e.target.value); perform({ type: 'search' }, { country: e.target.value }) }} aria-label={t("filter_destination")}>{countries.map(c => <option key={c} value={c}>{labels(t, c)}</option>)}</select><ChevronDown size={14}/></div><div className="select-wrap"><select value={degree} onChange={e => { setDegree(e.target.value); perform({ type: 'search' }, { degree: e.target.value }) }} aria-label={t("filter_degree")}>{degrees.map(c => <option key={c} value={c}>{labels(t, c)}</option>)}</select><ChevronDown size={14}/></div><div className="select-wrap"><select value={funding} onChange={e => { setFunding(e.target.value); perform({ type: 'search' }, { funding: e.target.value }) }} aria-label={t("filter_funding")}>{fundingOptions.map(c => <option key={c} value={c}>{labels(t, c)}</option>)}</select><ChevronDown size={14}/></div><button type="submit" className="button button-primary">{t("access_search")}</button></form>
          <div className="results-line"><span>{plural('demo_results', filtered.length)}</span><span><ShieldCheck size={14}/> {t("demo_records_verify_before_applying")}</span></div>
          <div className="opportunity-grid">{filtered.map(m => <OpportunityCard showMatches={!guest && state.profileCompleted} key={m.opportunity.id} match={m} saved={savedIds.has(m.opportunity.id)} onOpen={() => openOpportunity(m.opportunity.id)} onSave={() => perform({ type: 'save', id: m.opportunity.id })} onRoadmap={() => perform({ type: 'roadmap', id: m.opportunity.id })} />)}</div>
          {filtered.length === 0 && <EmptyState icon={<Search/>} title={t("no_matches_found")} body={t("try_clearing_a_filter_or_using_a")} action={t("clear_filters")} onClick={() => {setSearch('');setCountry('All destinations');setDegree('All degrees');setFunding('All funding')}}/>}
        </section>}
        {page === 'universities' && <FeaturePreview icon={<BookOpen/>} title={t('access_universities')}
          description={t('access_universities_preview')} action={t('explore_scholarships')} onClick={() => goToPage('explore')}/>}
        {page === 'community' && <FeaturePreview icon={<Users/>} title={t('access_community')}
          description={t('access_community_preview')} action={t('view_roadmap')} onClick={() => goToPage('roadmap')}/>}
        {page === 'matching' && <section>
          <PageHeading eyebrow={t('personalize_your_search')} title={t('research_feature_matching')} description={t('access_matching_desc')}/>
          {showMatches && !guest && state.profileCompleted ? <div className="opportunity-grid">
            {[...matched].sort((a, b) => a.notMet.length - b.notMet.length || b.met.length - a.met.length).map(m =>
              <OpportunityCard showMatches key={m.opportunity.id} match={m} saved={savedIds.has(m.opportunity.id)}
                onOpen={() => openOpportunity(m.opportunity.id, true)}
                onSave={() => perform({ type: 'save', id: m.opportunity.id })}
                onRoadmap={() => perform({ type: 'roadmap', id: m.opportunity.id })}/>)}
          </div> : <EmptyState icon={<Target/>} title={t('access_matching_ready')} body={t('access_matching_desc')}
            action={t('access_generate_matches')} onClick={() => perform({ type: 'matching' })}/>}
        </section>}
        {page === 'saved' && <section><PageHeading eyebrow={t("shortlist_eyebrow")} title={t("saved_opportunities")} description={t("keep_promising_options_in_one_place_save")}/><div className="opportunity-grid">{matched.filter(m => savedIds.has(m.opportunity.id)).map(m => <OpportunityCard showMatches={!guest && state.profileCompleted} key={m.opportunity.id} match={m} saved onOpen={() => openOpportunity(m.opportunity.id)} onSave={() => perform({ type: 'save', id: m.opportunity.id })} onRoadmap={() => perform({ type: 'roadmap', id: m.opportunity.id })}/>)}</div>{state.saved.length === 0 && <EmptyState icon={<GraduationCap/>} title={t("your_shortlist_starts_here")} body={t("save_opportunities_that_fit_your_goals_then")} action={t("explore_opportunities")} onClick={() => goToPage('explore')}/>}</section>}
        {page === 'roadmap' && <section><PageHeading eyebrow={t("from_intention_to_action")} title={t("your_application_roadmap")} description={t("tasks_are_planning_prompts_add_dates_only")}/>{!guest && <div className="roadmap-summary"><div className="progress-ring" style={{'--progress': `${progress}%`} as React.CSSProperties}><div><strong>{percent(progress)}</strong><span>{t("complete")}</span></div></div><div className="roadmap-summary-copy"><h3>{t("roadmap_completed_count", { done: number(completed), total: number(state.tasks.length) })}</h3><p>{t("track_each_step_across_your_saved_opportunities")}</p><div className="progress-track"><span style={{width:`${progress}%`}}/></div></div><div className="summary-stat"><span>{t("open_tasks")}</span><strong>{number(state.tasks.length - completed)}</strong></div></div>}
          <div className="add-task"><Plus size={18}/><input placeholder={t("add_a_personal_task_e_g_ask")} value={taskText} maxLength={180} onChange={e => setTaskText(e.target.value)} onKeyDown={e => e.key === 'Enter' && taskText.trim() && perform({ type: 'add_task' })}/><button className="button button-primary" onClick={() => { if (taskText.trim()) perform({ type: 'add_task' }) }}>{t("add_task")}</button></div>
          {guest && <div className="panel guest-example"><strong>{t('access_roadmap_example')}</strong>
            <p>{t('access_example_title')}</p>
            <button className="button button-ghost" onClick={() => perform({ type: 'complete_example' })}>{t('access_try_example')}</button>
          </div>}
          {state.tasks.length ? <div className="task-list">{state.tasks.map(task => { const o = allOpportunities.find(x => x.id === task.opportunityId); return <article className={`task-row ${task.status === 'Completed' ? 'task-done' : ''}`} key={task.id}><button className={`task-check ${task.status === 'Completed' ? 'checked' : ''}`} onClick={() => patchTask(task.id,{status:task.status === 'Completed' ? 'Not Started' : 'Completed'})} aria-label={t("toggle_task_completion")}>{task.status === 'Completed' && <Check size={15}/>}</button><div className="task-main"><textarea className="task-title-input" rows={1} value={taskTitle(t, task)} onChange={e => patchTask(task.id,{title:e.target.value})} aria-label={t("task_title")}/><p>{taskDescription(t, task)}</p><span className="task-opportunity">{o ? labels(t, o.name) : t("personal_task")}</span></div><div className="task-controls"><label>{t("due_date")}<input type="date" value={task.dueDate} onChange={e => patchTask(task.id,{dueDate:e.target.value})}/>{task.dueDate && <time dateTime={task.dueDate}>{date(task.dueDate)}</time>}</label><label>{t("status")}<select value={task.status} onChange={e => patchTask(task.id,{status:e.target.value as Task['status']})}><option value="Not Started">{labels(t, 'Not Started')}</option><option value="In Progress">{labels(t, 'In Progress')}</option><option value="Completed">{labels(t, 'Completed')}</option></select></label><button className="icon-button danger-hover" onClick={() => setState(p => ({...p,tasks:p.tasks.filter(t => t.id !== task.id)}))} aria-label={t("delete_task")}><Trash2 size={16}/></button></div></article>})}</div> : <EmptyState icon={<CalendarDays/>} title={t("no_roadmap_yet")} body={t("open_a_saved_opportunity_and_generate_a")} action={t("explore_scholarships")} onClick={() => goToPage('explore')}/>}</section>}
        {page === 'documents' && <section><PageHeading eyebrow={t("application_toolkit")} title={t("document_organizer")} description={t("a_checklist_to_help_you_prepare_secure")}/><div className="storage-notice"><ShieldCheck size={19}/><div><strong>{t("private_storage_is_not_configured")}</strong><p>{t("this_mvp_does_not_upload_or_store")}</p></div><span className="status status-warning">{t("checklist_mode")}</span></div><div className="document-grid">{[['CV / résumé','A current academic or professional CV'],['Academic transcripts','Official grades and certified translations if required'],['Motivation letter','A tailored statement for each program'],['Language certificate','IELTS, TOEFL or an accepted alternative'],['Recommendation letters','Referee details and provider instructions'],['Passport / ID','Check validity and official upload requirements'],['Portfolio / research proposal','Only if required by the specific program'],['Application form','Final review before submission']].map(([name,desc]) => <label className={`document-card ${docChecklist.includes(name) ? 'document-ready' : ''}`} key={name}><input type="checkbox" checked={docChecklist.includes(name)} onChange={e => perform({ type: 'document', name, checked: e.target.checked })}/><div className="document-icon"><FileText size={20}/></div><div><strong>{labels(t, name)}</strong><p>{labels(t, desc)}</p><span>{docChecklist.includes(name) ? t("marked_as_prepared") : t(guest ? 'access_public_preview' : 'not_marked_yet')}</span></div>{docChecklist.includes(name) && <CheckCircle2 className="document-check" size={18}/>}</label>)}</div><p className="fine-print">{t("these_are_common_planning_categories_not_a")}</p></section>}
        {page === 'assistant' && <section><PageHeading eyebrow={t("your_planning_copilot")} title={t("scholarship_assistant")} description={t("this_fallback_assistant_uses_the_demo_records")}/><div className="assistant-layout"><div className="assistant-main"><div className="assistant-head"><div className="assistant-avatar"><Sparkles size={20}/></div><div><strong>{t("roadmap_guide")}</strong><span><span className="online-dot"/> {t("record_grounded_fallback")}</span></div></div><div className="assistant-intro"><h3>{t("what_can_i_help_you_plan")}</h3><p>{t("ask_about_recorded_opportunity_data_deadlines_eligibility")}</p><div className="prompt-chips">{(Object.keys(assistantPrompts) as AssistantPreset[]).map(topic => <button key={topic} onClick={() => setAssistantPreset(topic)}>{t(assistantPrompts[topic])}<ArrowRight size={13}/></button>)}</div></div><div className="assistant-answer">{assistantResponse ? <pre>{assistantResponse}</pre> : <div className="answer-placeholder"><MessageCircle size={22}/><span>{t("your_answer_will_appear_here_with_links")}</span></div>}</div><div className="assistant-input"><textarea value={assistantPreset ? t(assistantPrompts[assistantPreset]) : assistantQuestion} maxLength={1000} onChange={e => { setAssistantPreset(null); setAssistantQuestion(e.target.value) }} placeholder={t("ask_a_question_about_your_application")} rows={2} onKeyDown={e => {if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();if (assistantPreset || assistantQuestion.trim()) perform({ type: 'assistant' })}}}/><button className="button button-primary" onClick={() => { if (assistantPreset || assistantQuestion.trim()) perform({ type: 'assistant' }) }}>{t("ask")} <ArrowRight size={15}/></button></div><p className="fine-print">{t("ai_api_is_not_configured_no_ai")}</p></div><aside className="assistant-side"><h3>{t("useful_starting_points")}</h3>{allOpportunities.map(o => <a key={o.id} href={o.officialUrl} target="_blank" rel="noreferrer"><div className="link-icon"><BookOpen size={17}/></div><div><strong>{labels(t, o.country)}</strong><span>{o.officialUrl.replace('https://','')}</span></div><ArrowRight size={15}/></a>)}</aside></div></section>}
        {page === 'profile' && guest && <FeaturePreview icon={<Settings/>} title={t('your_academic_profile')}
          description={t('access_profile_preview')} action={t('complete_my_profile')} onClick={() => perform({ type: 'profile' })}/>}
        {page === 'profile' && !guest && <section>{legacyState && !state.legacyImported && <section className="form-section">
          <h3>{t('research_import_title')}</h3><p>{t('research_import_body')}</p>
          <button className="button button-ghost" onClick={importBrowserData}>{t('research_import_label')}</button>
        </section>}<PageHeading eyebrow={t("personalize_your_search")} title={t("your_academic_profile")} description={t(state.profileCompleted ? "your_profile_powers_explainable_matching_update_it" : "access_profile_preview")}/><form className="profile-form" onSubmit={e => {e.preventDefault();saveProfile()}}><div className="form-section"><h3>{t("study_goals")}</h3><div className="form-grid"><Field label={t("citizenship")}><input value={citizenshipEdited ? profileDraft.citizenship : labels(t, profileDraft.citizenship)} onChange={e=>{ setCitizenshipEdited(true); updateProfile('citizenship',e.target.value) }} placeholder={t("e_g_kazakhstan")}/></Field><Field label={t("country_of_residence")}><input value={residenceEdited ? residence : labels(t, residence)} onChange={e => { setResidence(e.target.value); setResidenceEdited(true) }} placeholder={t("country_of_residence")}/></Field><Field label={t("current_degree")}><select value={profileDraft.currentDegree} onChange={e=>updateProfile('currentDegree',e.target.value)}><option value="High school">{labels(t, 'High school')}</option><option value="Bachelor's">{labels(t, "Bachelor's")}</option><option value="Master's">{labels(t, "Master's")}</option><option value="PhD">{labels(t, 'PhD')}</option></select></Field><Field label={t("intended_degree")}><select value={profileDraft.intendedDegree} onChange={e=>updateProfile('intendedDegree',e.target.value)}><option value="Bachelor's">{labels(t, "Bachelor's")}</option><option value="Master's">{labels(t, "Master's")}</option><option value="PhD">{labels(t, 'PhD')}</option></select></Field><Field label={t("field_of_study")}><input value={fieldEdited ? profileDraft.field : labels(t, profileDraft.field)} onChange={e=>{ setFieldEdited(true); updateProfile('field',e.target.value) }} placeholder={t("e_g_software_engineering")}/></Field><Field label={t("intake_year")}><select value={profileDraft.intake} onChange={e=>updateProfile('intake',e.target.value)}><option value="2026">{number(2026, { useGrouping: false })}</option><option value="2027">{number(2027, { useGrouping: false })}</option><option value="2028">{number(2028, { useGrouping: false })}</option><option value="2029">{number(2029, { useGrouping: false })}</option></select></Field><Field label="GPA"><input value={profileDraft.gpa} onChange={e=>updateProfile('gpa',e.target.value)} placeholder={t("e_g_3_6")}/></Field><Field label={t("gpa_scale")}><select value={profileDraft.gpaScale} onChange={e=>updateProfile('gpaScale',e.target.value)}><option value="4.0">{number(4, { minimumFractionDigits: 1 })}</option><option value="5.0">{number(5, { minimumFractionDigits: 1 })}</option><option value="100">{number(100, { useGrouping: false })}</option><option value="Other / unknown">{labels(t, 'Other / unknown')}</option></select></Field></div></div><div className="form-section"><h3>{t("destinations_and_language")}</h3><div className="form-grid"><Field label={t("preferred_destinations")}><div className="checkbox-group">{['Germany','South Korea','United States','United Kingdom','Canada','Japan','Multiple countries'].map(c=><label key={c}><input type="checkbox" checked={profileDraft.destinations.includes(c)} onChange={e=>updateProfile('destinations',e.target.checked?[...profileDraft.destinations,c]:profileDraft.destinations.filter(x=>x!==c))}/>{labels(t, c)}</label>)}</div></Field><Field label={t("instruction_language")}><select value={profileDraft.language} onChange={e=>updateProfile('language',e.target.value)}><option value="English">{labels(t, 'English')}</option><option value="German">{labels(t, 'German')}</option><option value="Korean">{labels(t, 'Korean')}</option><option value="Japanese">{labels(t, 'Japanese')}</option><option value="Other">{labels(t, 'Other')}</option></select></Field><Field label={t("english_qualification")}><select value={profileDraft.englishTest} onChange={e=>updateProfile('englishTest',e.target.value)}><option value="IELTS">{labels(t, 'IELTS')}</option><option value="TOEFL">{labels(t, 'TOEFL')}</option><option value="Other">{labels(t, 'Other')}</option><option value="Not taken">{labels(t, 'Not taken')}</option></select></Field><Field label={t("score_optional")}><input value={profileDraft.englishScore} onChange={e=>updateProfile('englishScore',e.target.value)} placeholder={t("e_g_7_0")}/></Field></div></div><div className="form-section"><h3>{t("funding_preferences")}</h3><div className="checkbox-group funding-checks">{['Full scholarship','Partial scholarship','Tuition waiver','Living expenses','Self-funded'].map(c=><label key={c}><input type="checkbox" checked={profileDraft.funding.includes(c)} onChange={e=>updateProfile('funding',e.target.checked?[...profileDraft.funding,c]:profileDraft.funding.filter(x=>x!==c))}/>{labels(t, c)}</label>)}</div></div><div className="form-actions"><span>{t("your_profile_is_saved_in_this_browser")}</span><button className="button button-primary" type="submit">{t("save_profile")} <Check size={16}/></button></div></form></section>}
      </div>
      {research.dialog && <ResearchDialog participant={!guest} rewardContact={research.rewardContact}
        thanks={research.dialog === 'thanks'} close={research.closeSurvey} submit={research.submit} finish={research.dismissThanks}/>}
      <footer className="footer">{guest && <details className="guest-privacy"><summary>{t("access_terms_title")}</summary><p>{t("mvp_privacy")}</p></details>}<span>{t("2026_roadmap_abroad")}</span><span><ShieldCheck size={14}/> {t("scholarship_details_must_be_confirmed_with_official")}</span></footer>
    </main>
    {activeOpportunity && activeMatch && <div className="modal-backdrop" onClick={() => setSelected(null)}><section className="detail-modal" onClick={e => e.stopPropagation()}><div className="modal-top"><span className="eyebrow">{t("opportunity_details")}</span><div className="modal-tools"><LanguageSelector onChange={selectLocale}/><button className="icon-button" onClick={() => setSelected(null)} aria-label={t("close_details")}><X size={19}/></button></div></div><div className="detail-hero"><div className="university-mark"><GraduationCap size={25}/></div><div><span className="country-label">{labels(t, activeOpportunity.country)}</span><h2>{labels(t, activeOpportunity.name)}</h2><p>{labels(t, activeOpportunity.organization)}</p></div></div><div className="status-row"><span className="status status-warning"><CircleHelp size={13}/> {labels(t, activeOpportunity.verification)}</span><span className="deadline-label"><CalendarDays size={14}/> {activeOpportunity.deadline ? date(activeOpportunity.deadline) : t("deadline_not_verified")}</span></div>{locale !== 'en' && <p className="section-caption">{t("translated_summary")}</p>}<p className="detail-summary">{labels(t, activeOpportunity.summary)}</p><div className="detail-facts"><div><span>{t("degree_level")}</span><strong>{list(activeOpportunity.degrees.map(value => labels(t, value)))}</strong></div><div><span>{t("instruction_language")}</span><strong>{labels(t, activeOpportunity.language)}</strong></div><div><span>{t("funding_categories")}</span><strong>{list(activeOpportunity.funding.map(value => labels(t, value)))}</strong></div><div><span>{t("language_requirement")}</span><strong>{labels(t, activeOpportunity.languageRequirement)}</strong></div></div>{!guest && state.profileCompleted ? <div className="eligibility-panel"><h3><Target size={17}/> {t("your_eligibility_checklist")}</h3><p className="section-caption">{t("rule_based_comparison_against_recorded_fields_not")}</p>{activeMatch.met.length > 0 && <div className="criteria-group"><strong className="criteria-good"><CheckCircle2 size={15}/> {t("recorded_count", { count: number(activeMatch.met.length) })}</strong>{activeMatch.met.map(x=><p key={x}>{x}</p>)}</div>}{activeMatch.notMet.length > 0 && <div className="criteria-group"><strong className="criteria-bad"><X size={15}/> {t("mismatch_count", { count: number(activeMatch.notMet.length) })}</strong>{activeMatch.notMet.map(x=><p key={x}>{x}</p>)}</div>}<div className="criteria-group"><strong className="criteria-pending"><CircleHelp size={15}/> {t("unverified_count", { count: number(activeMatch.missing.length) })}</strong>{activeMatch.missing.map(x=><p key={x}>{x}</p>)}</div></div> : <div className="eligibility-panel">
        <p>{t('access_matching_desc')}</p><button className="button button-ghost" onClick={() => {
          if (!guest) setSelected(null)
          perform({ type: 'matching' })
        }}>{t('access_generate_matches')}</button>
      </div>}<div className="detail-docs"><h3>{t("documents_to_investigate")}</h3><div className="tag-list">{activeOpportunity.documents.map(d=><span key={d}>{labels(t, d)}</span>)}</div><p>{t("these_are_preliminary_planning_items_confirm_the")}</p></div><div className="official-source"><ShieldCheck size={19}/><div><strong>{t("official_starting_point")}</strong><a href={activeOpportunity.officialUrl} target="_blank" rel="noreferrer">{activeOpportunity.officialUrl}</a><span>{t('source_status', {
  date: activeOpportunity.lastChecked ? date(activeOpportunity.lastChecked) : t('not_recorded'),
  status: labels(t, activeOpportunity.verification)
})}</span></div></div><div className="modal-actions"><button className="button button-ghost" onClick={() => perform({ type: 'save', id: activeOpportunity.id })}>{savedIds.has(activeOpportunity.id) ? <Check size={16}/> : <Plus size={16}/>} {savedIds.has(activeOpportunity.id) ? t("saved") : t("save_opportunity")}</button><button className="button button-primary" onClick={() => perform({ type: 'roadmap', id: activeOpportunity.id })}>{t("generate_roadmap")} <ArrowRight size={16}/></button></div></section></div>}
    {guest && auth && <ParticipantModal close={() => setAuth(null)} done={participant => activate(participant, auth)}
      session={auth.visit} language={<LanguageSelector onChange={selectLocale}/>}/>}
    {toast && <div className="toast" role="status"><CheckCircle2 size={17}/>{t(toast)}</div>}
  </div>
}

function FeaturePreview({ icon, title, description, action, onClick }: {
  icon: React.ReactNode; title: string; description: string; action: string; onClick: () => void
}) {
  const { t } = useLocale()
  return <section>
    <PageHeading eyebrow={t('access_public_preview')} title={title} description={description}/>
    <EmptyState icon={icon} title={title} body={description} action={action} onClick={onClick}/>
  </section>
}

function PageHeading({eyebrow,title,description}:{eyebrow:string,title:string,description:string}) {
  return <div className="page-heading"><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>
}
function Field({label,children}:{label:string,children:React.ReactNode}) { return <label className="field"><span>{label}</span>{children}</label> }
function EmptyState({icon,title,body,action,onClick}:{icon:React.ReactNode,title:string,body:string,action:string,onClick:()=>void}) {
  return <div className="empty-state"><div className="empty-icon">{icon}</div><h3>{title}</h3><p>{body}</p><button className="button button-primary" onClick={onClick}>{action} <ArrowRight size={15}/></button></div>
}
function OpportunityCard({showMatches,match,saved,onOpen,onSave,onRoadmap}:{showMatches:boolean;match:ReturnType<typeof matchOpportunity>,saved:boolean,onOpen:()=>void,onSave:()=>void,onRoadmap:()=>void}) {
  const { t, date, list, plural } = useLocale()
  const o = match.opportunity
  return <article className="opportunity-card"><div className="card-topline"><div className="university-mark"><GraduationCap size={21}/></div><span className="status status-warning"><span className="status-dot"/> {labels(t, o.verification)}</span></div><span className="country-label">{labels(t, o.country)} · {list(o.degrees.map(value => labels(t, value)))}</span><h3>{labels(t, o.name)}</h3><p className="organization">{labels(t, o.organization)}</p><p className="card-description">{labels(t, o.summary)}</p><div className="funding-tags">{o.funding.slice(0,3).map(f=><span key={f}>{labels(t, f)}</span>)}</div><div className="card-meta"><span><CalendarDays size={14}/>{o.deadline ? date(o.deadline) : t("deadline_not_verified")}</span>{showMatches && <span><ShieldCheck size={14}/>{plural('recorded_matches', match.met.length)}</span>}</div><div className="card-actions"><button className="button button-ghost" onClick={onOpen}>{t("view_details")} <ArrowRight size={14}/></button><button className={`save-button ${saved?'saved':''}`} onClick={onSave} aria-label={saved ? t("remove_saved_opportunity") : t("save_opportunity")}>{saved ? <Check size={17}/> : <Plus size={17}/>}</button></div><button className="roadmap-link" onClick={onRoadmap}>{t("create_application_roadmap")} <ArrowRight size={14}/></button></article>
}
function Dashboard({guest,state,matched,tasks,progress,setPage,setSelected,generateRoadmap}:{guest:boolean;state:UserState,matched:ReturnType<typeof matchOpportunity>[],tasks:Task[],progress:number,setPage:(p:string)=>void,setSelected:(id:string|null)=>void,generateRoadmap:(o:Opportunity)=>void}) {
  const { t, number, percent, date, list, plural } = useLocale()
  const saved = state.saved.map(s => matched.find(m => m.opportunity.id === s.opportunityId)).filter(Boolean) as ReturnType<typeof matchOpportunity>[]
  const recommended = [...matched].sort((a, b) =>
    a.notMet.length - b.notMet.length || b.met.length - a.met.length
  ).slice(0, 3)
  const nextTasks = tasks.filter(t=>t.status!=='Completed').slice(0,3)
  return <section><div className="welcome-banner"><div className="welcome-copy"><span className="eyebrow"><Sparkles size={13}/> {t("your_next_chapter_starts_here")}</span><h1>{t("your_future_is_global")}<br/><span>{t("lets_map_the_way")}</span></h1><p>{t("find_funded_study_opportunities_and_turn_a")}</p><div className="welcome-actions"><button className="button button-primary" onClick={()=>setPage('explore')}>{t("explore_scholarships")} <ArrowRight size={16}/></button><button className="button button-ghost" onClick={()=>setPage('profile')}>{t("complete_my_profile")}</button></div></div><div className="welcome-art"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="globe"><div className="globe-longitude"/><div className="globe-latitude"/><Compass size={48}/></div><div className="float-card float-card-top"><span className="float-icon"><Target size={15}/></span><div><strong>{t("personalized")}</strong><span>{t("eligibility_checklist")}</span></div></div><div className="float-card float-card-bottom"><span className="float-icon cyan"><CalendarDays size={15}/></span><div><strong>{t("one_step_at_a_time")}</strong><span>{t("your_roadmap")}</span></div></div></div></div>
    {guest ? <div className="dashboard-metrics guest-feature-grid">{([
      ['matching', 'research_feature_matching', Target], ['saved', 'label_saved', GraduationCap],
      ['roadmap', 'label_roadmap', CalendarDays], ['documents', 'research_feature_documents', FileText],
    ] as const).map(([id, label, Icon]) => <button className="metric-card guest-feature" key={id} onClick={() => setPage(id)}><Icon size={19}/><strong>{t(label)}</strong><span>{t('access_public_preview')}</span></button>)}</div> : <div className="dashboard-metrics"><Metric icon={<GraduationCap/>} label={t("saved_opportunities")} value={number(state.saved.length, { minimumIntegerDigits: 2 })} note={t("your_shortlist")} tone="purple"/><Metric icon={<CheckCircle2/>} label={t("tasks_completed")} value={`${number(tasks.filter(t=>t.status==='Completed').length)}/${number(tasks.length)}`} note={t("keep_moving_forward")} tone="cyan"/><Metric icon={<CalendarDays/>} label={t("deadlines_confirmed")} value={number(matched.filter(m=>m.opportunity.deadline && m.opportunity.verification==='Verified').length, { minimumIntegerDigits: 2 })} note={t("officially_verified_only")} tone="blue"/><Metric icon={<FileText/>} label={t("profile_completeness")} value={percent(profileCompleteness(state.profile))} note={t("based_on_key_fields")} tone="orange"/></div>}
    <div className="section-header"><div><span className="eyebrow">{t("a_good_place_to_start")}</span><h2>{t(guest || !state.profileCompleted ? "access_public_opportunities" : "recommended_starting_points")}</h2><p>{t(guest || !state.profileCompleted ? "access_public_opportunities_desc" : "suggestions_based_on_your_profile_fields_not")}</p></div><button className="text-button" onClick={()=>setPage('explore')}>{t("view_all")} <ArrowRight size={15}/></button></div>
    <div className="recommendation-grid">{recommended.map(m=><div className="recommendation-card" key={m.opportunity.id}><div className="recommendation-icon"><GraduationCap size={20}/></div><div className="recommendation-body"><span>{labels(t, m.opportunity.country)}</span><h3>{labels(t, m.opportunity.name)}</h3><p>{list(m.opportunity.funding.slice(0, 2).map(value => labels(t, value)))}</p>{m.reasons[0] && <p>{m.reasons[0]}</p>}<div className="recommendation-bottom"><span><CircleHelp size={13}/> {t("needs_verification")}</span><button onClick={()=>setSelected(m.opportunity.id)}>{t("review")} <ArrowRight size={14}/></button></div></div></div>)}</div>
    <div className="lower-grid"><div className="panel"><div className="panel-heading"><div><h3>{t("application_progress")}</h3><p>{t("your_tasks_in_one_view")}</p></div><button className="text-button" onClick={()=>setPage('roadmap')}>{t("view_roadmap")} <ArrowRight size={14}/></button></div>{!guest && <div className="progress-panel"><div className="progress-track"><span style={{width:`${progress}%`}}/></div><div className="progress-labels"><strong>{t("progress_complete", { progress: percent(progress) })}</strong><span>{plural('tasks_remaining', tasks.filter(t => t.status !== 'Completed').length)}</span></div></div>}{nextTasks.length ? nextTasks.map(task=><div className="mini-task" key={task.id}><span className="mini-task-dot"/><div><strong>{taskTitle(t, task)}</strong><span>{task.dueDate ? date(task.dueDate) : t("no_due_date_set")} · {labels(t, task.status)}</span></div><ArrowRight size={14}/></div>) : <div className="panel-empty"><CalendarDays size={21}/><p>{t("no_active_tasks_yet_generate_a_roadmap")}</p><button className="text-button" onClick={()=>setPage('explore')}>{t("explore_opportunities")} <ArrowRight size={14}/></button></div>}</div>
      <div className="panel saved-panel"><div className="panel-heading"><div><h3>{t("your_shortlist")}</h3><p>{t("opportunities_youre_tracking")}</p></div><button className="text-button" onClick={()=>setPage('saved')}>{t("see_all")} <ArrowRight size={14}/></button></div>{saved.length ? saved.slice(0,3).map(m=><div className="saved-mini" key={m.opportunity.id}><div className="saved-mini-icon"><GraduationCap size={17}/></div><div><strong>{labels(t, m.opportunity.name)}</strong><span>{labels(t, m.opportunity.country)} · {labels(t, m.opportunity.verification)}</span></div><button className="icon-button" onClick={()=>setSelected(m.opportunity.id)} aria-label={t("view_opportunity")}><ArrowRight size={15}/></button></div>) : <div className="panel-empty"><GraduationCap size={22}/><p>{t("save_promising_options_to_compare_them_here")}</p><button className="text-button" onClick={()=>setPage('explore')}>{t("explore_scholarships")} <ArrowRight size={14}/></button></div>}<div className="source-reminder"><ShieldCheck size={17}/><span>{t("always_verify_funding_coverage_and_deadlines_on")}</span></div></div></div>
    <div className="disclaimer-strip"><ShieldCheck size={17}/><p><strong>{t("trust_over_guesswork")}</strong> {t("this_mvp_contains_clearly_labeled_demo_records")}</p><button onClick={()=>setPage('assistant')}>{t("learn_more")} <ArrowRight size={14}/></button></div>
  </section>
}
function Metric({icon,label,value,note,tone}:{icon:React.ReactNode,label:string,value:string,note:string,tone:string}) {return <div className="metric-card"><div className={`metric-icon ${tone}`}>{icon}</div><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><span className="metric-note">{note}</span></div>}
function profileCompleteness(p:StudentProfile) {
  const fields = [p.citizenship,p.currentDegree,p.intendedDegree,p.field,p.destinations.length ? 'yes' : '',p.language,p.gpa,p.englishTest,p.funding.length ? 'yes' : '',p.intake]
  return Math.round(fields.filter(x=>String(x).trim()).length/fields.length*100)
}
