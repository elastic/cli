/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Per-service connectivity and authentication probes used by `elastic status`.
 *
 * Each probe is a pure async function over a single `ServiceBlock`. Probes do
 * not throw: every transport, HTTP, or shape failure is reported as a
 * structured `{ ok: false, url, error }` value so the status command can
 * surface every service's state independently.
 */

import type { ServiceBlock } from '../config/types.ts'
import { buildAuthHeader } from '../lib/auth.ts'
import { clientHeaders } from '../lib/meta.ts'

/** Successful Elasticsearch probe against a stateful cluster. */
export interface EsCheckStateful {
  ok: true
  url: string
  flavor: 'stateful'
  status: string
  nodes: number
}

/**
 * Successful Elasticsearch probe against a Serverless project.
 *
 * Serverless removes cluster-level APIs (`_cluster/health` returns 410 Gone),
 * so there is no cluster health colour or node count to report. The root
 * endpoint is used instead, which yields the build version.
 */
export interface EsCheckServerless {
  ok: true
  url: string
  flavor: 'serverless'
  version: string
}

export type EsCheckOk = EsCheckStateful | EsCheckServerless

/** Successful Kibana probe. */
export interface KbCheckOk {
  ok: true
  url: string
  status: string
  version: string
}

/** Successful Cloud probe. */
export interface CloudCheckOk {
  ok: true
  url: string
}

/** Failure shape shared across all three probes. */
export interface CheckErr {
  ok: false
  url: string
  error: string
}

export type EsCheck = EsCheckOk | CheckErr
export type KbCheck = KbCheckOk | CheckErr
export type CloudCheck = CloudCheckOk | CheckErr

/** Maps an HTTP status code into a short, user-facing error string. */
function classifyHttp (status: number): string {
  if (status === 401 || status === 403) return `auth failed (${status})`
  return `request failed (${status})`
}

/** Converts a thrown fetch error into a `network error: <reason>` string. */
function classifyNetwork (err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  return `network error: ${msg}`
}

/**
 * Performs a single GET probe and returns the parsed JSON body, or a classified
 * error string. Used internally by all three service probes.
 */
async function pingService (
  url: string,
  pathSegment: string,
  auth: ServiceBlock['auth'],
  fetchFn: typeof fetch,
): Promise<{ ok: true, body: unknown } | { ok: false, error: string, status?: number }> {
  const headers: Record<string, string> = {
    ...clientHeaders(),
    'Accept': 'application/json',
  }
  const h = buildAuthHeader(auth)
  if (h != null) headers['Authorization'] = h

  const target = `${url.replace(/\/+$/, '')}${pathSegment}`
  let response: Response
  try {
    response = await fetchFn(target, { method: 'GET', headers, redirect: 'error' })
  } catch (err) {
    return { ok: false, error: classifyNetwork(err) }
  }
  if (!response.ok) return { ok: false, error: classifyHttp(response.status), status: response.status }

  let text: string
  try {
    text = await response.text()
  } catch (err) {
    return { ok: false, error: classifyNetwork(err) }
  }
  if (text.length === 0) return { ok: true, body: {} }
  try {
    return { ok: true, body: JSON.parse(text) }
  } catch {
    return { ok: false, error: 'unexpected response' }
  }
}

/**
 * Probes an Elasticsearch service by calling `GET /_cluster/health`.
 *
 * On a stateful cluster this returns the cluster `status` (green / yellow / red)
 * and the `number_of_nodes`. Serverless projects remove cluster-level APIs and
 * answer `_cluster/health` with 410 Gone; in that case the probe falls back to
 * the root endpoint (see {@link checkServerlessRoot}) and reports the build
 * version instead. Other request, response, or shape failures are classified.
 */
export async function checkElasticsearch (
  block: ServiceBlock,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<EsCheck> {
  const result = await pingService(block.url, '/_cluster/health', block.auth, fetchFn)
  if (!result.ok) {
    if (result.status === 410) return checkServerlessRoot(block, fetchFn)
    return { ok: false, url: block.url, error: result.error }
  }
  const body = result.body
  if (body == null || typeof body !== 'object') {
    return { ok: false, url: block.url, error: 'unexpected response' }
  }
  const rec = body as Record<string, unknown>
  const status = rec['status']
  const nodes = rec['number_of_nodes']
  if (typeof status !== 'string' || typeof nodes !== 'number') {
    return { ok: false, url: block.url, error: 'unexpected response' }
  }
  return { ok: true, url: block.url, flavor: 'stateful', status, nodes }
}

/**
 * Probes a Serverless Elasticsearch project via `GET /`, reading `version.number`.
 * Reached only after `_cluster/health` returns 410. The 410 alone is treated as a
 * hint, not proof: the root must self-identify with `version.build_flavor: serverless`
 * before the project is reported as Serverless, guarding against a misrouted 410.
 */
async function checkServerlessRoot (
  block: ServiceBlock,
  fetchFn: typeof fetch,
): Promise<EsCheck> {
  const result = await pingService(block.url, '/', block.auth, fetchFn)
  if (!result.ok) return { ok: false, url: block.url, error: result.error }
  const body = result.body
  if (body == null || typeof body !== 'object') {
    return { ok: false, url: block.url, error: 'unexpected response' }
  }
  const versionObj = (body as Record<string, unknown>)['version']
  if (versionObj == null || typeof versionObj !== 'object') {
    return { ok: false, url: block.url, error: 'unexpected response' }
  }
  const versionRec = versionObj as Record<string, unknown>
  // Guard against a stateful/misrouted 410: only treat the root as Serverless
  // when it self-identifies via build_flavor.
  if (versionRec['build_flavor'] !== 'serverless') {
    return { ok: false, url: block.url, error: 'unexpected response' }
  }
  const version = versionRec['number']
  if (typeof version !== 'string') {
    return { ok: false, url: block.url, error: 'unexpected response' }
  }
  return { ok: true, url: block.url, flavor: 'serverless', version }
}

/**
 * Probes a Kibana service by calling `GET /api/status`.
 *
 * Reads `status.overall.level` (e.g. `"available"`) and `version.number`.
 * Returns a classified failure when the request fails or the response shape
 * is unexpected.
 */
export async function checkKibana (
  block: ServiceBlock,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<KbCheck> {
  const result = await pingService(block.url, '/api/status', block.auth, fetchFn)
  if (!result.ok) return { ok: false, url: block.url, error: result.error }
  const body = result.body
  if (body == null || typeof body !== 'object') {
    return { ok: false, url: block.url, error: 'unexpected response' }
  }
  const rec = body as Record<string, unknown>
  const statusObj = rec['status']
  const versionObj = rec['version']
  if (
    statusObj == null || typeof statusObj !== 'object' ||
    versionObj == null || typeof versionObj !== 'object'
  ) {
    return { ok: false, url: block.url, error: 'unexpected response' }
  }
  const overall = (statusObj as Record<string, unknown>)['overall']
  if (overall == null || typeof overall !== 'object') {
    return { ok: false, url: block.url, error: 'unexpected response' }
  }
  const level = (overall as Record<string, unknown>)['level']
  const version = (versionObj as Record<string, unknown>)['number']
  if (typeof level !== 'string' || typeof version !== 'string') {
    return { ok: false, url: block.url, error: 'unexpected response' }
  }
  return { ok: true, url: block.url, status: level, version }
}

/**
 * Probes an Elastic Cloud service by calling `GET /api/v1/user`.
 *
 * Cloud auth must be an API key; basic auth or a missing key is reported as a
 * failure without making a request.
 */
export async function checkCloud (
  block: ServiceBlock,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<CloudCheck> {
  if (block.auth == null || !('api_key' in block.auth)) {
    return { ok: false, url: block.url, error: 'cloud requires api_key auth' }
  }
  const result = await pingService(block.url, '/api/v1/user', block.auth, fetchFn)
  if (!result.ok) return { ok: false, url: block.url, error: result.error }
  return { ok: true, url: block.url }
}

/** Outcome of {@link sniffVersion}: the detected version string or a classified error. */
export type SniffResult = { ok: true, value: string } | { ok: false, error: string }

/**
 * Detects a service's version: `GET /` for Elasticsearch, `GET /api/status` for Kibana.
 *
 * Returns `serverless` when the response self-identifies via `version.build_flavor`,
 * otherwise the leading `MAJOR.MINOR[.PATCH]` of `version.number` (prerelease suffixes dropped).
 */
export async function sniffVersion (
  service: 'elasticsearch' | 'kibana',
  block: ServiceBlock,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<SniffResult> {
  const path = service === 'elasticsearch' ? '/' : '/api/status'
  const result = await pingService(block.url, path, block.auth, fetchFn)
  if (!result.ok) return { ok: false, error: result.error }

  const unexpected: SniffResult = { ok: false, error: 'unexpected response' }
  const body = result.body as { version?: { build_flavor?: unknown, number?: unknown } } | null
  const version = body?.version
  if (version == null || typeof version !== 'object') return unexpected
  if (version.build_flavor === 'serverless') return { ok: true, value: 'serverless' }
  if (typeof version.number !== 'string') return unexpected

  const semver = /^\d+\.\d+(\.\d+)?/.exec(version.number)
  return semver == null ? unexpected : { ok: true, value: semver[0] }
}

const SAML_CALLBACK = '/api/security/saml/callback'
const SNIFF_TIMEOUT_MS = 5000

/**
 * Finds the Kibana URL for an Elasticsearch cluster from its SAML realms. A realm's
 * `sp.acs` is Kibana's SAML callback, so its origin is Kibana's public URL. Elastic
 * Cloud Hosted configures these as node settings, visible only via `include_defaults`.
 * Prefers Cloud's managed `cloud-saml-kibana` realm over custom domains on other realms.
 */
export async function sniffKibanaUrl (
  block: ServiceBlock,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<SniffResult> {
  const query = '?include_defaults=true&filter_path=defaults.xpack.security.authc.realms.saml.*.sp.acs'
  // Best-effort lookup: the signal also bounds the body read, so a stalled cluster can't hang callers.
  const timed = ((input, init) => fetchFn(input, { ...init, signal: AbortSignal.timeout(SNIFF_TIMEOUT_MS) })) as typeof fetch
  const result = await pingService(block.url, `/_cluster/settings${query}`, block.auth, timed)
  if (!result.ok) return { ok: false, error: result.error }

  const realms = (result.body as { defaults?: { xpack?: { security?: { authc?: { realms?: { saml?: Record<string, { sp?: { acs?: unknown } }> } } } } } } | null)
    ?.defaults?.xpack?.security?.authc?.realms?.saml ?? {}
  const { 'cloud-saml-kibana': cloud, ...others } = realms
  for (const realm of [cloud, ...Object.values(others)]) {
    const acs = realm?.sp?.acs
    if (typeof acs !== 'string' || !acs.endsWith(SAML_CALLBACK)) continue
    let url: URL
    try { url = new URL(acs) } catch { continue }
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      return { ok: true, value: url.origin + url.pathname.slice(0, -SAML_CALLBACK.length) }
    }
  }
  return { ok: false, error: 'no Kibana SAML realm found' }
}
