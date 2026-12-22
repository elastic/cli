/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Extracts CLI argument definitions from a plain JSON Schema object.
 *
 * Works with JSON Schema objects as produced by @elastic/schemas (properties
 * carry `x-found-in` routing).
 */

import type { AvailabilityTarget } from './availability.ts'
import { filterSchemaByAvailability } from './availability.ts'

/**
 * Represents a single CLI argument derived from a top-level key in a command's input schema.
 */
export interface SchemaArgDefinition {
  /** Original key name as defined in the schema (e.g., `num_shards`, `refresh_interval`) */
  schemaKey: string

  /**
   * Kebab-case flag name derived from `schemaKey` (e.g., `num-shards`, `refresh-interval`).
   * Leading-underscore collisions (e.g. `_version` vs `version`) prefix the later key with `x-`.
   */
  cliFlag: string

  /** Declared type from schema introspection */
  type: 'string' | 'number' | 'boolean' | 'object' | 'array' | 'enum'

  /** Whether the field is required (no default, not optional) */
  required: boolean

  /** Default value from the schema, if any */
  defaultValue?: unknown

  /** Description from the schema, used in help text */
  description: string

  /** Routing destination derived from `x-found-in`, or `undefined` if absent */
  foundIn?: FoundIn

  /**
   * True when the schema marks this property with `x-body-root`, meaning its value
   * replaces the entire request body rather than nesting under the key.
   */
  bodyRoot?: boolean

  /**
   * True when the schema accepts both a scalar and an array form.
   * CLI flag stays scalar for UX; bodies may need array form for comma-separated values.
   */
  acceptsArrayForm?: boolean

  /** Schema enum values, when `type` is `enum`. */
  enumValues?: string[]

  /**
   * Marks args whose CLI string value needs a non-trivial transformation.
   * `'sort-pairs'`: ES Sort fields using `field:direction` syntax.
   */
  parseStyle?: 'sort-pairs'

  /**
   * True when the schema declares no type (`{}`). The flag is parsed as JSON
   * when the value looks like JSON, and kept as a raw string otherwise.
   */
  plainStringOk?: boolean
}

/** Valid routing destinations for a parameter. */
export type FoundIn = 'path' | 'query' | 'body' | 'header' | 'space'

/**
 * A bidirectional mapping between kebab-case CLI flag names and original schema keys.
 */
export interface FlagKeyMap {
  /** Maps `cliFlag` -> `schemaKey` */
  toSchemaKey: Map<string, string>
  /** Maps `schemaKey` -> `cliFlag` */
  toCliFlag: Map<string, string>
}

/**
 * Converts a schema key to its kebab-case CLI flag name.
 *
 * @example
 * toKebabCase('num_shards')      // 'num-shards'
 * toKebabCase('refreshInterval') // 'refresh-interval'
 * toKebabCase('_source')         // 'source'
 */
export function toKebabCase (key: string): string {
  return key
    .replace(/^_+/, '')
    .replace(/_/g, '-')
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .toLowerCase()
}

/** Minimal shape of a JSON Schema property entry. */
export interface JsonSchemaProp {
  type?: string | string[]
  format?: string
  description?: string
  default?: unknown
  enum?: unknown[]
  'x-found-in'?: string
  'x-body-root'?: boolean
  anyOf?: JsonSchemaProp[]
  oneOf?: JsonSchemaProp[]
  allOf?: JsonSchemaProp[]
  items?: JsonSchemaProp
  $ref?: string
  properties?: Record<string, JsonSchemaProp>
  additionalProperties?: unknown
  const?: unknown
}

export interface ResolvedPropType {
  type: SchemaArgDefinition['type']
  acceptsArrayForm: boolean
  plainStringOk?: boolean
  /** True when a union accepts a number and an enum/literal string, with no free string branch. */
  numericEnumUnion?: boolean
  /** String values allowed by enum or string-const branches. */
  enumStrings?: ReadonlySet<string>
}

/**
 * Resolves the CLI type and coercion traits from a JSON Schema property.
 */
export function resolveType (
  prop: JsonSchemaProp,
  defs: Record<string, JsonSchemaProp> = {},
  seen: ReadonlySet<string> = new Set(),
): ResolvedPropType {
  // enum values
  if (Array.isArray(prop.enum) && prop.enum.length > 0) {
    const strings = prop.enum.filter((v): v is string => typeof v === 'string')
    return {
      type: 'enum',
      acceptsArrayForm: false,
      ...(strings.length > 0 ? { enumStrings: new Set(strings) } : {}),
    }
  }

  // anyOf / oneOf: resolve all non-array branches; prefer string over number-with-const (e.g. Duration | -1 | 0)
  const rawVariants = prop.anyOf ?? prop.oneOf
  if (rawVariants != null && rawVariants.length > 0) {
    // Drop `null` so oneOf(array, null) is a plain array, not a string-with-array-form.
    const variants = rawVariants.filter((v) => {
      const types = Array.isArray(v.type) ? v.type : v.type != null ? [v.type] : []
      return types.length === 0 || types.some((t) => t !== 'null')
    })
    if (variants.length === 1) return resolveType(variants[0]!, defs, seen)
    if (variants.length === 0) return { type: 'string', acceptsArrayForm: false }
    let hasArray = false
    let resolvedType: SchemaArgDefinition['type'] = 'string'
    let hasExplicitString = false
    let hasObject = false
    let nestedPlainString = false
    let hasNumber = false
    let hasEnum = false
    let hasFreeString = false
    const enumStrings = new Set<string>()
    for (const v of variants) {
      const resolved = resolveType(v, defs, seen)
      if (resolved.plainStringOk === true) nestedPlainString = true
      if (resolved.enumStrings != null) {
        for (const s of resolved.enumStrings) enumStrings.add(s)
      }
      const t = resolved.type
      if (t === 'number' || resolved.numericEnumUnion === true) hasNumber = true
      if (t === 'enum' || resolved.enumStrings != null || resolved.numericEnumUnion === true) hasEnum = true
      if (t === 'string' && resolved.enumStrings == null) hasFreeString = true
      if (t === 'array') {
        hasArray = true
      } else if (t === 'string') {
        resolvedType = 'string'
        hasExplicitString = true
      } else if (!hasExplicitString && (resolvedType === 'string' || v.const === undefined)) {
        resolvedType = t
      }
      if (t === 'object') hasObject = true
    }
    const numericEnumUnion = hasNumber && hasEnum && !hasFreeString && !nestedPlainString
    const extra = {
      ...(numericEnumUnion ? { numericEnumUnion: true } : {}),
      ...(enumStrings.size > 0 ? { enumStrings } : {}),
    }
    // Script and similar fields are an object or a plain string. Parse JSON
    // when the flag looks like JSON, and keep a source string otherwise.
    if (hasObject && (hasExplicitString || nestedPlainString)) {
      return { type: 'object', acceptsArrayForm: hasArray, plainStringOk: true, ...extra }
    }
    return { type: resolvedType, acceptsArrayForm: hasArray, ...extra }
  }

  // Dereference $ref using top-level $defs
  if (prop.$ref != null) {
    if (!prop.$ref.startsWith('#/$defs/')) return { type: 'string', acceptsArrayForm: false }
    const refName = prop.$ref.slice('#/$defs/'.length)
    if (seen.has(refName)) return { type: 'string', acceptsArrayForm: false }
    const deferred = defs[refName]
    if (deferred != null) {
      const next = new Set(seen)
      next.add(refName)
      return resolveType(deferred, defs, next)
    }
    return { type: 'string', acceptsArrayForm: false } // unknown ref -> safe default
  }

  // A bare const is a literal (`-1`, `0`, `'auto'`), not a free-form value. Duration is
  // `string | -1 | 0` with no type on the consts; treating those as objects
  // makes the union an object flag and drops plain duration strings.
  if (prop.const !== undefined) {
    if (typeof prop.const === 'number') return { type: 'number', acceptsArrayForm: false }
    if (typeof prop.const === 'boolean') return { type: 'boolean', acceptsArrayForm: false }
    if (typeof prop.const === 'string') return { type: 'string', acceptsArrayForm: false, enumStrings: new Set([prop.const]) }
    return { type: 'string', acceptsArrayForm: false }
  }

  if (Array.isArray(prop.type)) {
    const types = prop.type.filter((t) => t !== 'null')
    if (types.length > 1) {
      return resolveType({ anyOf: types.map((t) => ({ type: t })) }, defs, seen)
    }
    if (types.length === 1) {
      return resolveType({ ...prop, type: types[0]! }, defs, seen)
    }
    return { type: 'string', acceptsArrayForm: false }
  }

  const rawType = prop.type

  if (rawType === 'array') return { type: 'array', acceptsArrayForm: false }
  if (rawType === 'boolean') return { type: 'boolean', acceptsArrayForm: false }
  if (rawType === 'integer' || rawType === 'number') return { type: 'number', acceptsArrayForm: false }
  if (rawType === 'object') return { type: 'object', acceptsArrayForm: false }
  if (rawType === 'string') return { type: 'string', acceptsArrayForm: false }

  // No type declared at all (e.g. `document`, `doc`): the spec accepts any JSON
  // value, including a plain string. Parse JSON when the value looks like it,
  // and keep the raw string otherwise.
  if (rawType === undefined) return { type: 'object', acceptsArrayForm: false, plainStringOk: true }

  // fallback for unrecognized type strings
  return { type: 'string', acceptsArrayForm: false }
}

/**
 * Extracts CLI argument definitions from a JSON Schema object.
 *
 * Each top-level property in `schema.properties` becomes a `SchemaArgDefinition`.
 * Routing is read from `x-found-in`; required status from `schema.required`.
 *
 * Returns an empty array if `schema` is not a valid JSON Schema object.
 */
export function extractSchemaArgs (schema: unknown, target?: AvailabilityTarget): SchemaArgDefinition[] {
  if (schema == null || typeof schema !== 'object') return []
  const s = target != null ? filterSchemaByAvailability(schema as Record<string, unknown>, target) : schema as Record<string, unknown>
  const properties = s['properties'] as Record<string, JsonSchemaProp> | undefined
  if (properties == null) return []
  const defs = (s['$defs'] ?? {}) as Record<string, JsonSchemaProp>

  const requiredKeys = new Set<string>(
    Array.isArray(s['required']) ? s['required'] as string[] : []
  )

  const entries = Object.entries(properties)
  const flagByKey = assignCliFlags(entries.map(([key]) => key))
  return entries.filter(([key]) => flagByKey.has(key)).map(([key, prop]) => {
    const { type, acceptsArrayForm, plainStringOk } = resolveType(prop, defs)
    const defaultValue = prop.default
    const isRequired = requiredKeys.has(key) && defaultValue === undefined
    const description = prop.description ?? ''
    const foundIn = prop['x-found-in'] as FoundIn | undefined

    // Sort fields: check if prop description or key suggests Sort semantics
    // (used by ES Sort body fields that need field:direction→object transformation)
    const isSortField = key === 'sort' && (foundIn === 'body' || foundIn === undefined)
    const enumValues = Array.isArray(prop.enum)
      ? prop.enum.filter((v): v is string => typeof v === 'string')
      : undefined

    return {
      schemaKey: key,
      cliFlag: flagByKey.get(key) as string,
      type,
      required: isRequired,
      ...(defaultValue !== undefined ? { defaultValue } : {}),
      description,
      ...(foundIn !== undefined ? { foundIn } : {}),
      ...(prop['x-body-root'] === true ? { bodyRoot: true } : {}),
      ...(acceptsArrayForm ? { acceptsArrayForm: true } : {}),
      ...(plainStringOk === true ? { plainStringOk: true } : {}),
      ...(isSortField ? { parseStyle: 'sort-pairs' as const } : {}),
      ...(enumValues != null && enumValues.length > 0 ? { enumValues } : {}),
    }
  })
}

/**
 * Builds a bidirectional mapping between CLI flag names and schema keys.
 */
export function buildFlagKeyMap (args: SchemaArgDefinition[]): FlagKeyMap {
  const toSchemaKey = new Map<string, string>()
  const toCliFlag = new Map<string, string>()
  for (const arg of args) {
    toSchemaKey.set(arg.cliFlag, arg.schemaKey)
    toCliFlag.set(arg.schemaKey, arg.cliFlag)
  }
  return { toSchemaKey, toCliFlag }
}

/** Reserved CLI flag names that schema keys must not collide with. */
const RESERVED_FLAGS = new Set(['help', 'json', 'config-file', 'use-context', 'command-profile', 'input-file'])

/**
 * Schema keys whose kebab-case name is a reserved Commander flag and cannot be exposed.
 * `help` is the cat.aliases column-list parameter; `--help` stays Commander's help.
 */
const KNOWN_RESERVED_FLAG_DROPS = new Set(['help'])

function isLeadingUnderscoreCollision (a: string, b: string): boolean {
  return toKebabCase(a) === toKebabCase(b) && a.startsWith('_') !== b.startsWith('_')
}

/**
 * Assigns a unique CLI flag to each schema key.
 * Leading-underscore collisions (`_version` vs `version`) keep the first-seen flag and prefix
 * the later key with `x-`. Other duplicate kebabs and reserved names still throw.
 * Returns no entry for keys in `KNOWN_RESERVED_FLAG_DROPS`.
 */
function assignCliFlags (keys: string[]): Map<string, string> {
  const flagByKey = new Map<string, string>()
  const keyByFlag = new Map<string, string>()
  for (const key of keys) {
    let flag = toKebabCase(key)
    if (RESERVED_FLAGS.has(flag)) {
      if (KNOWN_RESERVED_FLAG_DROPS.has(flag)) continue
      throw new Error(`Schema key "${key}" collides with reserved flag "--${flag}"`)
    }
    const first = keyByFlag.get(flag)
    if (first != null) {
      if (!isLeadingUnderscoreCollision(first, key)) {
        throw new Error(`Schema key "${key}" collides with existing CLI flag "--${flag}" (already mapped from "${first}")`)
      }
      flag = `x-${flag}`
      const taken = keyByFlag.get(flag)
      if (RESERVED_FLAGS.has(flag) || taken != null) {
        throw new Error(`Schema key "${key}" collides with existing CLI flag "--${flag}"${taken != null ? ` (already mapped from "${taken}")` : ''}`)
      }
    }
    keyByFlag.set(flag, key)
    flagByKey.set(key, flag)
  }
  return flagByKey
}

/**
 * Validates schema arguments for naming conflicts.
 * Throws on reserved flag collision or duplicate flags.
 *
 * `extractSchemaArgs` now performs this same check (throwing loudly on unreviewed collisions
 * before this function ever sees them), so on the production path this is unreachable for
 * `@elastic/schemas`-derived args. Kept as defense-in-depth for callers that hand-build
 * `SchemaArgDefinition[]` without going through `extractSchemaArgs`.
 */
export function validateSchemaArgs (args: SchemaArgDefinition[]): void {
  const seen = new Set<string>()
  for (const arg of args) {
    if (RESERVED_FLAGS.has(arg.cliFlag)) {
      throw new Error(`Schema key "${arg.schemaKey}" collides with reserved flag "--${arg.cliFlag}"`)
    }
    if (seen.has(arg.cliFlag)) {
      throw new Error(`Duplicate CLI flag collision: multiple schema keys map to "--${arg.cliFlag}"`)
    }
    seen.add(arg.cliFlag)
  }
}
