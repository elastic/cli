/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { Command } from 'commander'
import type { OptionValues } from 'commander'
import { readFileSync, writeSync } from 'node:fs'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { getResolvedConfig } from './config/store.ts'
import { extractSchemaArgs, validateSchemaArgs } from './lib/json-schema-args.ts'
import { isPlainObject } from './lib/type-guards.ts'
import type { SchemaArgDefinition } from './lib/json-schema-args.ts'
import { pickFields, parseFieldList, applyTemplate, TemplateAgainstPrimitiveError } from './lib/output-transform.ts'
import { withDeprecatedMarker } from './lib/deprecation.ts'
import { validateName, hasGlobalJsonFlag, configureErrorOutput, commandPath, isCommandAllowed, stripTransportMeta } from './factory-core.ts'
import type { AvailabilityTarget } from './lib/availability.ts'
import { filterSchemaByAvailability } from './lib/availability.ts'
import type { OpaqueCommandHandle, JsonValue, CommandConfig, ParsedResult, OptionDefinition, HandlerResult } from './factory-core.ts'
import type { CommandPolicy } from './config/types.ts'
import { RawJsonValue } from './factory-core.ts'
import { YamlResponse } from './lib/yaml-response.ts'

// Re-export from factory-core for backward compatibility
export {
  type CommandIntent,
  type OptionDefinition,
  type JsonValue,
  type HandlerResult,
  RawJsonValue,
  type ParsedResult,
  type CommandConfig,
  type GroupConfig,
  type OpaqueCommandHandle,
  isCommandAllowed,
  hideBlockedCommands,
  stripTransportMeta,
  configureJsonHelp,
  defineGroup,
  setHidden,
  isHidden,
  validateName,
  commandPath,
  configureErrorOutput,
} from './factory-core.ts'

let _outputMod: Promise<typeof import('./output.ts')> | null = null
function getOutput () {
  _outputMod ??= import('./output.js')
  return _outputMod
}

/**
 * Module-level stdin reader - swappable in tests via {@link _testSetStdinReader}.
 * Production default reads all of stdin synchronously using file descriptor 0,
 * which works cross-platform (Windows, Linux, macOS).
 */
let stdinReader: () => string = () => readFileSync(0, 'utf-8')

/**
 * Test-only seam: replaces the stdin reader with `fn` and returns a restore callback.
 * Always call the returned function in a `finally` block to avoid test pollution.
 *
 * @internal not part of the public API
 */
export function _testSetStdinReader (fn: () => string): () => void {
  const prev = stdinReader
  stdinReader = fn
  return () => { stdinReader = prev }
}

/**
 * Module-level TTY detector - swappable in tests via {@link _testSetIsTTY}.
 * Production default reads `process.stderr.isTTY`.
 */
let isTTYFn: () => boolean = () => process.stderr.isTTY === true

/**
 * Test-only seam: overrides the TTY detection function and returns a restore callback.
 * Always call the returned function in a `finally` block to avoid test pollution.
 *
 * @internal not part of the public API
 */
export function _testSetIsTTY (value: boolean): () => void {
  const prev = isTTYFn
  isTTYFn = () => value
  return () => { isTTYFn = prev }
}

/**
 * Module-level confirm reader - swappable in tests via {@link _testSetConfirmReader}.
 * Production default prompts on stderr and reads a line from stdin via readline.
 * `null` means use the real readline prompt.
 */
let confirmReader: (() => Promise<boolean>) | null = null

/**
 * Test-only seam: replaces the confirm reader with `fn` and returns a restore callback.
 * Always call the returned function in a `finally` block to avoid test pollution.
 *
 * @internal not part of the public API
 */
export function _testSetConfirmReader (fn: () => Promise<boolean>): () => void {
  const prev = confirmReader
  confirmReader = fn
  return () => { confirmReader = prev }
}

/** Error envelope for a prompt that cannot run without a TTY. Message lists the flags that replace it. */
export function ttyRequiredError (flags: readonly string[]): { error: { code: string; message: string } } {
  const named = flags.map((f) => f.startsWith('--') ? f : `--${f}`).join(', ')
  return {
    error: {
      code: 'confirmation_required',
      message: `Pass ${named} (not a TTY).`,
    },
  }
}

/** Prompts the user on stderr and reads one line from stdin to confirm a destructive action. */
async function promptConfirm (): Promise<boolean> {
  if (confirmReader != null) return confirmReader()
  return new Promise(resolve => {
    const rl = createInterface({ input: process.stdin, output: process.stderr })
    rl.question('This action is destructive. Continue? [y/N] ', answer => {
      rl.close()
      resolve(answer.trim().toLowerCase() === 'y')
    })
  })
}

/** converts a kebab-case option name to camelCase to match Commander's opts() keys */
function camelCase (s: string): string {
  return s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())
}

/** converts a Commander opts() key back to its kebab-case option name; inverse of {@link camelCase} */
function kebabCase (s: string): string {
  return s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
}

/**
 * Parses an ES `Sort` CLI value into the shape ES expects in a request body.
 *
 * The CLI help text advertises the URL-query grammar (`<field>:<direction>` pairs, comma-
 * separated), but the request body needs explicit objects per pair. Bare field names (no
 * colon) are kept as strings since ES accepts them directly.
 *
 * Examples:
 *   "views"                       → "views"
 *   "views:desc"                  → [{ views: "desc" }]
 *   "views,timestamp"             → ["views", "timestamp"]
 *   "views:desc,timestamp:asc"    → [{ views: "desc" }, { timestamp: "asc" }]
 *   "views,timestamp:desc"        → ["views", { timestamp: "desc" }]
 */
function parseSortPairs (value: string): string | Array<string | Record<string, string>> {
  const parts = parseFieldList(value)
  if (parts.length === 0) return value
  const transformed = parts.map((part): string | Record<string, string> => {
    const colonIdx = part.indexOf(':')
    if (colonIdx === -1) return part
    return { [part.slice(0, colonIdx).trim()]: part.slice(colonIdx + 1).trim() }
  })
  if (transformed.length === 1 && typeof transformed[0] === 'string') return transformed[0]
  return transformed
}

/**
 * Creates a parseArg function that accumulates repeated string flag values with comma separation.
 * Uses Commander's option value source tracking: first CLI occurrence replaces any default,
 * subsequent CLI occurrences append with a comma separator.
 */
function stringAccumulator (cmd: Command, attrName: string): (value: string, previous: string | undefined) => string {
  return (value: string, previous: string | undefined): string => {
    if (cmd.getOptionValueSource(attrName) === 'cli') return `${previous},${value}`
    return value
  }
}

/** Parses one `--flag` occurrence into array elements: JSON arrays as-is, anything else as a single element. */
function coerceToArray (raw: string): unknown[] {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : [parsed]
  } catch {
    return [raw]
  }
}

/** String query params that also accept a list, e.g. Kibana cases `tags`: `anyOf: [string, string[]]`. */
function isValueOrListQueryArg (arg: SchemaArgDefinition): boolean {
  return arg.type === 'string' && arg.acceptsArrayForm === true && arg.foundIn === 'query'
}

/**
 * Accumulates value-or-list query flags into a JSON array string. A JSON array of strings adds its
 * items; any other value is added as one raw string (`2024`, `a,b` and `{}` stay text).
 */
function queryListAccumulator (cmd: Command, attrName: string): (value: string, previous: string | undefined) => string {
  return (value: string, previous: string | undefined): string => {
    let items = [value]
    try {
      const parsed: unknown = JSON.parse(value)
      if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) items = parsed
    } catch { /* not JSON; keep the raw value */ }
    const seen: string[] = previous != null && cmd.getOptionValueSource(attrName) === 'cli' ? JSON.parse(previous) : []
    return JSON.stringify([...seen, ...items])
  }
}

/**
 * Accumulates repeated array-typed flags into a JSON array string.
 * First occurrence wraps a scalar (`abc` → `["abc"]`); later ones append.
 */
function arrayAccumulator (cmd: Command, attrName: string): (value: string, previous: string | undefined) => string {
  return (value: string, previous: string | undefined): string => {
    const items = coerceToArray(value)
    if (cmd.getOptionValueSource(attrName) === 'cli' && previous != null) {
      try {
        const prev = JSON.parse(previous)
        if (Array.isArray(prev)) return JSON.stringify([...prev, ...items])
      } catch { /* previous wasn't our JSON array; start fresh */ }
    }
    return JSON.stringify(items)
  }
}

/**
 * Creates a parseArg function that rejects repeated flag occurrences for singular-value options.
 * Wraps an optional inner parser (e.g. number coercion) and errors via Commander
 * if the option has already been set from the CLI.
 */
function singleValueGuard<T> (
  cmd: Command, attrName: string, flagDisplay: string, innerParse?: (val: string) => T,
): (value: string, previous: T | undefined) => T {
  return (value: string): T => {
    if (cmd.getOptionValueSource(attrName) === 'cli') {
      cmd.error(`option ${flagDisplay} cannot be specified more than once`)
    }
    return innerParse != null ? innerParse(value) : value as unknown as T
  }
}

/**
 * Validates all option definitions for a command.
 * @throws {Error} on short alias length, long name length, or duplicate name violations
 */
function validateOptions (options: import('./factory-core.ts').OptionDefinition[]): void {
  const seenLong = new Set<string>()
  const seenShort = new Set<string>()

  for (const opt of options) {
    if (opt.long.length < 2) {
      throw new Error(`invalid option long name ${JSON.stringify(opt.long)}: long names must be at least 2 characters`)
    }
    if (opt.short !== undefined && opt.short.length !== 1) {
      throw new Error(`invalid short alias ${JSON.stringify(opt.short)} for --${opt.long}: short aliases must be exactly one character`)
    }
    if (seenLong.has(opt.long)) throw new Error(`duplicate option long name: --${opt.long}`)
    seenLong.add(opt.long)
    if (opt.long === 'dry-run') throw new Error('option --dry-run is reserved')
    if (opt.long === 'no-validate') throw new Error('option --no-validate is reserved')
    // Commander stores the negated --no-validate flag under the synthetic 'validate' key;
    // reserve it so an author-defined 'validate' option cannot collide with that slot.
    if (opt.long === 'validate') throw new Error('option --validate is reserved')
    if (opt.short !== undefined) {
      if (seenShort.has(opt.short)) throw new Error(`duplicate option short alias: -${opt.short}`)
      seenShort.add(opt.short)
    }
  }
}

/**
 * Validates the `input` field at definition time.
 * `input` must be a plain object with a `properties` key (JSON Schema), or undefined.
 */
function validateInput (name: string, input: unknown): void {
  if (input === undefined) return
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error(`command ${JSON.stringify(name)}: input must be a JSON Schema object`)
  }
  const obj = input as Record<string, unknown>
  // Must look like a JSON Schema object: either type:'object' or a properties key.
  // This catches accidental plain objects like { index: 'my-index' } which would silently validate everything.
  if (obj['type'] !== 'object' && obj['properties'] == null) {
    throw new Error(`command ${JSON.stringify(name)}: input must be a JSON Schema object with type: 'object' or a properties key`)
  }
}

function isJsonSchemaInput (input: unknown): input is Record<string, unknown> {
  return input !== undefined && input !== null && typeof input === 'object' && !Array.isArray(input)
}

/**
 * Configures `--help --json` on a leaf command to emit the JSON Schema.
 * Uses synchronous writes to prevent truncation on large schemas.
 */
function configureHelpWithSchema (
  cmd: OpaqueCommandHandle,
  inputSchema: Record<string, unknown> | undefined,
  target?: AvailabilityTarget,
): void {
  const origHelp = cmd.createHelp()
  cmd.configureHelp({
    formatHelp: (thisCmd, helper) => {
      if (hasGlobalJsonFlag(thisCmd)) {
        const filteredSchema = inputSchema != null ? filterSchemaByAvailability(inputSchema, target) : undefined
        const jsonSchema = filteredSchema != null
          ? stripTransportMeta(filteredSchema as JsonValue)
          : undefined
        return jsonSchema != null ? JSON.stringify(jsonSchema) + '\n' : ''
      }
      return origHelp.formatHelp(thisCmd, helper)
    }
  })
  // The JSON schema for commands like `es search` exceeds 64 KB.  Commander
  // passes the formatted string to writeOut (process.stdout.write by default),
  // which is async; process.exit() fires immediately afterwards and discards
  // the unflushed buffer, truncating the output.
  //
  // We override writeOut to write synchronously instead.  Node.js (libuv) puts
  // pipe file-descriptors into non-blocking mode once process.stdout is
  // initialised, so a bare writeSync would also stop at the pipe-buffer limit;
  // setBlocking(true) restores blocking mode first.
  cmd.configureOutput({
    writeOut: (str) => {
      ;(process.stdout as NodeJS.WriteStream & { _handle?: { setBlocking?: (b: boolean) => void } })
        ._handle?.setBlocking?.(true)
      writeSync(1, str)
    },
  })
}

/**
 * Parses `raw` as JSON, routing errors through Commander's error handler.
 * `source` is the error prefix shown to the user (e.g. `'--input-file'` or `'stdin'`).
 * Returns `never` on any error path via `cmd.error()`.
 */
function parseJsonContent (raw: string, source: string, cmd: OpaqueCommandHandle): unknown {
  if (raw.trim().length === 0) {
    return cmd.error(`${source}: invalid JSON: empty content`)
  }
  try {
    return JSON.parse(raw)
  } catch (e) {
    return cmd.error(`${source}: invalid JSON: ${(e as SyntaxError).message}`)
  }
}

/**
 * Writes to stderr through Commander's `configureOutput().writeErr` channel rather than
 * calling `process.stderr.write` directly. This is the same channel `cmd.error()` and
 * tests (via `cmd.configureOutput({ writeErr })`) already use, so error output is never
 * lost to a global stream patch racing across the CJS/ESM boundary (see #455).
 *
 * Note: `writeOut` is intentionally NOT migrated here. {@link configureHelpWithSchema}
 * already overrides `writeOut` on every command for `--help` truncation, so routing
 * regular handler output through it would change unrelated write semantics.
 */
function writeErr (cmd: OpaqueCommandHandle, str: string): void {
  const write = cmd.configureOutput().writeErr ?? ((s: string) => process.stderr.write(s))
  write(str)
}

/**
 * Writes a failure to stderr as `{"error": {...}}` under `--json`, or `Error: <message>`
 * otherwise. Exit/throw semantics differ per call site, so they stay with the caller.
 */
function emitError (cmd: OpaqueCommandHandle, jsonFormat: unknown, error: { code: string, message: string, [extra: string]: unknown }): void {
  writeErr(cmd, jsonFormat === true ? JSON.stringify({ error }) + '\n' : `Error: ${error.message}\n`)
}

function isErrorResult (value: JsonValue): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'error' in value &&
    typeof value.error === 'object' &&
    value.error !== null &&
    !Array.isArray(value.error) &&
    'code' in value.error &&
    typeof value.error.code === 'string'
  )
}

/**
 * Coerces a string to a number, returning undefined if not a valid number.
 */
function coerceNumber (val: string): number | undefined {
  if (val.trim() === '') return undefined
  const n = Number(val)
  return isNaN(n) ? undefined : n
}

/** Coerces a `--<flag>` value to a number, failing through Commander when it is not numeric. */
function parseNum (cmd: Command, flag: string, val: string): number {
  const n = coerceNumber(val)
  if (n === undefined) cmd.error(`option --${flag}: expected a number, got: ${val}`)
  return n!
}

/** Maps Commander's camelCase opts back to the kebab-case keys handlers read from `parsed.options`. */
function collectOptions (optDefs: OptionDefinition[], allRaw: OptionValues): Record<string, string | number | boolean> {
  const options: Record<string, string | number | boolean> = {}

  for (const opt of optDefs) {
    const rawKey = camelCase(opt.long)
    const rawVal = allRaw[rawKey]
    if (opt.type === 'boolean') {
      options[opt.long] = rawVal === true
    } else if (rawVal !== undefined) {
      // number coercion already done by parseArg; string values passed through as-is
      options[opt.long] = rawVal as string | number
    }
  }

  // 'validate' is Commander's synthetic affirmative for --no-validate; prevent it from
  // leaking into user-facing parsed.options (noValidate is the negation key, also excluded)
  const noValidateKeys = new Set(['noValidate', 'validate'])
  const declaredKeys = new Set(optDefs.map((o) => camelCase(o.long)))
  for (const [camelKey, val] of Object.entries(allRaw)) {
    if (!declaredKeys.has(camelKey) && !noValidateKeys.has(camelKey) && (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean')) {
      options[kebabCase(camelKey)] = val
    }
  }

  return options
}

/** Reads JSON input from `--input-file` or piped stdin, then applies the command's `inputTransform`. */
function readInput (cmd: Command, config: CommandConfig): unknown {
  let inputValue: unknown
  const filePath = cmd.getOptionValue('inputFile') as string | undefined
  if (filePath !== undefined) {
    let fileContent: string
    if (filePath === '-') {
      fileContent = stdinReader()
    } else {
      try {
        fileContent = readFileSync(filePath, 'utf-8')
      } catch {
        return cmd.error(`--input-file: file not found: ${filePath}`)
      }
    }
    inputValue = parseJsonContent(fileContent, '--input-file', cmd)
  } else if (!process.stdin.isTTY) {
    // EAGAIN / EBADF can occur in IDE terminals (Cursor, VS Code integrated
    // terminal) and some CI environments where stdin is set to non-blocking
    // mode but no data is piped. Treat these as "no stdin data" rather than
    // crashing with an unhandled exception.
    let raw: string
    try {
      raw = stdinReader()
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'EAGAIN' || code === 'EBADF') {
        raw = ''
      } else {
        throw err
      }
    }
    if (raw.trim().length > 0) {
      inputValue = parseJsonContent(raw, 'stdin', cmd)
    }
  }
  if (config.inputTransform != null && inputValue !== undefined) {
    inputValue = config.inputTransform(inputValue)
  }
  return inputValue
}

interface MergedInput {
  input: unknown
  rawBodyValues: Record<string, RawJsonValue>
  sortParsedKeys: Set<string>
  /** The command's positional fills input fields, so a JSON root that is not an object is rejected, null included. */
  strictRoot: boolean
}

/** Merges schema-derived CLI flag values over the JSON input; flags win. */
function mergeFlagsIntoInput (
  cmd: Command, jsonInput: unknown, schemaArgs: SchemaArgDefinition[], allRaw: OptionValues,
  positionalArg?: CommandConfig['positionalArg'],
  repeatableQueryLists = false,
): MergedInput {
  let inputValue = jsonInput
  const rawBodyValues: Record<string, RawJsonValue> = {}
  const sortParsedKeys = new Set<string>()

  // collect CLI arg values and merge over JSON input
  const cliInput: Record<string, unknown> = {}
  for (const arg of schemaArgs) {
    // Commander stores kebab-case flags as camelCase keys in opts()
    const camelKey = camelCase(arg.cliFlag)
    const raw = allRaw[camelKey]
    if (raw === undefined) continue
    // boolean coercion: --flag (no value) -> true, --flag false -> false
    if (arg.type === 'boolean') {
      cliInput[arg.schemaKey] = raw !== 'false'
    } else if (repeatableQueryLists && isValueOrListQueryArg(arg)) {
      const items = JSON.parse(raw as string) as string[]
      cliInput[arg.schemaKey] = items.length === 1 ? items[0] : items
    } else if (arg.type === 'array') {
      try {
        const parsed = JSON.parse(raw as string)
        cliInput[arg.schemaKey] = Array.isArray(parsed) ? parsed : [parsed]
      } catch {
        cliInput[arg.schemaKey] = [raw]
      }
      const value = cliInput[arg.schemaKey]
      if (arg.foundIn === 'body' || arg.foundIn === undefined) {
        rawBodyValues[arg.schemaKey] = new RawJsonValue(JSON.stringify(value), value)
      }
    } else if (arg.type === 'object') {
      const text = raw as string
      // Sort stays on field:direction syntax unless the value is already JSON.
      if (
        arg.parseStyle === 'sort-pairs' &&
        arg.foundIn === 'body' &&
        !/^\s*[{[]/.test(text)
      ) {
        cliInput[arg.schemaKey] = parseSortPairs(text)
        sortParsedKeys.add(arg.schemaKey)
      } else {
        try {
          const parsed = JSON.parse(text)
          cliInput[arg.schemaKey] = parsed
          if (arg.foundIn === 'body' || arg.foundIn === undefined) {
            rawBodyValues[arg.schemaKey] = new RawJsonValue(text, parsed)
          }
        } catch {
          // Typeless properties, and object-or-string unions, accept a plain
          // string. A value that starts like JSON still has to parse, so
          // malformed objects do not ship.
          if (arg.plainStringOk === true && arg.acceptsArrayForm === true && text.includes(',')) {
            cliInput[arg.schemaKey] = text.split(',').map((s) => s.trim()).filter((s) => s.length > 0)
          } else if (arg.plainStringOk === true && !/^\s*[{["]/.test(text)) {
            cliInput[arg.schemaKey] = text
          } else {
            parseJsonContent(text, `--${arg.cliFlag}`, cmd)
          }
        }
      }
    } else if (
      arg.parseStyle === 'sort-pairs' &&
      arg.foundIn === 'body' &&
      typeof raw === 'string'
    ) {
      // ES `Sort` body fields: the help text advertises `<field>:<direction>` pairs
      // (the URL query grammar), but in the request body ES expects
      // `[{"field": "direction"}, ...]`. Parse the colon syntax into that shape.
      cliInput[arg.schemaKey] = parseSortPairs(raw)
      sortParsedKeys.add(arg.schemaKey)
    } else if (
      arg.type === 'string' &&
      arg.acceptsArrayForm === true &&
      arg.foundIn === 'body' &&
      typeof raw === 'string' &&
      raw.includes(',')
    ) {
      // JSON bodies need an array for `anyOf(T, array(T))` fields like `fields`; ES
      // does not split CSV strings inside bodies (it only does so in path and query).
      // Users whose individual field values contain literal commas can pass a
      // pre-built JSON array via `--input-file` instead.
      cliInput[arg.schemaKey] = raw.split(',').map((s) => s.trim()).filter((s) => s.length > 0)
    } else {
      // string, number (already coerced by parseArg), enum
      cliInput[arg.schemaKey] = raw
    }
  }

  // A positional that fills input fields (inputKey or toInput) stands in for their flags: it wins over JSON input
  // like a flag, and giving it with the flag of a field it fills is an error rather than a silent precedence.
  const positionalInput = cmd.processedArgs[0] as string | undefined
  const fromPositional = positionalInput === undefined
    ? undefined
    : positionalArg?.toInput != null
      ? positionalArg.toInput(positionalInput)
      : positionalArg?.inputKey != null ? { [positionalArg.inputKey]: positionalInput } : undefined
  for (const key of Object.keys(fromPositional ?? {})) {
    if (key in cliInput) {
      const flag = schemaArgs.find((a) => a.schemaKey === key)?.cliFlag ?? key
      return cmd.error(`pass ${positionalArg!.name} either as an argument or as --${flag}, not both`)
    }
  }
  Object.assign(cliInput, fromPositional)

  // For those commands, a root that is not an object (null, 42, [], ...) stays as given so validation rejects it;
  // merging would turn it into an object that passes and sends a request. Other commands keep merging into any
  // root, as they always have.
  const strictRoot = positionalArg?.toInput != null || positionalArg?.inputKey != null
  if (Object.keys(cliInput).length > 0 && (!strictRoot || inputValue === undefined || isPlainObject(inputValue))) {
    inputValue = { ...(inputValue as Record<string, unknown> ?? {}), ...cliInput }
  }

  // always validate against the schema, even when no input was provided,
  // so that missing required fields are caught by AJV
  if (inputValue === undefined) inputValue = {}

  return { input: inputValue, rawBodyValues, sortParsedKeys, strictRoot }
}

/** Fails the invocation when the config's command policy blocks this command. */
function enforceCommandPolicy (cmd: Command, policy: CommandPolicy | undefined, jsonFormat: unknown): void {
  if (policy == null) return
  // commandPath returns e.g. "elastic elasticsearch search"; strip root program name and dot-join
  const parts = commandPath(cmd).split(' ')
  // if mounted under a root program (e.g. "elastic"), strip that first segment
  const dotPath = (parts.length > 1 ? parts.slice(1) : parts).join('.')
  if (!isCommandAllowed(dotPath, policy)) {
    if (jsonFormat === true) {
      emitError(cmd, jsonFormat, {
        code: 'command_blocked',
        message: `command "${dotPath}" is not allowed by the current policy`,
      })
      throw Object.assign(new Error('command_blocked'), { exitCode: 1 })
    }
    cmd.error(`command "${dotPath}" is not allowed by the current policy`)
  }
}

/**
 * Closes the input root (`additionalProperties: false`) unless the schema sets it already.
 * Only the root is closed; nested values keep their existing validation. Properties that
 * availability filtering removed from `schema` are re-added as `{}` because the ES builder
 * still sends them, so they must stay accepted rather than become "unknown".
 */
function closeInputRoot (schema: Record<string, unknown>, fullInput: Record<string, unknown> | undefined): Record<string, unknown> {
  if (schema['additionalProperties'] !== undefined) return schema
  const props = { ...(schema['properties'] as Record<string, unknown> | undefined) }
  for (const key of Object.keys((fullInput?.['properties'] as Record<string, unknown> | undefined) ?? {})) {
    if (!(key in props)) props[key] = {}
  }
  return { ...schema, properties: props, additionalProperties: false }
}

/** Validates merged input with AJV and returns it with schema defaults applied; fails the invocation on errors. */
async function validateAgainstSchema (
  cmd: Command, schema: Record<string, unknown>, schemaArgs: SchemaArgDefinition[], merged: MergedInput, jsonFormat: unknown,
  config: CommandConfig,
): Promise<unknown> {
  const { validateWithJsonSchema, formatValidationErrors } = await import('./lib/ajv-validate.js')

  // Relax schema for sort-pairs and x-found-in: body object/array fields, regardless
  // of input source (CLI flag, stdin, or --input-file):
  // - sort-pairs: parsed to [{field: dir}] which won't match string schema
  // - body object/array fields: full DSL (e.g. query, _source) may not match strict schema
  // Fields with no x-found-in are validated strictly.
  let validationSchema: Record<string, unknown> = schema
  const relaxFields = schemaArgs.filter(
    (a) =>
      merged.sortParsedKeys.has(a.schemaKey) ||
      (a.foundIn === 'body' && (a.type === 'object' || a.type === 'array'))
  )
  if (relaxFields.length > 0 && typeof schema['properties'] === 'object') {
    const props = { ...(schema['properties'] as Record<string, unknown>) }
    for (const f of relaxFields) {
      if (f.schemaKey in props) {
        // Accept any value for these relaxed fields
        props[f.schemaKey] = {}
      }
    }
    validationSchema = { ...schema, properties: props }
  }

  if (config.rejectUnknownKeys === true) validationSchema = closeInputRoot(validationSchema, config.input)

  // validateWithJsonSchema reads null as "no input" (an empty config file parses to null), so a JSON null
  // would pass a schema whose fields are all optional and silently drop the positional.
  const result: ReturnType<typeof validateWithJsonSchema> = merged.strictRoot && merged.input === null
    ? { success: false, errors: [{ code: 'type', path: '(root)', path_array: [], message: 'must be object' }] }
    : validateWithJsonSchema(validationSchema, merged.input)

  if (!result.success) {
    if (jsonFormat === true) {
      emitError(cmd, jsonFormat, {
        code: 'input_validation_failed',
        message: `Input validation failed with ${result.errors.length} issue(s)`,
        // Emit path as an array of keys, not a dotted string
        issues: result.errors.map(e => ({ code: e.code, path: e.path_array, message: e.message }))
      })
      // throw to prevent handler execution - mirrors cmd.error() behaviour
      throw Object.assign(new Error('input_validation_failed'), { exitCode: 1 })
    }
    return cmd.error(`input validation failed:\n${formatValidationErrors(result.errors)}`)
  }

  return result.data
}

/** Prints the dry-run summary that replaces the handler call. */
function writeDryRun (allRaw: OptionValues): void {
  if (allRaw.json) {
    const validationSkipped = allRaw['validate'] === false
    process.stdout.write(JSON.stringify({ success: true, ...(validationSkipped ? { validationSkipped: true } : {}) }) + '\n')
  } else {
    const validationNote = allRaw['validate'] === false ? ' (validation skipped)' : ''
    process.stdout.write(`dry run: inputs valid${validationNote}, no action performed\n`)
  }
}

/** Prompts for confirmation of a destructive command run without `--yes`; fails the invocation unless confirmed. */
async function confirmDestructive (cmd: Command, jsonFormat: unknown, warning?: string): Promise<void> {
  const tty = isTTYFn()
  if (!tty || !(await promptConfirm())) {
    const base = tty ? 'Aborted.' : 'Pass --yes to confirm this destructive action.'
    emitError(cmd, jsonFormat, {
      code: 'confirmation_required',
      message: warning != null ? `${base} ${warning}` : base,
    })
    throw Object.assign(new Error('confirmation_required'), { exitCode: 1 })
  }
}

/** Writes the handler result: error envelope, `--output-fields` / `--output-template`, JSON, or text. */
async function renderResult (
  cmd: Command, config: CommandConfig, handlerResult: HandlerResult, parsed: ParsedResult, allRaw: OptionValues,
): Promise<void> {
  const jsonFormat = allRaw.json
  const { renderText, formatHandlerError } = await getOutput()
  assert(handlerResult !== undefined, `command ${JSON.stringify(config.name)}: handler must return a JsonValue`)

  // A YAML body is printed verbatim by default; `--json` parses it into structured JSON that then
  // flows through the normal field-selection / template / JSON-output pipeline below.
  let result: JsonValue
  if (handlerResult instanceof YamlResponse) {
    if (jsonFormat !== true) {
      const text = handlerResult.text
      process.stdout.write(text.endsWith('\n') ? text : text + '\n')
      return
    }
    const { parse: parseYaml } = await import('yaml')
    try {
      result = parseYaml(handlerResult.text) as JsonValue
    } catch {
      // Multi-doc manifests (k8s `---` separators) throw; keep the raw body so --json still exits 0.
      result = handlerResult.text
    }
  } else {
    result = handlerResult
  }

  if (isErrorResult(result)) {
    if (jsonFormat === true) {
      writeErr(cmd, JSON.stringify(result) + '\n')
    } else {
      writeErr(cmd, `Error: ${formatHandlerError(result)}\n`)
    }
    process.exitCode = 1
  } else {
    const fieldsRaw = allRaw.outputFields as string | undefined
    const templateRaw = allRaw.outputTemplate as string | undefined
    let output = result
    if (fieldsRaw != null) {
      output = pickFields(output, parseFieldList(fieldsRaw))
    }
    if (templateRaw != null) {
      try {
        process.stdout.write(applyTemplate(output, templateRaw))
      } catch (err) {
        if (err instanceof TemplateAgainstPrimitiveError) {
          emitError(cmd, jsonFormat, { code: 'output_template_error', message: err.message })
          process.exitCode = 1
        } else {
          throw err
        }
      }
    } else if (jsonFormat === true) {
      process.stdout.write(JSON.stringify(output) + '\n')
    } else if (config.formatOutput !== undefined) {
      process.stdout.write(await config.formatOutput(output, parsed))
    } else {
      process.stdout.write(renderText(output))
    }
  }
}

/**
 * Creates a leaf command from a declarative config and returns an opaque handle.
 *
 * The returned handle can be:
 * - registered with the CLI program via `program.addCommand(handle)`
 * - added to a command group via {@link defineGroup}
 *
 * When `config.input` is a JSON Schema object, the factory:
 * 1. Extracts CLI flags from `input.properties` via `extractSchemaArgs`
 * 2. Registers each property as a Commander option
 * 3. Validates input with AJV (lazy-loaded) before calling the handler
 *
 * **Lifecycle** (on invocation):
 * 1. Commander parses raw argv into typed option values
 * 2. Number options are coerced and validated inline by parseArg; errors exit before the handler
 * 3. Required option absence is detected by Commander; exits with a structured error
 * 4. If `input` is a JSON Schema and JSON data is provided, it is validated with AJV;
 *    on failure, an error is emitted and the handler is never invoked
 * 5. Handler is invoked with a {@link ParsedResult} containing coerced options and parsed input
 *
 * @example
 * ```ts
 * const healthCmd = defineCommand({
 *   name: 'health',
 *   description: 'Check cluster health status',
 *   options: [
 *     { long: 'verbose', short: 'v', type: 'boolean', description: 'Show detailed output' },
 *     { long: 'timeout', type: 'number', description: 'Timeout in seconds', defaultValue: 30 },
 *   ],
 *   handler: (parsed) => {
 *     // parsed.options['verbose'] is boolean
 *     // parsed.options['timeout'] is number (default: 30)
 *   },
 * })
 * ```
 */
export function defineCommand (config: CommandConfig): OpaqueCommandHandle {
  validateName(config.name, 'command')
  validateOptions(config.options ?? [])
  validateInput(config.name, config.input)
  // --input-file is reserved when input is a schema; catch collision at definition time
  if (isJsonSchemaInput(config.input) && config.options?.some((o) => o.long === 'input-file')) {
    throw new Error(`command ${JSON.stringify(config.name)}: option --input-file is reserved when input is enabled`)
  }

  const cmd = new Command(config.name)
  cmd.description(withDeprecatedMarker(config.description, config.deprecated))
  configureErrorOutput(cmd)
  cmd.configureOutput({
    outputError: (str, write) => {
      const msg = str.replace(/^error:\s*/i, '').trimEnd()
      if (hasGlobalJsonFlag(cmd)) {
        process.stderr.write(JSON.stringify({ error: { code: 'input_validation_failed', message: msg } }) + '\n')
        process.exitCode = 1
        return
      }
      const path = commandPath(cmd)
      write(`Error: ${msg}\n\nUsage: ${path} ${cmd.usage()}\n\nRun "${path} --help" for more information.\n`)
    },
  })

  if (config.positionalArg != null) {
    const placeholder = config.positionalArg.required !== false
      ? `<${config.positionalArg.name}>`
      : `[${config.positionalArg.name}]`
    cmd.argument(placeholder, config.positionalArg.description)
  }

  const optDefs = config.options ?? []

  for (const opt of optDefs) {
    const flag = opt.short != null ? `-${opt.short}, --${opt.long}` : `--${opt.long}`
    const register = opt.required === true ? cmd.requiredOption.bind(cmd) : cmd.option.bind(cmd)

    if (opt.type === 'boolean') {
      register(flag, opt.description)
    } else if (opt.type === 'number') {
      // <number> placeholder communicates type in help text; parseArg coerces and validates inline
      const flagWithArg = `${flag} <number>`
      const attrName = camelCase(opt.long)
      register(flagWithArg, opt.description, singleValueGuard(cmd, attrName, `--${opt.long}`, (val) => parseNum(cmd, opt.long, val)), opt.defaultValue as number | undefined)
    } else {
      // string options: accumulate repeated values with comma separation
      const attrName = camelCase(opt.long)
      register(`${flag} <string>`, opt.description, stringAccumulator(cmd, attrName), opt.defaultValue !== undefined ? String(opt.defaultValue) : undefined)
    }
  }

  // schema-derived CLI options (registered before --input-file so help text order is correct)
  // Single filtered schema so flags, help, and runtime validation agree on availability.
  const effectiveInput = isJsonSchemaInput(config.input) ? filterSchemaByAvailability(config.input, config.target) : undefined
  let schemaArgs: SchemaArgDefinition[] = []
  if (isJsonSchemaInput(config.input)) {
    schemaArgs = extractSchemaArgs(effectiveInput, config.target)
    validateSchemaArgs(schemaArgs)
    for (const arg of schemaArgs) {
      const suffix = arg.required
        ? '(required)'
        : arg.defaultValue !== undefined ? `(default: ${JSON.stringify(arg.defaultValue)})` : undefined
      const csvNote = arg.acceptsArrayForm === true && arg.foundIn === 'body'
        ? 'Accepts a comma-separated list; use --input-file with a JSON array for values that contain commas.'
        : undefined
      const desc = [withDeprecatedMarker(arg.description, arg.deprecated), csvNote, suffix].filter(Boolean).join(' ')
      if (arg.type === 'boolean') {
        // booleans omit the suffix; flag-style convention makes it clear
        cmd.option(`--${arg.cliFlag} [value]`, withDeprecatedMarker(arg.description, arg.deprecated))
      } else if (arg.type === 'number') {
        const attrName = camelCase(arg.cliFlag)
        cmd.option(`--${arg.cliFlag} <number>`, desc, singleValueGuard(cmd, attrName, `--${arg.cliFlag}`, (val) => parseNum(cmd, arg.cliFlag, val)))
      } else if (arg.type === 'object') {
        const attrName = camelCase(arg.cliFlag)
        cmd.option(`--${arg.cliFlag} <json>`, desc, singleValueGuard<string>(cmd, attrName, `--${arg.cliFlag}`))
      } else if (arg.type === 'array') {
        const attrName = camelCase(arg.cliFlag)
        cmd.option(`--${arg.cliFlag} <value>`, desc, arrayAccumulator(cmd, attrName))
      } else if (arg.type === 'enum') {
        const attrName = camelCase(arg.cliFlag)
        cmd.option(`--${arg.cliFlag} <value>`, desc, singleValueGuard<string>(cmd, attrName, `--${arg.cliFlag}`))
      } else if (config.repeatableQueryLists === true && isValueOrListQueryArg(arg)) {
        const attrName = camelCase(arg.cliFlag)
        cmd.option(`--${arg.cliFlag} <string>`, desc, queryListAccumulator(cmd, attrName))
      } else {
        // string: accumulate repeated values with comma separation
        const attrName = camelCase(arg.cliFlag)
        cmd.option(`--${arg.cliFlag} <string>`, desc, stringAccumulator(cmd, attrName))
      }
    }

  }
  // Read-only (GET/HEAD) commands with an empty input schema (e.g. `es info`)
  // take no input at all, so --input-file and --dry-run would be no-ops; hide
  // them (#378). Write commands keep --input-file even with an empty schema
  // because loose schemas pass the whole file through as the request body.
  const inputIsEmptyObject = isJsonSchemaInput(effectiveInput) &&
    Object.keys((effectiveInput as { properties?: Record<string, unknown> }).properties ?? {}).length === 0
  const hideNoInputFlags = config.readOnly === true && inputIsEmptyObject
  if (isJsonSchemaInput(config.input) && !hideNoInputFlags) {
    cmd.option('--input-file <path>', 'path to a JSON file to use as command input')
  }

  const schemaClaimsDryRun = schemaArgs.some((a) => a.cliFlag === 'dry-run')
  if (!schemaClaimsDryRun && !hideNoInputFlags) {
    cmd.option('--dry-run', 'validate all inputs and exit without performing any action')
  }
  if (isJsonSchemaInput(config.input) && !hideNoInputFlags) {
    cmd.option('--no-validate', 'skip input validation and send the request as-is')
  }

  if (config.intent?.destructive === true || config.intent?.requiresConfirmation === true) {
    cmd.option('--yes', 'confirm destructive action without prompting')
  }

  // Agents read `--help --json` to learn valid input, so it must show the closed root too.
  const helpSchema = !isJsonSchemaInput(effectiveInput) ? undefined
    : config.rejectUnknownKeys === true ? closeInputRoot(effectiveInput, config.input)
      : effectiveInput
  configureHelpWithSchema(cmd, helpSchema, config.target)

  Object.defineProperty(cmd, '_commandConfig', {
    value: { config, schemaArgs },
    writable: false,
    enumerable: false,
  })

  cmd.action(async () => {
    const allRaw = cmd.optsWithGlobals()
    const jsonFormat = allRaw.json
    const options = collectOptions(optDefs, allRaw)
    const merged = isJsonSchemaInput(config.input)
      ? mergeFlagsIntoInput(cmd, readInput(cmd, config), schemaArgs, allRaw, config.positionalArg, config.repeatableQueryLists === true)
      : undefined

    const positionalValue = config.positionalArg != null
      ? (cmd.processedArgs[0] as string | undefined)
      : undefined

    const resolvedConfig = getResolvedConfig()
    enforceCommandPolicy(cmd, resolvedConfig?.commands, jsonFormat)

    const parsed: ParsedResult = {
      options,
      ...(resolvedConfig != null ? { config: resolvedConfig } : {}),
      ...(positionalValue !== undefined ? { arg: positionalValue } : {})
    }

    if (merged !== undefined) {
      assert(effectiveInput !== undefined, `command ${JSON.stringify(config.name)}: input must be a JSON Schema object`)
      // --no-validate skips schema validation and sends the input as-is (#530 escape
      // hatch): neutralizes false rejections when the shipped schema is stricter than the
      // target server (e.g. a new enum value or tightened type on a top-level scalar param).
      const input = allRaw['validate'] !== false
        ? await validateAgainstSchema(cmd, effectiveInput, schemaArgs, merged, jsonFormat, config)
        : merged.input
      parsed.input = input as Record<string, unknown>
      if (Object.keys(merged.rawBodyValues).length > 0) {
        parsed.rawBodyValues = merged.rawBodyValues
      }
    }

    if (allRaw['dryRun'] === true) return writeDryRun(allRaw)
    const warning = config.intent?.warning
    const tty = isTTYFn()
    // --json errors are one JSON object on stderr. A plain warning line in front of that
    // breaks callers that parse the whole stream.
    if (warning != null && (jsonFormat !== true || tty)) process.stderr.write(`${warning}\n`)
    // await only when a prompt is possible so callers of the synchronous parse() still reach the handler in the same tick
    if ((config.intent?.destructive === true || config.intent?.requiresConfirmation === true) && allRaw['yes'] !== true) {
      await confirmDestructive(cmd, jsonFormat, jsonFormat === true ? warning : undefined)
    }
    // Same rule as intent warnings: keep noninteractive --json stderr parseable.
    if (config.deprecated != null && config.deprecated !== '' && (jsonFormat !== true || tty)) {
      writeErr(cmd, `Warning: ${config.name} is deprecated: ${config.deprecated}.\n`)
    }

    const handlerResult = await config.handler(parsed)
    await renderResult(cmd, config, handlerResult, parsed, allRaw)
  })

  return cmd
}
