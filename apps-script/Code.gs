const TABS = {
  Users: ['participant_id','full_name','email','registered_at','language','acquisition_source','research_consent','request_id'],
  Profiles: ['participant_id','gpa','ielts_score','intended_degree','field_of_study','preferred_countries','funding_preference','target_intake','updated_at'],
  Activity: ['event_id','participant_or_anonymous_id','event_type','feature_counts','timestamp','active_seconds','session_id'],
  Searches: ['event_id','participant_id','query','filters','results','timestamp'],
  Feedback: ['response_id','participant_id','discovery','usability','feature','intention','improvement','features_used','distinct_modules','active_seconds','trigger','language','submitted_at','testing_stage','session_id','consent','reward_contact'],
  Rewards: ['claim_key','participant_or_response_id','eligible','status','submitted_at','optional_contact_email'],
  Analytics: ['metric','value'],
}
const MODULES = {
  scholarship_search: 'scholarships', opportunity_requirements: 'scholarships',
  personalized_matching: 'matching', saved_opportunity: 'saved', application_roadmap: 'roadmap',
  document_checklist: 'documents', application_assistant: 'assistant',
}

function workbook_() {
  return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID'))
}

function setupRoadmapResearch() {
  const book = workbook_()
  Object.keys(TABS).forEach(name => {
    const tab = book.getSheetByName(name) || book.insertSheet(name)
    if (!tab.getLastRow()) {
      tab.appendRow(TABS[name])
      tab.setFrozenRows(1)
    } else if (tab.getRange(1,1,1,TABS[name].length).getValues()[0].join('|') !== TABS[name].join('|')) {
      throw new Error('Use a private workbook with empty research tabs or the exact RoadMap headers.')
    }
  })
}

function reply_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON)
}
function invalid_() { throw new Error('invalid') }
function text_(value, max, min) {
  if (typeof value !== 'string' || value.trim().length > max || value.trim().length < (min || 0)) invalid_()
  return value.trim()
}
function choice_(value, options) {
  if (!options.includes(value)) invalid_()
  return value
}
function id_(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) invalid_()
  return value
}
function number_(value, max) {
  if (!Number.isInteger(value) || value < 0 || value > max) invalid_()
  return value
}
function email_(value) {
  const email = text_(value, 254, 3).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) invalid_()
  return email
}
function safe_(value) {
  return typeof value === 'string' && /^[\s\uFEFF]*[=+\-@']/u.test(value) ? "'" + value : value
}
function write_(sheet, row, values) {
  sheet.getRange(row, 1, 1, values.length).setValues([values.map(safe_)])
}
function row_(sheet, column, value) {
  if (sheet.getLastRow() < 2) return 0
  const result = sheet.getRange(2,column,sheet.getLastRow()-1,1).createTextFinder(value).matchEntireCell(true).findNext()
  return result ? result.getRow() : 0
}
function token_(secret, participantId) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature('participant:' + participantId, secret))
}
function same_(left, right) {
  if (typeof left !== 'string' || left.length !== right.length) return false
  let mismatch = 0
  for (let i = 0; i < left.length; i++) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i)
  return mismatch === 0
}
function participant_(book, secret, value) {
  if (!value || !same_(value.token, token_(secret, id_(value.id))) ||
      !row_(book.getSheetByName('Users'), 1, value.id)) invalid_()
  return value.id
}
function counts_(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid_()
  const counts = {}
  Object.keys(value).forEach(feature => {
    if (!Object.hasOwn(MODULES, feature)) invalid_()
    const total = number_(value[feature], 10000)
    if (total) counts[feature] = total
  })
  return counts
}
function writeActivity_(book, actor, session, eventId, event, counts, seconds, now) {
  const sheet = book.getSheetByName('Activity')
  const existing = row_(sheet, 1, eventId)
  if (existing) {
    const old = sheet.getRange(existing,1,1,7).getValues()[0]
    if (old[1] !== actor || old[2] !== event || old[6] !== session) invalid_()
    if (event !== 'usage') return
    const stored = JSON.parse(old[3])
    Object.keys(stored).forEach(feature => { counts[feature] = Math.max(stored[feature], counts[feature] || 0) })
    seconds = Math.max(seconds, old[5])
  }
  write_(sheet, existing || sheet.getLastRow()+1, [eventId,actor,event,JSON.stringify(counts),now,seconds,session])
}

function handle_(book, secret, p) {
  const now = new Date().toISOString()
  if (p.type === 'register') {
    const request = id_(p.id)
    const email = email_(p.email)
    const name = text_(p.name, 120, 2)
    const locale = choice_(p.locale, ['en','kk','ru'])
    const source = choice_(p.source, ['campaign','referral','direct'])
    if (p.consent !== true) invalid_()
    const sheet = book.getSheetByName('Users')
    const existing = row_(sheet,8,request)
    const session = id_(p.session)
    const previous = existing ? sheet.getRange(existing,1,1,8).getValues()[0] : null
    if (previous && previous[2] !== email) invalid_()
    const actor = previous ? previous[0] : Utilities.getUuid()
    if (!existing) write_(sheet,sheet.getLastRow()+1,[actor,name,email,now,locale,source,true,request])
    writeActivity_(book,actor,session,request,'registration',{},0,now)
    return { id: actor, token: token_(secret, actor) }
  }
  const actor = p.participant ? participant_(book, secret, p.participant) : null
  if (!actor && p.type !== 'feedback') invalid_()
  if (p.type === 'profile') {
    const v = p.profile
    const sheet = book.getSheetByName('Profiles')
    const list = value => {
      if (!Array.isArray(value) || value.length > 12) invalid_()
      return value.map(item => text_(item, 80)).join(', ')
    }
    write_(sheet,row_(sheet,1,actor) || sheet.getLastRow()+1,[actor,text_(v.gpa,12),text_(v.englishScore,12),
      text_(v.intendedDegree,50),text_(v.field,100),list(v.destinations),list(v.funding),text_(v.intake,10),now])
    return
  }
  if (p.type === 'search') {
    const sheet = book.getSheetByName('Searches')
    const key = id_(p.id)
    const filters = { country: text_(p.filters.country,80), degree: text_(p.filters.degree,80), funding: text_(p.filters.funding,80) }
    if (!row_(sheet,1,key)) write_(sheet,sheet.getLastRow()+1,[key,actor,text_(p.query,180),JSON.stringify(filters),number_(p.results,10000),now])
    return
  }
  const session = id_(p.session)
  if (p.type === 'activity') {
    const event = choice_(p.event,['usage','manual','page_bottom','distinct_modules','active_time','postponed','dismissed'])
    const features = counts_(p.counts)
    if (event === 'usage' && !Object.keys(features).length) return
    writeActivity_(book,actor,session,id_(p.id),event,features,number_(p.seconds,28800),now)
    return
  }
  if (p.type !== 'feedback') invalid_()
  const answers = p.answers
  if (answers.consent !== true) invalid_()
  const id = id_(p.id)
  const sheet = book.getSheetByName('Feedback')
  const data = book.getSheetByName('Activity')
  let counts = {}
  let seconds = 0
  if (actor) {
    // Flush the same cumulative snapshot before classification so a network race cannot downgrade a response.
    writeActivity_(book,actor,session,session,'usage',counts_(p.counts),number_(p.seconds,28800),now)
    const activity = row_(data,1,session)
    if (activity) {
      const values = data.getRange(activity,1,1,7).getValues()[0]
      if (values[1] === actor) { counts = JSON.parse(values[3]); seconds = values[5] }
    }
  }
  const modules = new Set(Object.keys(counts).map(feature => MODULES[feature])).size
  const stage = modules === 0 ? 'first_impression' : modules < 3 ? 'partial_testing' : 'extended_testing'
  const rewardEmail = !actor && answers.rewardEmail ? email_(answers.rewardEmail) : ''
  const existing = row_(sheet,1,id) || row_(sheet,15,session)
  if (!existing) write_(sheet,sheet.getLastRow()+1,[id,actor || '',
    choice_(answers.discovery,['yes','partially','no','not_tested']),number_(answers.usability,5) || '',
    choice_(answers.feature,['none','not_tested','scholarship_search','personalized_matching','application_roadmap','document_checklist']),
    choice_(answers.intention,['yes','maybe','no','not_tested']),text_(answers.improvement,1000),JSON.stringify(Object.keys(counts)),modules,
    seconds,choice_(p.trigger,['manual','page_bottom','distinct_modules','active_time']),choice_(p.locale,['en','kk','ru']),
    now,stage,session,true,Boolean(actor || rewardEmail)])
  const rewards = book.getSheetByName('Rewards')
  const recorded = existing ? sheet.getRange(existing,1,1,17).getValues()[0] : null
  if (recorded && recorded[14] !== session) invalid_()
  if (recorded && recorded[1] !== (actor || '')) invalid_()
  const claim = actor || (rewardEmail ? token_(secret, 'reward:' + rewardEmail) : session)
  if (!row_(rewards,1,claim)) write_(rewards,rewards.getLastRow()+1,[claim,actor || (recorded ? recorded[0] : id),true,
    actor || rewardEmail ? 'pending_launch' : 'eligible_no_contact',now,rewardEmail])
  writeActivity_(book,actor || session,session,recorded ? recorded[0] : id,'feedback_submitted',counts,seconds,now)
}

function doPost(e) {
  const lock = LockService.getScriptLock()
  try {
    const secret = PropertiesService.getScriptProperties().getProperty('PROXY_SECRET')
    if (!secret || secret.length < 32 || !e.postData || e.postData.contents.length > 16000) return reply_({ok:false,error:'invalid'})
    const request = JSON.parse(e.postData.contents)
    if (!same_(request.secret, secret) || !/^[0-9a-f]{64}$/.test(request.bucket)) return reply_({ok:false,error:'invalid'})
    if (!lock.tryLock(6000)) return reply_({ok:false,error:'busy'})
    const cache = CacheService.getScriptCache()
    const bucket = 'rate:' + request.bucket + ':' + Math.floor(Date.now()/60000)
    const used = Number(cache.get(bucket) || 0)
    if (used >= 45) return reply_({ok:false,error:'rate'})
    cache.put(bucket,String(used+1),120)
    const data = handle_(workbook_(),secret,request.payload)
    SpreadsheetApp.flush()
    return reply_({ok:true,data})
  } catch (error) {
    return reply_({ok:false,error:error.message === 'invalid' ? 'invalid' : 'unavailable'})
  } finally {
    if (lock.hasLock()) lock.releaseLock()
  }
}

function refreshRoadmapAnalytics() {
  const lock = LockService.getScriptLock()
  lock.waitLock(10000)
  try {
    const book = workbook_()
    const rows = name => book.getSheetByName(name).getDataRange().getValues().slice(1)
    const users = rows('Users')
    const activity = rows('Activity')
    const feedback = rows('Feedback')
    const testers = new Set(activity.filter(row => row[2] === 'usage' && Object.keys(JSON.parse(row[3])).length).map(row => row[1])).size
    const experienced = feedback.filter(row => row[13] !== 'first_impression')
    const ratings = experienced.map(row => row[3]).filter(rating => Number.isInteger(rating) && rating > 0)
    const mentions = (items) => {
      const totals = new Map()
      items.filter(Boolean).forEach(item => totals.set(item, (totals.get(item) || 0) + 1))
      return [...totals].sort((a,b) => b[1]-a[1]).slice(0,10)
    }
    const exposed = new Set(activity.filter(row => ['manual','page_bottom','distinct_modules','active_time'].includes(row[2])).map(row => row[6]))
    const completedExposed = new Set(feedback.filter(row => exposed.has(row[14])).map(row => row[14])).size
    const data = [
      ['registered_participants',users.length],['actual_testers',testers],['survey_responses',feedback.length],
      ['survey_after_usage',experienced.length],['first_impression_responses',feedback.length-experienced.length],
      ['partial_testing_responses',experienced.filter(row=>row[13] === 'partial_testing').length],
      ['extended_testing_responses',experienced.filter(row=>row[13] === 'extended_testing').length],
      ['average_usability_rating',ratings.length ? ratings.reduce((a,b)=>a+b,0)/ratings.length : ''],
      ['most_useful_features',JSON.stringify(mentions(experienced.map(row=>row[4]).filter(value=> !['not_tested','none'].includes(value))))],
      ['first_impression_improvements',JSON.stringify(mentions(feedback.filter(row=>row[13] === 'first_impression').map(row=>row[6])))],
      ['testing_improvements',JSON.stringify(mentions(experienced.map(row=>row[6])))],
      ['registration_to_testing_rate',users.length ? testers/users.length : ''],
      ['tracked_survey_completion_rate',exposed.size ? completedExposed/exposed.size : ''],
      ['registered_feedback_rate',users.length ? new Set(feedback.map(row=>row[1]).filter(Boolean)).size/users.length : ''],
    ]
    const sheet = book.getSheetByName('Analytics')
    sheet.getRange(2,1,data.length,2).setValues(data.map(row => row.map(safe_)))
  } finally { lock.releaseLock() }
}
