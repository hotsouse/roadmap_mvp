import { createHmac } from 'node:crypto'

const operations = new Set(['register', 'profile', 'activity', 'search', 'feedback'])
const response = (status, data) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })

export default async function handler(request, context) {
  if (request.method !== 'POST') return response(405, { ok: false })
  const origin = request.headers.get('origin')
  if (origin && origin !== new URL(request.url).origin) return response(403, { ok: false })
  if (!request.headers.get('content-type')?.startsWith('application/json')) return response(415, { ok: false })
  try {
    const text = await request.text()
    if (text.length > 12000) return response(413, { ok: false })
    let payload
    try { payload = JSON.parse(text) }
    catch { return response(400, { ok: false, error: 'invalid' }) }
    if (!operations.has(payload?.type)) return response(400, { ok: false })
    const endpoint = process.env.ROADMAP_APPS_SCRIPT_URL?.trim()
    const secret = process.env.ROADMAP_PROXY_SECRET?.trim()
    if (!secret || secret.length < 32 || !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(endpoint ?? '')) {
      return response(503, { ok: false, error: 'not_configured' })
    }
    const bucket = createHmac('sha256', secret).update(context.ip || 'local').digest('hex')
    const upstream = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, bucket, payload }), signal: AbortSignal.timeout(12_000),
    })
    const result = await upstream.json()
    if (!upstream.ok) return response(503, { ok: false, error: 'unavailable' })
    if (!result.ok) return response(result.error === 'rate' ? 429 : result.error === 'invalid' ? 400 : 503,
      { ok: false, error: result.error === 'rate' ? 'rate' : result.error === 'invalid' ? 'invalid' : 'unavailable' })
    if (payload.type === 'register') {
      const { id, token } = result.data ?? {}
      if (typeof id !== 'string' || typeof token !== 'string') return response(503, { ok: false, error: 'unavailable' })
      return response(200, { ok: true, data: { id, token } })
    }
    return response(200, { ok: true })
  } catch { return response(503, { ok: false, error: 'unavailable' }) }
}
