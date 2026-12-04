/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import type { SchemaArgDefinition } from '../lib/json-schema-args.ts'
import { extractSchemaArgs } from '../lib/json-schema-args.ts'
import type { CommandIntent } from '../factory.ts'

/**
 * Valid HTTP methods for Elasticsearch API requests.
 */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'HEAD'

/**
 * Declarative description of a single Elasticsearch API endpoint.
 *
 * `input` is a plain JSON Schema object whose properties carry `x-found-in`
 * routing metadata (`"path"`, `"query"`, or `"body"`). The generic handler derives
 * its routing behaviour entirely from that metadata at runtime.
 *
 * Definitions with a `namespace` are grouped into per-namespace arrays and loaded
 * on demand by the barrel module (`src/es/apis.ts`).
 *
 * @example
 * ```ts
 * // namespaced: registers as `elastic stack es indices create`
 * const createDef: EsApiDefinition = {
 *   name: 'create',
 *   namespace: 'indices',
 *   description: 'Creates an index',
 *   method: 'PUT',
 *   path: '/{index}',
 *   input: {
 *     type: 'object',
 *     properties: {
 *       index: { type: 'string', description: 'Target index', 'x-found-in': 'path' },
 *       settings: { type: 'object', description: 'Index settings', 'x-found-in': 'body' },
 *     },
 *     required: ['index'],
 *   },
 * }
 * ```
 */
export interface EsApiDefinition {
  /** kebab-case command name (e.g. `"health"`, `"create"`, `"put-mapping"`) */
  name: string
  /**
   * ES namespace (e.g. `"cat"`, `"indices"`) -- determines the parent group in the command tree.
   * When omitted, the command is registered as a direct leaf of the `es` group.
   */
  namespace?: string
  /** human-readable description for `--help` text */
  description: string
  /** HTTP method */
  method: HttpMethod
  /** URL path template; path parameters use `{param}` syntax */
  path: string
  /**
   * JSON Schema object describing the request parameters.
   * Every top-level property represents one parameter.
   * Properties with `x-found-in: "path"` are interpolated into the URL path.
   * Properties with `x-found-in: "query"` are sent as querystring params.
   * Properties with `x-found-in: "body"` (or no `x-found-in`) are sent in the body.
   */
  input?: Record<string, unknown>
  /** how to handle the response body; defaults to `"json"` */
  responseType?: 'json' | 'text' | 'ndjson'
  /** how to serialize the request body; defaults to `"json"` */
  bodyFormat?: 'json' | 'ndjson'
  /** optional intent override; takes precedence over HTTP-method inference in the CLI schema emitter */
  intent?: CommandIntent
}

/** valid command/namespace name: lowercase alphanumeric with hyphens (from `defineCommand` rules) */
const VALID_NAME = /^[a-z0-9][a-z0-9-]*$/

/** valid namespace name: starts with lowercase letter, lowercase alphanumeric and hyphens */
const VALID_NAMESPACE = /^[a-z][a-z-]*$/

/** extracts all `{param}` tokens from a path template */
function extractPathTokens (path: string): string[] {
  return [...path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1] as string)
}

/**
 * Returns `def.path` followed by every `x-urls` path that accepts `def.method`.
 * Optional path params may appear only in an alternate URL (e.g. `node_id` on `cluster.stats`).
 */
function pathTemplates (def: EsApiDefinition): string[] {
  const urls = (def.input?.['x-urls'] ?? []) as Array<{ path: string, methods: string[] }>
  return [def.path, ...urls.filter((u) => u.methods.includes(def.method)).map((u) => u.path)]
}

/**
 * Picks the first path template whose params are exactly the supplied ones, falling back to `def.path`.
 * Throws an `input_error` when the chosen template cannot carry every supplied param, rather than dropping it.
 * A superset template would let `interpolatePath` drop a missing segment and shift later values into its slot.
 */
export function selectPathTemplate (def: EsApiDefinition, supplied: string[]): string {
  const template = pathTemplates(def).find((t) => {
    const tokens = extractPathTokens(t)
    return tokens.length === supplied.length && supplied.every((k) => tokens.includes(k))
  }) ?? def.path
  const tokens = extractPathTokens(template)
  const dropped = supplied.filter((k) => !tokens.includes(k))
  if (dropped.length > 0) {
    throw Object.assign(new Error(`no URL for "${def.name}" accepts path parameter(s) ${dropped.join(', ')} with the others supplied`), { code: 'input_error' })
  }
  return template
}

/**
 * Validates an `EsApiDefinition` against the data-model rules.
 *
 * Checks:
 * - `name` matches `/^[a-z0-9][a-z0-9-]*$/`
 * - `namespace`, if present, matches `/^[a-z][a-z-]*$/`
 * - `path` starts with `/`
 * - if `input` is provided:
 *   - every `{param}` token in the path has a corresponding property with `x-found-in: "path"`
 *   - every property with `x-found-in: "path"` has a matching `{param}` token in the path
 *     or in an `x-urls` path for the same method
 *
 * @throws {Error} if any validation rule is violated
 */
export function validateApiDefinition (def: EsApiDefinition): SchemaArgDefinition[] {
  if (!VALID_NAME.test(def.name)) {
    throw new Error(
      `invalid name ${JSON.stringify(def.name)}: ` +
      'names must start with a lowercase letter or digit and contain only lowercase letters, digits, and hyphens'
    )
  }

  if (def.namespace !== undefined && !VALID_NAMESPACE.test(def.namespace)) {
    throw new Error(
      `invalid namespace ${JSON.stringify(def.namespace)}: ` +
      'namespaces must start with a lowercase letter and contain only lowercase letters and hyphens'
    )
  }

  if (!def.path.startsWith('/')) {
    throw new Error(`path must start with "/" -- got ${JSON.stringify(def.path)}`)
  }

  if (def.input == null) return []

  const tokens = new Set(extractPathTokens(def.path))
  const args = extractSchemaArgs(def.input)
  const pathFields = new Set(args.filter((a) => a.foundIn === 'path').map((a) => a.schemaKey))

  for (const token of tokens) {
    if (!pathFields.has(token)) {
      throw new Error(
        `path param {${token}} in definition "${def.name}" has no input field with x-found-in: "path" -- ` +
        `add "x-found-in": "path" to the "${token}" field in the input schema`
      )
    }
  }

  const allTokens = new Set(pathTemplates(def).flatMap(extractPathTokens))
  for (const key of pathFields) {
    if (!allTokens.has(key)) {
      throw new Error(
        `input field "${key}" has x-found-in: "path" but there is no {${key}} token in any path template for definition "${def.name}"`
      )
    }
  }

  return args
}
