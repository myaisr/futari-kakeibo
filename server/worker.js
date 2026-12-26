import { createRemoteJWKSet, jwtVerify, SignJWT, base64url } from 'jose'
const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'))
const bytes = (s) => new TextEncoder().encode(s)
export async function signMessage(secret, message) {
  const k = await crypto.subtle.importKey(
    'raw',
    bytes(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return base64url.encode(new Uint8Array(await crypto.subtle.sign('HMAC', k, bytes(message))))
}
export function role(env, sub) {
  if (!env.SUB_H || !env.SUB_W || env.SUB_H === env.SUB_W || !sub) return null
  return sub === env.SUB_H ? 'h' : sub === env.SUB_W ? 'w' : null
}
export default {
  async fetch(req, env) {
    const headers = {
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': env.ORIGIN,
      'Access-Control-Allow-Headers': 'authorization,content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      Vary: 'Origin',
      'X-Content-Type-Options': 'nosniff',
    }
    const reply = (x, status = 200) => Response.json(x, { status, headers })
    if (!env.ORIGIN || req.headers.get('Origin') !== env.ORIGIN) return reply({}, 403)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (req.method !== 'POST' || !req.headers.get('content-type')?.startsWith('application/json'))
      return reply({}, 405)
    if (!env.SESSION_KEY || env.SESSION_KEY.length < 32 || !env.CLIENT_ID) return reply({}, 503)
    const session = bytes(env.SESSION_KEY)
    const path = new URL(req.url).pathname
    let actor
    try {
      if (path === '/config') {
        const nonce = await new SignJWT({ random: crypto.randomUUID() })
          .setProtectedHeader({ alg: 'HS256' })
          .setAudience('challenge')
          .setExpirationTime('10m')
          .sign(session)
        return reply({ client: env.CLIENT_ID, nonce })
      }
      if (path === '/login') {
        const { token, nonce } = await req.json()
        await jwtVerify(nonce, session, { algorithms: ['HS256'], audience: 'challenge' })
        const { payload } = await jwtVerify(token, keys, {
          algorithms: ['RS256'],
          audience: env.CLIENT_ID,
          issuer: ['accounts.google.com', 'https://accounts.google.com'],
          requiredClaims: ['exp', 'sub', 'iat'],
          maxTokenAge: '10m',
        })
        if (payload.nonce !== nonce || (payload.azp && payload.azp !== env.CLIENT_ID))
          return reply({}, 401)
        actor = role(env, payload.sub)
        // Enrollment only reveals the verified caller's own subject, never household data.
        if (!actor) return reply({ subject: payload.sub }, 403)
        const tokenOut = await new SignJWT({ actor })
          .setSubject(payload.sub)
          .setAudience(env.ORIGIN)
          .setIssuedAt()
          .setExpirationTime('45m')
          .setProtectedHeader({ alg: 'HS256' })
          .sign(session)
        return reply({
          token: tokenOut,
          actor,
          uid: await signMessage(env.SESSION_KEY, 'vault:' + payload.sub),
        })
      }
      if (path !== '/ledger') return reply({}, 404)
      const { payload } = await jwtVerify(
        req.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1] || '',
        session,
        { algorithms: ['HS256'], audience: env.ORIGIN, requiredClaims: ['exp', 'sub'] },
      )
      actor = role(env, payload.sub)
      if (!actor || actor !== payload.actor) return reply({}, 403)
    } catch {
      return reply({}, 401)
    }
    try {
      if (
        !env.SIGNING_KEY ||
        env.SIGNING_KEY.length < 32 ||
        !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(env.GAS_URL)
      )
        return reply({}, 503)
      const data = await req.text()
      if (data.length > 8192) return reply({}, 413)
      const message = JSON.stringify({
        actor,
        cmd: JSON.parse(data),
        at: Date.now(),
        nonce: crypto.randomUUID(),
      })
      const body = JSON.stringify({ message, mac: await signMessage(env.SIGNING_KEY, message) })
      const upstream = await fetch(env.GAS_URL, {
        method: 'POST',
        body,
        redirect: 'manual',
        headers: { 'Content-Type': 'application/json' },
      })
      const dest = new URL(upstream.headers.get('location'))
      if (
        dest.origin !== 'https://script.googleusercontent.com' ||
        ![302, 303].includes(upstream.status)
      )
        return reply({}, 502)
      const result = await (await fetch(dest, { redirect: 'error' })).json()
      if (!result.db && !result.error) return reply({}, 502)
      return reply(result)
    } catch {
      return reply({}, 502)
    }
  },
}
