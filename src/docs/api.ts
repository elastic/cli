/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { defineCommand, defineGroup } from '../factory.ts'
import type { OpaqueCommandHandle, JsonValue } from '../factory.ts'
import { docsApi } from './client.ts'
import { encodePathParam } from '../lib/path-encoding.ts'

/** Injectable dependencies for the `docs api` commands. */
export interface ApiDeps {
  docsApi: typeof docsApi
}

const defaultDeps: ApiDeps = { docsApi }

// Schema keys are the docs API query parameters (`query` is sent as `q`, `api_version` as `version`);
// toKebabCase turns them into flags.
// A value that is more than whitespace.
const nonBlank = { type: 'string', pattern: '\\S' }
// A value sent as one path segment: non-blank, and not `.` or `..`. encodeURIComponent keeps those and URL parsing
// resolves them out of the path, so they would reach another route. One pattern, so --dry-run fails as a real run
// would and the rule shows in the CLI schema, which carries regex validations only.
const pathSegment = { type: 'string', pattern: '^(?!\\.\\.?$)[\\s\\S]*\\S' }
// Every operation lookup names its API: most operation ids and many routes exist in several APIs
// (elasticsearch and elasticsearch-serverless share most of theirs), so a lookup across APIs could only guess.
const api = { ...pathSegment, description: "API key, e.g. 'elasticsearch' or 'kibana'. `elastic docs api list` lists the keys." }
// Not --version: `elastic --version` prints the CLI's own version.
const apiVersion = { ...nonBlank, description: "API version: 'main' or a major such as '9'. Without it, the current version is used." }

interface Operation { api: string; title: string; url: string; method: string; path: string; operationId: string; deprecated?: boolean }
/** The path of one API's operations, with the key encoded into one segment. */
function operationsOf (key: unknown): string {
  return `/apis/${encodePathParam(String(key))}/operations`
}

interface Field { path: string; type: string; location: string; description: string }

function absUrl (url: string): string {
  return url.startsWith('/') ? `https://www.elastic.co${url}` : url
}

function opLine (o: Operation): string {
  return `${o.method.padEnd(7)}${o.path}  (${o.operationId})${o.deprecated === true ? ' [deprecated]' : ''}\n  ${absUrl(o.url)}\n`
}

function fieldLine (f: Field): string {
  return `  ${f.location.padEnd(9)}${f.path} <${f.type}>${f.description !== '' ? ` ${f.description.split('\n')[0]!}` : ''}\n`
}

interface ApiCommandConfig {
  name: string
  description: string
  properties: Record<string, unknown>
  /** Further JSON Schema keywords on the input object, such as `required` or `oneOf`. */
  rules?: Record<string, unknown>
  positionalArg: { name: string; description: string }
  /** Maps the positional value onto input fields; the factory applies it before validation. */
  fromArg: (arg: string) => Record<string, unknown>
  /** Sends the one request; `call` GETs a path under `/_api/v1`. */
  request: (params: Record<string, unknown>, call: ApiDeps['docsApi']) => Promise<unknown>
  format: (reply: Record<string, unknown>) => string
}

function apiCommand (config: ApiCommandConfig, deps: ApiDeps): OpaqueCommandHandle {
  return defineCommand({
    name: config.name,
    description: config.description,
    input: { type: 'object', properties: config.properties, additionalProperties: false, ...config.rules },
    positionalArg: { ...config.positionalArg, required: false, toInput: (arg) => config.fromArg(arg.trim()) },
    handler: async (parsed): Promise<JsonValue> => {
      const params: Record<string, unknown> = { ...(parsed.input ?? {}) }
      try {
        return await config.request(params, deps.docsApi) as JsonValue
      } catch (err) {
        // encodePathParam refuses a dot segment with input_error, which only --no-validate lets through.
        const code = (err as { code?: unknown }).code === 'input_error' ? 'input_error' : 'docs_error'
        return { error: { code, message: err instanceof Error ? err.message : String(err) } }
      }
    },
    formatOutput: (result: JsonValue): string => {
      // --output-fields can strip the keys format() reads; fall back to plain JSON then.
      try { return config.format(result as Record<string, unknown>) } catch { return JSON.stringify(result, null, 2) + '\n' }
    },
  })
}

/** `elastic docs api search`: find REST API operations by words, route, or field path. */
export function createApiSearchCommand (deps: ApiDeps = defaultDeps): OpaqueCommandHandle {
  return apiCommand({
    name: 'search',
    description: 'Search the Elastic REST API reference for operations',
    properties: {
      query: { ...nonBlank, description: "Words, an endpoint such as 'GET /_cluster/health', or a field path; end a field with '.' to list its children" },
      api,
      api_version: apiVersion,
      include_deprecated: { type: 'boolean', description: 'Include deprecated operations' },
      page: { type: 'integer', minimum: 1, description: 'Page number', default: 1 },
      size: { type: 'integer', minimum: 1, maximum: 50, description: 'Results per page', default: 10 },
    },
    rules: { required: ['query', 'api'] },
    positionalArg: { name: 'query', description: 'Words, an endpoint, or a field path' },
    fromArg: (query) => ({ query }),
    request: async ({ query, api: key, api_version: version, ...params }, call) => call(operationsOf(key), { q: query, version, ...params }),
    format: (reply) => {
      const results = reply['results'] as Array<{ operation: Operation; matchedFields?: Field[] }>
      if (results.length === 0) return 'No operations found.\n'
      let out = ''
      for (const r of results) {
        out += opLine(r.operation)
        for (const f of r.matchedFields ?? []) out += fieldLine(f)
        out += '\n'
      }
      return out + `${results.length} of ${String(reply['totalHits'])} operations\n`
    },
  }, deps)
}

/** `elastic docs api get`: read one REST API operation with its fields. */
export function createApiGetCommand (deps: ApiDeps = defaultDeps): OpaqueCommandHandle {
  return apiCommand({
    name: 'get',
    description: 'Get one operation from the Elastic REST API reference, with its parameters and fields',
    properties: {
      endpoint: { ...nonBlank, description: "A route as you would call it, e.g. 'GET /my-index/_search'" },
      operation_id: { ...pathSegment, description: "The OpenAPI operation id, e.g. 'cluster-health'" },
      api,
      api_version: apiVersion,
      include_body: { type: 'boolean', description: 'Include the page body' },
    },
    // Exactly one way to name the operation.
    rules: { required: ['api'], oneOf: [{ required: ['endpoint'] }, { required: ['operation_id'] }] },
    positionalArg: { name: 'operation', description: "An endpoint such as 'GET /_cluster/health', or an operation id" },
    // Operation ids never contain '/', endpoints always do.
    fromArg: (arg) => (arg.includes('/') ? { endpoint: arg } : { operation_id: arg }),
    request: async ({ endpoint, operation_id: operationId, api: key, api_version: ver, include_body: includeBody }, call) => {
      if (operationId != null) {
        return call(`${operationsOf(key)}/${encodePathParam(String(operationId))}`, { version: ver, include_body: includeBody })
      }
      // Inside one API, a route made only of parameters, such as /{index}, can still serve several operations:
      // the full view returns them with their fields, best route first.
      const { results } = await call(operationsOf(key), {
        endpoint, version: ver, view: 'full', include_body: includeBody,
      }) as { results: Array<{ operation: Operation; versions: string[]; fields: Field[]; body?: string | null }> }
      const [best, ...rest] = results
      if (best == null) throw new Error(`No API operation matches ${String(endpoint)} in ${String(key)}.`)
      return { operation: best.operation, versions: best.versions, fields: best.fields, body: best.body ?? null, otherMatches: rest.map((r) => r.operation) }
    },
    format: (reply) => {
      const op = reply['operation'] as Operation & { description?: string }
      let out = `# ${op.title}\n` + opLine(op)
      if (op.description != null && op.description !== '') out += `\n${op.description}\n`
      const fields = reply['fields'] as Field[]
      if (fields.length > 0) out += '\nFields:\n' + fields.map(fieldLine).join('')
      if (typeof reply['body'] === 'string') out += `\n${reply['body']}\n`
      const others = reply['otherMatches'] as Operation[] | undefined
      if (others != null && others.length > 0) out += '\nOther matches:\n' + others.map(opLine).join('')
      return out
    },
  }, deps)
}

/** `elastic docs api list`: list the REST APIs, the groups of one API, or the operations of one group. */
export function createApiListCommand (deps: ApiDeps = defaultDeps): OpaqueCommandHandle {
  return apiCommand({
    name: 'list',
    description: 'List the Elastic REST APIs, the groups of one API, or the operations of one group',
    properties: {
      api: { ...pathSegment, description: "API key, e.g. 'elasticsearch'. Omit to list every API." },
      api_version: apiVersion,
      group: { ...nonBlank, description: "List the operations of this group, e.g. 'cluster'. Without it, the API's groups are counted." },
      page: { type: 'integer', minimum: 1, description: 'Page of a group listing' },
      size: { type: 'integer', minimum: 1, maximum: 50, description: 'Operations per page of a group listing (default 10)' },
    },
    rules: { dependencies: { api_version: ['api'], group: ['api'], page: ['group'], size: ['group'] } },
    positionalArg: { name: 'api', description: 'API key; omit to list every API' },
    fromArg: (key) => ({ api: key }),
    request: async ({ api: key, group, api_version: ver, page, size }, call) => {
      if (key == null) return call('/apis', {})
      if (group == null) return call(`/apis/${encodePathParam(String(key))}/groups`, { version: ver })
      return call(operationsOf(key), { version: ver, group, page, size })
    },
    format: (reply) => {
      if (Array.isArray(reply['apis'])) {
        const apis = reply['apis'] as Array<{ key: string; title: string; versions: string[] }>
        const width = Math.max(0, ...apis.map((a) => a.key.length)) + 2
        return apis.map((a) => `${a.key.padEnd(width)}${a.title}  [${a.versions.join(', ')}]\n`).join('')
      }
      if (Array.isArray(reply['results'])) {
        const results = reply['results'] as Array<{ operation: Operation }>
        return results.map((r) => opLine(r.operation)).join('') + `${results.length} of ${String(reply['totalHits'])} operations\n`
      }
      return (reply['groups'] as Array<{ name: string; count: number }>).map((g) => `${g.name} (${g.count})\n`).join('')
    },
  }, deps)
}

/** The `elastic docs api` group: the docs API's API Explorer lookups, which the docs MCP server also exposes. */
export function createApiGroup (deps: ApiDeps = defaultDeps): OpaqueCommandHandle {
  return defineGroup(
    { name: 'api', description: 'Search, read, and list operations in the Elastic REST API reference' },
    createApiSearchCommand(deps),
    createApiGetCommand(deps),
    createApiListCommand(deps),
  )
}
