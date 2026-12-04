/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import type { EsRequestParams } from '../lib/es-client.ts'
import type { EsApiDefinition } from './types.ts'
import type { SchemaArgDefinition } from '../lib/json-schema-args.ts'
import type { RawJsonValue, ParsedResult } from '../factory.ts'
import { encodeMultiTargetPathParam } from '../lib/path-encoding.ts'
import { interpolatePath, requirePathParams, routeBody, routeQuery } from '../lib/request-routing.ts'

interface UrlVariant {
  path?: string
  methods?: string[]
  deprecated?: unknown
}

function pathTokens (template: string): string[] {
  return (template.match(/\{([^}]+)\}/g) ?? []).map((t) => t.slice(1, -1))
}

function selectRequestPath (
  defaultPath: string,
  urls: UrlVariant[] | undefined,
  schemaArgs: SchemaArgDefinition[],
  input: Record<string, unknown>
): string {
  const pathKeys = schemaArgs
    .filter((a) => a.foundIn === 'path' && input[a.schemaKey] !== undefined)
    .map((a) => a.schemaKey)
  const defaultTokens = new Set(pathTokens(defaultPath))
  if (pathKeys.every((k) => defaultTokens.has(k))) return defaultPath
  if (!Array.isArray(urls)) return defaultPath

  const withPath = urls.filter((u): u is UrlVariant & { path: string } => typeof u?.path === 'string')
  const ordered = [
    ...withPath.filter((u) => u.deprecated == null || u.deprecated === false),
    ...withPath.filter((u) => u.deprecated != null && u.deprecated !== false),
  ]
  let best: { path: string; extra: number } | undefined
  for (const u of ordered) {
    const tokens = new Set(pathTokens(u.path))
    if (!pathKeys.every((k) => tokens.has(k))) continue
    const extra = tokens.size - pathKeys.length
    if (extra === 0) return u.path
    if (best == null || extra < best.extra) best = { path: u.path, extra }
  }
  return best?.path ?? defaultPath
}

/**
 * Builds a `TransportRequestParams` object from an API definition, parsed CLI input,
 * and the schema arg definitions extracted from `def.input`.
 *
 * Each `SchemaArgDefinition` carries a `foundIn` field that determines routing:
 * - `"path"` → value is interpolated into the URL path template
 * - `"query"` → value is added to the querystring (key = `schemaKey`, the snake_case ES name)
 * - `"body"` or `undefined` → value is collected into the request body object
 *
 * All user input arrives in `parsed.input` keyed by `schemaKey` (the snake_case schema
 * key), so no key translation is needed between CLI flags and destination param names.
 *
 * @param def - the API definition describing the endpoint
 * @param parsed - the CLI-parsed result; all API params live in `parsed.input`
 * @param schemaArgs - arg definitions extracted from `def.input` at registration time
 * @returns `EsRequestParams` ready to pass to `EsClient.request()`
 */
export function buildRequestParams (
  def: EsApiDefinition,
  parsed: ParsedResult,
  schemaArgs: SchemaArgDefinition[]
): EsRequestParams {
  const input = (parsed.input ?? {}) as Record<string, unknown>
  const rawBody = parsed.rawBodyValues ?? {}
  const urls = def.input?.['x-urls'] as UrlVariant[] | undefined

  requirePathParams(schemaArgs, input)
  const pathTemplate = selectRequestPath(def.path, urls, schemaArgs, input)
  const path = interpolatePath(pathTemplate, input, encodeMultiTargetPathParam)
  const querystring = routeQuery(schemaArgs, input)
  const body = collectBody(schemaArgs, input, rawBody, pathTemplate, def.bodyFormat)

  // The index API uses PUT with {id} but POST without (auto-ID generation).
  // Only switch PUT→POST for paths containing /{id} when id is omitted.
  let method = def.method
  if (method === 'PUT' && pathTemplate.includes('/{id}')) {
    const idArg = schemaArgs.find(
      (a) => a.schemaKey === 'id' && a.foundIn === 'path' && !a.required
    )
    if (idArg != null && input[idArg.schemaKey] === undefined) method = 'POST'
  }
  // Schemas list POST first for endpoints that added POST later (e.g. _cat/count
  // in 9.3). Older stacks reject it, so send GET when there is no body to carry.
  if (method === 'POST' && body === undefined && urls?.some((u) => u.methods?.includes('GET')) === true) method = 'GET'

  const params: EsRequestParams = { method, path }
  if (Object.keys(querystring).length > 0) params.querystring = querystring

  if (body !== undefined) {
    if (typeof body === 'string') {
      params.body = body
    } else if (def.bodyFormat === 'ndjson') {
      params.bulkBody = toNdjson(body)
    } else {
      params.body = body
    }
  }
  return params
}

/**
 * Serializes a body object into NDJSON format for bulk/msearch APIs.
 *
 * Finds the first array-valued field in the body and emits each element as
 * a separate JSON line. If no array field is found, the body itself is
 * serialized as a single JSON line. The result always ends with a trailing
 * newline as required by Elasticsearch.
 */
function toNdjson (body: Record<string, unknown>): string {
  for (const value of Object.values(body)) {
    if (Array.isArray(value)) {
      return value.map((item) => JSON.stringify(item)).join('\n') + '\n'
    }
  }
  return JSON.stringify(body) + '\n'
}

/**
 * Returns true when `arg` is the sole body field carrying a value and upstream marked
 * it `x-body-root`, meaning its value replaces the whole body.
 *
 * NDJSON bodies are excluded: `bulk`, `msearch`, and friends mark their array field
 * `x-body-root`, but `toNdjson` needs the wrapper object to find the array.
 */
function isPromotableBodyRoot (
  arg: SchemaArgDefinition | undefined,
  bodyFormat: string | undefined
): boolean {
  return arg?.bodyRoot === true && bodyFormat !== 'ndjson'
}

/**
 * Collects request body fields from entries with `foundIn === "body"` or no `foundIn`.
 * Returns `undefined` when no body fields are present in the input.
 *
 * When a body value is a `RawJsonValue` (from CLI JSON parsing), the original
 * JSON string is preserved in the output so number formatting (e.g. `100.0`
 * for Painless floats) survives the round-trip.
 *
 * Special case: when the only body field with a value is marked `x-body-root` by
 * `@elastic/schemas` (e.g. `document`), its value is promoted to be the entire body (#95).
 */
function collectBody (
  schemaArgs: SchemaArgDefinition[],
  input: Record<string, unknown>,
  rawBody: Record<string, RawJsonValue>,
  apiPath: string,
  bodyFormat?: string
): Record<string, unknown> | string | undefined {
  const bodyArgs = schemaArgs.filter((a) => a.foundIn === 'body' || a.foundIn === undefined)
  const body = routeBody(schemaArgs, input)

  if (Object.keys(body).length === 0) return undefined

  const keys = Object.keys(body)
  if (keys.length === 1) {
    const key = keys[0]!
    if (isPromotableBodyRoot(bodyArgs.find((a) => a.schemaKey === key), bodyFormat)) {
      if (key in rawBody) return rawBody[key]!.raw
      return body[key] as Record<string, unknown>
    }
  }

  // If any body value has a raw JSON string, build a pre-serialized JSON body
  // so the transport sends it as-is (preserving number formatting like 100.0).
  // Skip for NDJSON bodies which must go through toNdjson().
  const hasRaw = bodyFormat !== 'ndjson' &&
    bodyArgs.some((a) => a.schemaKey in rawBody)
  if (hasRaw) {
    const parts = keys.map((k) => {
      if (k in rawBody) return `${JSON.stringify(k)}:${rawBody[k]!.raw}`
      return `${JSON.stringify(k)}:${JSON.stringify(body[k])}`
    })
    return `{${parts.join(',')}}`
  }

  return body
}
