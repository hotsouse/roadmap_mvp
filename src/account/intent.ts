export type Action =
  | { type: 'search' | 'matching' | 'profile' | 'assistant' | 'add_task' }
  | { type: 'save' | 'roadmap'; id: string }
  | { type: 'document'; name: string; checked: boolean }
  | { type: 'complete_example' }

export type Intent = {
  action: Action | null
  page: string
  selected: string | null
  scroll: number
  search: string
  country: string
  funding: string
  degree: string
  assistantQuestion: string
  assistantPreset: 'deadline' | 'documents' | 'eligibility' | null
  taskText: string
  visit: string
}

const PREFIX = 'roadmap-abroad-auth-intent:'
const MAX_AGE = 24 * 60 * 60 * 1000
type Stored = { intent: Intent; until: number }

async function intentKey(email: string) {
  const bytes = new TextEncoder().encode(email.trim().toLowerCase())
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
  return PREFIX + digest
}

function read(key: string): Stored | null {
  const serialized = localStorage.getItem(key)
  if (!serialized) return null
  try {
    const value = JSON.parse(serialized) as Stored
    if (value.until > Date.now() && value.intent) return value
  } catch { /* remove unreadable or expired data */ }
  localStorage.removeItem(key)
  return null
}

export async function rememberIntent(email: string, intent: Intent) {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(PREFIX)) read(key)
  }
  const key = await intentKey(email)
  const serialized = JSON.stringify({ intent, until: Date.now() + MAX_AGE })
  localStorage.setItem(key, serialized)
  return () => { if (localStorage.getItem(key) === serialized) localStorage.removeItem(key) }
}

export async function takeIntent(email: string): Promise<Intent | null> {
  const key = await intentKey(email)
  const consume = () => {
    const stored = read(key)
    if (!stored) return null
    localStorage.removeItem(key)
    return stored.intent
  }
  // A confirmation link may sign in both the new tab and the original tab.
  return navigator.locks ? navigator.locks.request(key, consume) : consume()
}
