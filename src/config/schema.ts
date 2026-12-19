/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { validateWithJsonSchema } from '../lib/ajv-validate.ts'
import { parseVersionHint } from '../lib/availability.ts'
import { BUILT_IN_PROFILES, type BuiltInProfile } from './profiles.ts'
import type {
  Auth,
  ServiceBlock,
  VersionedServiceBlock,
  Context,
  CommandPolicy,
} from './types.ts'

/**
 * JSON Schema-based validation for the configuration file.
 *
 * Schemas are organized from bottom-up:
 * 1. Auth schemas: `oneOf` union (api_key | basic) -- the variant is inferred from present fields
 * 2. ServiceBlock schema: url + auth
 * 3. Context schema: at least one service block (elasticsearch/kibana/cloud)
 * 4. Structural schema: outer config shape (current_context + contexts map)
 *
 * Unknown fields are stripped by the `strip*` helpers rather than by the schemas
 * themselves. Cross-field business rules (at-least-one-service, URL scheme,
 * version format) are enforced in `ContextSchema.safeParse` because they cannot
 * be expressed as plain JSON Schema constraints with useful messages.
 */

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type ParseResult<T> = { success: true; data: T } | { success: false; errors: Array<{ path: string; message: string }> }
type FieldError = { path: string; message: string }

/**
 * Resolves the value at an AJV path within `input`, so an error reported on a
 * sub-object can be re-described in terms of that object's contents.
 */
function valueAtPath (input: unknown, pathArray: Array<string | number>): unknown {
  let cur = input
  for (const key of pathArray) {
    if (cur == null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[String(key)]
  }
  return cur
}

/** Restates a failed mutual-exclusion (`not`) constraint as the offending field pair. */
function mutualExclusionMessage (value: unknown): string | undefined {
  if (value == null || typeof value !== 'object') return undefined
  const v = value as Record<string, unknown>
  if ('profile' in v && 'allowed' in v) return '"profile" and "allowed" are mutually exclusive'
  if ('allowed' in v && 'blocked' in v) return '"allowed" and "blocked" are mutually exclusive'
  return undefined
}

type ValidateResult = { ok: true; data: unknown } | { ok: false; errors: FieldError[] }

function validate (schema: Record<string, unknown>, input: unknown): ValidateResult {
  const r = validateWithJsonSchema(schema, input)
  if (r.success) return { ok: true, data: r.data }
  const errors = r.errors.map((e) => {
    const path = e.path === '(root)' ? '' : e.path
    if (e.code === 'not') {
      const message = mutualExclusionMessage(valueAtPath(input, e.path_array))
      if (message != null) return { path, message }
    }
    return { path, message: e.message }
  })
  return { ok: false, errors }
}

/**
 * Verifies a service URL is actually parseable and uses a supported scheme.
 * A JSON Schema `pattern` can only check the prefix, so bare values like
 * "https://" would otherwise reach the HTTP transport.
 */
function urlError (url: unknown, path: string): FieldError | undefined {
  if (typeof url !== 'string') return undefined // shape errors are AJV's job
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return { path, message: 'must be a valid URL' }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { path, message: 'must use the http:// or https:// scheme' }
  }
  return undefined
}

/** Verifies a version hint is a valid semver (major.minor[.patch]) or the literal "serverless". */
function versionError (version: unknown, path: string): FieldError | undefined {
  if (version === undefined) return undefined
  if (version != null && typeof version === 'object') {
    const { value, checked_ts: ts } = version as Record<string, unknown>
    if (typeof ts === 'string' && Number.isNaN(Date.parse(ts))) return { path: `${path}.checked_ts`, message: 'must be an ISO 8601 datetime' }
    return versionError(value, `${path}.value`)
  }
  if (typeof version !== 'string') return undefined // shape errors are AJV's job
  if (parseVersionHint(version) != null) return undefined
  return { path, message: 'must be a semver version (e.g. "9.2" or "9.2.3") or "serverless"' }
}

/** Collects URL errors for every service block present on a context. */
function contextUrlErrors (raw: unknown, prefix: string): FieldError[] {
  if (raw == null || typeof raw !== 'object') return []
  const r = raw as Record<string, unknown>
  const errors: FieldError[] = []
  for (const service of ['elasticsearch', 'kibana', 'cloud'] as const) {
    const block = r[service]
    if (block == null || typeof block !== 'object') continue
    const err = urlError((block as Record<string, unknown>)['url'], `${prefix}.${service}.url`)
    if (err != null) errors.push(err)
  }
  return errors
}

/** Collects version errors for every service block present on a context. */
function contextVersionErrors (raw: unknown, prefix: string): FieldError[] {
  if (raw == null || typeof raw !== 'object') return []
  const r = raw as Record<string, unknown>
  const errors: FieldError[] = []
  for (const service of ['elasticsearch', 'kibana'] as const) {
    const block = r[service]
    if (block == null || typeof block !== 'object') continue
    const err = versionError((block as Record<string, unknown>)['version'], `${prefix}.${service}.version`)
    if (err != null) errors.push(err)
  }
  return errors
}

// ---------------------------------------------------------------------------
// JSON Schemas (no additionalProperties — we strip manually)
// ---------------------------------------------------------------------------

const apiKeyAuthSchema: Record<string, unknown> = {
  type: 'object',
  properties: { api_key: { type: 'string', minLength: 1 } },
  required: ['api_key'],
}

const basicAuthSchema: Record<string, unknown> = {
  type: 'object',
  properties: {
    username: { type: 'string', minLength: 1 },
    password: { type: 'string', minLength: 1 },
  },
  required: ['username', 'password'],
}

// oneOf without additionalProperties inside branches — avoids AJV v6 mutation bug.
const authSchema: Record<string, unknown> = {
  oneOf: [apiKeyAuthSchema, basicAuthSchema],
}

const serviceBlockSchema: Record<string, unknown> = {
  type: 'object',
  properties: {
    url: { type: 'string', minLength: 1 },
    auth: authSchema,
  },
  required: ['url'],
}

const versionedServiceBlockSchema: Record<string, unknown> = {
  ...serviceBlockSchema,
  properties: {
    ...(serviceBlockSchema['properties'] as Record<string, unknown>),
    version: {
      anyOf: [
        { type: 'string', minLength: 1 },
        {
          type: 'object',
          properties: { value: { type: 'string', minLength: 1 }, checked_ts: { type: 'string', minLength: 1 } },
          required: ['checked_ts'],
        },
      ],
    },
  },
}

const commandPolicySchema: Record<string, unknown> = {
  type: 'object',
  properties: {
    profile: { type: 'string', enum: [...BUILT_IN_PROFILES] },
    allowed: { type: 'array', items: { type: 'string', minLength: 1 }, minItems: 1 },
    blocked: { type: 'array', items: { type: 'string', minLength: 1 }, minItems: 1 },
  },
  // draft-07: `allowed` may not coexist with `profile` or `blocked`.
  dependencies: {
    allowed: { not: { anyOf: [{ required: ['profile'] }, { required: ['blocked'] }] } },
  },
}

const contextSchema: Record<string, unknown> = {
  type: 'object',
  properties: {
    description: { type: 'string' },
    elasticsearch: versionedServiceBlockSchema,
    kibana: versionedServiceBlockSchema,
    cloud: serviceBlockSchema,
    commands: commandPolicySchema,
    allow_context_override: { type: 'boolean' },
  },
}

const structuralConfigSchema: Record<string, unknown> = {
  type: 'object',
  properties: {
    current_context: { type: 'string', minLength: 1 },
    contexts: {
      type: 'object',
      additionalProperties: { type: 'object' },
      minProperties: 1,
    },
    commands: { type: 'object' },
    default_profile: {},
    banner: { type: 'boolean' },
    telemetry: { type: 'boolean' },
    detect_version: { type: 'boolean' },
  },
  required: ['current_context', 'contexts'],
}

// ---------------------------------------------------------------------------
// Strip helpers: reconstruct typed objects from known fields only
// ---------------------------------------------------------------------------

function stripAuth (raw: unknown): Auth | undefined {
  if (raw == null || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  if (typeof r['api_key'] === 'string') return { api_key: r['api_key'] }
  if (typeof r['username'] === 'string' && typeof r['password'] === 'string') {
    return { username: r['username'], password: r['password'] }
  }
  return undefined
}

function stripServiceBlock (raw: unknown): ServiceBlock | undefined {
  if (raw == null || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  const out: ServiceBlock = { url: r['url'] as string }
  if (r['auth'] != null) {
    const auth = stripAuth(r['auth'])
    if (auth != null) out.auth = auth
  }
  return out
}

function stripVersionedServiceBlock (raw: unknown): VersionedServiceBlock | undefined {
  const out: VersionedServiceBlock | undefined = stripServiceBlock(raw)
  const version = (raw as Record<string, unknown> | undefined)?.['version']
  if (out != null && typeof version === 'string') out.version = version
  else if (out != null && version != null && typeof version === 'object') {
    const { value, checked_ts: ts } = version as Record<string, unknown>
    if (typeof ts === 'string') out.version = { ...(typeof value === 'string' && { value }), checked_ts: ts }
  }
  return out
}

function stripCommandPolicy (raw: unknown): CommandPolicy | undefined {
  if (raw == null || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  const out: CommandPolicy = {}
  if (typeof r['profile'] === 'string' && (BUILT_IN_PROFILES as readonly string[]).includes(r['profile'])) {
    out.profile = r['profile'] as BuiltInProfile
  }
  if (Array.isArray(r['allowed'])) out.allowed = r['allowed'] as string[]
  if (Array.isArray(r['blocked'])) out.blocked = r['blocked'] as string[]
  return out
}

function stripContext (raw: unknown): Context | undefined {
  if (raw == null || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  const out: Context = {}
  if (typeof r['description'] === 'string') out.description = r['description']
  if (r['elasticsearch'] != null) {
    const v = stripVersionedServiceBlock(r['elasticsearch'])
    if (v != null) out.elasticsearch = v
  }
  if (r['kibana'] != null) {
    const v = stripVersionedServiceBlock(r['kibana'])
    if (v != null) out.kibana = v
  }
  if (r['cloud'] != null) {
    const v = stripServiceBlock(r['cloud'])
    if (v != null) out.cloud = v
  }
  if (r['commands'] != null) {
    const v = stripCommandPolicy(r['commands'])
    if (v != null) out.commands = v
  }
  if (typeof r['allow_context_override'] === 'boolean') {
    out.allow_context_override = r['allow_context_override']
  }
  return out
}

// ---------------------------------------------------------------------------
// Exported schema objects — each exposes safeParse()
// ---------------------------------------------------------------------------

/**
 * Policy controlling which commands are permitted to run.
 *
 * Mutually exclusive combinations:
 * - `profile` and `allowed` cannot both be set (profile replaces the allow-list)
 * - `allowed` and `blocked` cannot both be set
 *
 * Valid combinations:
 * - `profile` alone — use a built-in allow-list
 * - `profile` + `blocked` — built-in allow-list with additional restrictions
 * - `allowed` alone — explicit allow-list
 * - `blocked` alone — explicit deny-list (everything else is allowed)
 *
 * Entries may use a trailing wildcard (e.g. `stack.es.*`) to match a namespace.
 */
export const CommandPolicySchema = {
  jsonSchema: commandPolicySchema,
  safeParse (input: unknown): ParseResult<CommandPolicy> {
    const r = validate(commandPolicySchema, input)
    if (!r.ok) return { success: false, errors: r.errors }
    return { success: true, data: stripCommandPolicy(r.data)! }
  },
}

/**
 * A context with at least one service block, an optional description, and an
 * optional per-context command policy that overrides the root-level policy.
 */
export const ContextSchema = {
  jsonSchema: contextSchema,
  safeParse (input: unknown): ParseResult<Context> {
    const r = validate(contextSchema, input)
    if (!r.ok) return { success: false, errors: r.errors }
    const ctx = stripContext(r.data)!
    if (ctx.elasticsearch == null && ctx.kibana == null && ctx.cloud == null) {
      return { success: false, errors: [{ path: '', message: 'at least one service block (elasticsearch, kibana, or cloud) is required' }] }
    }
    const urlErrors = contextUrlErrors(r.data, '')
    if (urlErrors.length > 0) return { success: false, errors: urlErrors }
    const versionErrors = contextVersionErrors(r.data, '')
    if (versionErrors.length > 0) return { success: false, errors: versionErrors }
    return { success: true, data: ctx }
  },
}

/**
 * Structural schema for first-pass validation before expression resolution.
 * Validates the outer config shape (current_context, contexts keys, commands)
 * without deeply validating context values (which may contain unresolved expressions).
 */
export const StructuralConfigSchema = {
  safeParse (input: unknown): ParseResult<{
    current_context: string
    contexts: Record<string, Record<string, unknown>>
    commands?: unknown
    default_profile?: unknown
    banner?: boolean
    telemetry?: boolean
    detect_version?: boolean
  }> {
    const r = validate(structuralConfigSchema, input)
    if (!r.ok) return { success: false, errors: r.errors }
    const raw = r.data as Record<string, unknown>
    return {
      success: true,
      data: {
        current_context: raw['current_context'] as string,
        contexts: raw['contexts'] as Record<string, Record<string, unknown>>,
        ...(raw['commands'] != null && { commands: raw['commands'] }),
        ...(raw['default_profile'] !== undefined && { default_profile: raw['default_profile'] }),
        ...(raw['banner'] !== undefined && { banner: raw['banner'] as boolean }),
        ...(raw['telemetry'] !== undefined && { telemetry: raw['telemetry'] as boolean }),
        ...(raw['detect_version'] !== undefined && { detect_version: raw['detect_version'] as boolean }),
      },
    }
  },
}
