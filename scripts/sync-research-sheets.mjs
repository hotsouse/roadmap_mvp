import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { GoogleAuth } from 'google-auth-library'

const funnelTab = ['Funnel', [
  'visit_id', 'user_id', 'visited_at', 'explored_at', 'attempted_at', 'modal_at', 'registration_started_at',
  'registered_at', 'action_resumed_at', 'meaningful_use', 'survey_completed',
]]
const tabs = {
  users: ['Users', [
    'user_id', 'full_name', 'email', 'registered_at', 'locale', 'mvp_version',
  ]],
  activity: ['Activity', [
    'user_id', 'session_id', 'started_at', 'last_seen_at', 'feature_counts', 'distinct_features',
    'distinct_modules', 'active_seconds', 'eligible_at', 'trigger_type', 'displayed_at',
    'postponed_at', 'dismissed_at', 'locale', 'mvp_version',
  ]],
  feedback: ['Feedback', [
    'user_id', 'session_id', 'completed_at', 'discovery', 'usability', 'most_useful_feature',
    'intention', 'improvement', 'reward_type', 'reward_eligible_at', 'reward_activated_at',
    'reward_expires_at', 'reward_status', 'locale', 'mvp_version',
  ]],
}

function cell(value) {
  if (value === null) return {}
  return { userEnteredValue: typeof value === 'number' ? { numberValue: value } : { stringValue: String(value) } }
}

export function sheetRequests(snapshot, worksheets) {
  const selectedTabs = snapshot.funnel === undefined ? tabs : { ...tabs, funnel: funnelTab }
  return Object.entries(selectedTabs).flatMap(([key, [title, fields]]) => {
    const sheet = worksheets.find(item => item.properties.title === title)?.properties
    if (!sheet?.gridProperties || !Array.isArray(snapshot[key]) ||
      snapshot[key].some(row => !Array.isArray(row) || row.length !== fields.length)) {
      throw new Error('Invalid research workbook or export structure')
    }
    const rows = [fields, ...snapshot[key]]
    const rowCount = Math.max(sheet.gridProperties.rowCount, rows.length)
    const columnCount = Math.max(sheet.gridProperties.columnCount, fields.length)
    const resize = rowCount > sheet.gridProperties.rowCount || columnCount > sheet.gridProperties.columnCount
    return [
      ...(resize ? [{ updateSheetProperties: {
        properties: { sheetId: sheet.sheetId, gridProperties: { rowCount, columnCount } },
        fields: 'gridProperties.rowCount,gridProperties.columnCount',
      } }] : []),
      { updateCells: {
        // An explicit range clears previous rows left over after withdrawals or deletions.
        range: { sheetId: sheet.sheetId, startRowIndex: 0, endRowIndex: rowCount, startColumnIndex: 0, endColumnIndex: fields.length },
        rows: rows.map(row => ({ values: row.map(cell) })),
        fields: 'userEnteredValue',
      } },
    ]
  })
}

export async function synchronize({ database, google, workbookId }) {
  const lease = await database('research_export_lease')
  if (!lease) return false
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(workbookId)}`
  try {
    const snapshot = await database('research_export_snapshot')
    const { data: workbook } = await google.request({
      url: base, params: { fields: 'sheets.properties(sheetId,title,gridProperties)' }, timeout: 20_000,
    })
    if (workbook.sheets.some(sheet => sheet.properties.title === 'Funnel')) {
      snapshot.funnel = await database('research_funnel_export')
    }
    const requests = sheetRequests(snapshot, workbook.sheets)
    await google.request({ url: `${base}:batchUpdate`, method: 'POST', data: { requests }, timeout: 30_000 })
    return true
  } finally {
    await database('research_export_release', { p_lease: lease })
  }
}

function status(error) {
  return error?.response?.status ?? error?.status ?? 'network_or_configuration'
}

async function main() {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ROADMAP_RESEARCH_SHEETS_ID } = process.env
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !ROADMAP_RESEARCH_SHEETS_ID) {
    console.error('Missing research worker configuration.')
    process.exitCode = 1
    return
  }
  const origin = new URL(SUPABASE_URL)
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/') {
    console.error('Configure SUPABASE_URL as the HTTPS project origin.')
    process.exitCode = 1
    return
  }
  const database = async (name, args = {}) => {
    const response = await fetch(new URL(`/rest/v1/rpc/${name}`, origin), {
      method: 'POST',
      headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args), signal: AbortSignal.timeout(20_000), redirect: 'error',
    })
    if (!response.ok) throw Object.assign(new Error('Research database request failed'), { status: response.status })
    const body = await response.text()
    return body ? JSON.parse(body) : null
  }
  const google = await new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] }).getClient()
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const updated = await synchronize({ database, google, workbookId: ROADMAP_RESEARCH_SHEETS_ID })
      console.log(updated ? 'Research workbook updated.' : 'Another research export is already running.')
      return
    } catch (error) {
      const code = status(error)
      console.error(`Research export attempt failed (${code}).`)
      if (attempt === 2 || (typeof code === 'number' && code < 500 && code !== 429)) {
        process.exitCode = 1
        return
      }
      await delay((2 ** attempt) * 2_000 + Math.round(Math.random() * 500))
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error('Research export could not start. Check backend configuration.')
    process.exitCode = 1
  })
}
