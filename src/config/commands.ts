/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * `elastic config ...` command tree.
 *
 * Unlike the cloud/stack commands, these do not require a resolved config; they
 * *author* it. The CLI entrypoint skips the config-loading preAction hook for
 * any command whose ancestor group is "config" (see {@link ../cli.ts}).
 *
 * Secrets are stored in the OS keychain (via {@link SecretStore}) when one is
 * available. The YAML then contains `$(keychain:...)` resolver expressions
 * rather than the raw secret. If no keychain is available, or the user passes
 * `--inline-secrets`, the secret is written inline and the file is chmod'd to
 * 0600 with a warning surfaced to the user.
 */

import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { inferCounterpartUrl } from './infer-url.ts'
import { warnIfPlaintext } from '../lib/http-core.ts'
import { defineCommand, defineGroup, ttyRequiredError } from '../factory.ts'
import type { JsonValue, OpaqueCommandHandle } from '../factory.ts'
import {
  readRawConfig,
  writeConfig,
  upsertContext,
  removeContext,
  setCurrentContext,
  extractContext,
  hasInlineSecrets,
  resolveConfigPath,
  type RawContext,
} from './writer.ts'
import { getSecretStore, type SecretStore } from './secret-store.ts'
import { ContextSchema } from './schema.ts'

const KEYCHAIN_SERVICE = 'elastic-cli'

/** Secret flags supported on `context add` / `context edit --set`. */
interface SecretField {
  /** CLI flag name (no leading --) */
  flag: string
  /** Dotted path in the context where the secret lives (e.g. `elasticsearch.auth.api_key`) */
  path: string[]
  description: string
}

/** Non-secret URL / username flags. */
interface PlainField {
  flag: string
  path: string[]
  description: string
}

const SECRET_FIELDS: SecretField[] = [
  { flag: 'es-api-key',      path: ['elasticsearch', 'auth', 'api_key'],  description: 'Elasticsearch API key' },
  { flag: 'es-password',     path: ['elasticsearch', 'auth', 'password'], description: 'Elasticsearch password' },
  { flag: 'kb-api-key',      path: ['kibana', 'auth', 'api_key'],         description: 'Kibana API key' },
  { flag: 'kb-password',     path: ['kibana', 'auth', 'password'],        description: 'Kibana password' },
  { flag: 'cloud-api-key',   path: ['cloud', 'auth', 'api_key'],          description: 'Elastic Cloud API key' },
]

const PLAIN_FIELDS: PlainField[] = [
  { flag: 'es-url',       path: ['elasticsearch', 'url'],           description: 'Elasticsearch URL' },
  { flag: 'es-username',  path: ['elasticsearch', 'auth', 'username'], description: 'Elasticsearch username (pair with --es-password)' },
  { flag: 'kb-url',       path: ['kibana', 'url'],                  description: 'Kibana URL' },
  { flag: 'kb-username',  path: ['kibana', 'auth', 'username'],     description: 'Kibana username (pair with --kb-password)' },
  { flag: 'cloud-url',    path: ['cloud', 'url'],                   description: 'Elastic Cloud API URL' },
]

/**
 * Pulls the `--config-file` flag out of the command's parsed options and
 * feeds it to the shared {@link resolveConfigPath}.
 */
async function configPathFromOptions (options: Record<string, string | number | boolean>): Promise<string> {
  const flag = options['config-file']
  return await resolveConfigPath(typeof flag === 'string' ? flag : undefined)
}

/** Sets a dotted path on an object immutably, creating intermediate objects as needed. */
function setPath (obj: Record<string, unknown>, path: string[], value: unknown): Record<string, unknown> {
  if (path.length === 0) return obj
  const [head, ...rest] = path
  const headKey = head!
  if (rest.length === 0) {
    return { ...obj, [headKey]: value }
  }
  const child = obj[headKey]
  const next = (child != null && typeof child === 'object' && !Array.isArray(child))
    ? child as Record<string, unknown>
    : {}
  return { ...obj, [headKey]: setPath(next, rest, value) }
}

interface FieldUpdate {
  description?: string
  secrets: Array<{ field: SecretField; value: string }>
  plains: Array<{ field: PlainField; value: string }>
}

/**
 * Collects context updates from flags. Empty service fields are ignored,
 * but an explicitly empty description clears the stored value.
 */
function collectFieldUpdates (options: Record<string, string | number | boolean>): FieldUpdate {
  const secrets: FieldUpdate['secrets'] = []
  const plains: FieldUpdate['plains'] = []
  for (const field of SECRET_FIELDS) {
    const raw = options[field.flag]
    if (typeof raw === 'string' && raw.length > 0) {
      secrets.push({ field, value: raw })
    }
  }
  if (secrets.length > 0) {
    process.stderr.write(
      `Warning: secret value(s) passed via flag(s) (${secrets.map(s => `--${s.field.flag}`).join(', ')}) are visible in process listings and shell history.\n`
    )
  }
  for (const field of PLAIN_FIELDS) {
    const raw = options[field.flag]
    if (typeof raw === 'string' && raw.length > 0) {
      plains.push({ field, value: raw })
    }
  }
  const description = options.description
  return { secrets, plains, ...(typeof description === 'string' && { description }) }
}

/**
 * Applies `FieldUpdate` on top of `baseContext`, storing secrets via the
 * provided {@link SecretStore} (or inline when unavailable / `inlineSecrets`).
 * Returns the new context plus a log of what happened with each secret.
 */
interface ApplyFieldUpdatesResult {
  context: RawContext
  secretsLog: Array<{ path: string; storage: 'keychain' | 'secret_service' | 'pass' | 'credential_manager' | 'inline' }>
  warnings: string[]
}

async function applyFieldUpdates (
  baseContext: RawContext,
  updates: FieldUpdate,
  contextName: string,
  store: SecretStore | null,
  inlineSecrets: boolean
): Promise<ApplyFieldUpdatesResult> {
  let ctx = baseContext
  const secretsLog: ApplyFieldUpdatesResult['secretsLog'] = []
  const warnings: string[] = []

  if (updates.description !== undefined) {
    ctx = { ...ctx }
    if (updates.description === '') delete ctx.description
    else ctx.description = updates.description
  }

  for (const { field, value } of updates.plains) {
    ctx = setPath(ctx, field.path, value)
  }

  // When inlineSecrets is true we never use the store, so skip the probe entirely.
  const storeAvailable = store != null && !inlineSecrets && await store.isAvailable()
  if (updates.secrets.length > 0 && !storeAvailable && !inlineSecrets) {
    warnings.push(
      'No OS secret store is available; secrets will be written inline to the config file. ' +
      'The file will be chmod 0600 on Unix. Pass --inline-secrets to suppress this warning.'
    )
  }

  const useStore = storeAvailable && store != null
  for (const { field, value } of updates.secrets) {
    const account = `${contextName}:${field.path.join('.')}`
    if (useStore && store != null) {
      await store.put(KEYCHAIN_SERVICE, account, value)
      const expr = store.resolverExpr(KEYCHAIN_SERVICE, account)
      ctx = setPath(ctx, field.path, expr)
      secretsLog.push({ path: field.path.join('.'), storage: store.kind as Exclude<SecretStore['kind'], 'none'> })
    } else {
      ctx = setPath(ctx, field.path, value)
      secretsLog.push({ path: field.path.join('.'), storage: 'inline' })
    }
  }

  return { context: ctx, secretsLog, warnings }
}

function getPath (obj: Record<string, unknown>, path: string[]): unknown {
  let cur: unknown = obj
  for (const key of path) {
    if (cur == null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[key]
  }
  return cur
}

/**
 * Deletes all keychain entries associated with `contextName`. Best-effort:
 * failures are swallowed so a `context remove` never fails because a specific
 * keychain entry was already deleted.
 */
async function purgeContextSecrets (contextName: string, ctx: RawContext | undefined): Promise<void> {
  if (ctx == null) return
  // Identify fields that have resolver expressions — these are the only ones
  // stored in the OS keychain. Inline secrets have nothing to purge.
  const keychainFields = SECRET_FIELDS.filter(field => {
    const val = getPath(ctx as Record<string, unknown>, field.path)
    return typeof val === 'string' && val.includes('$(')
  })
  if (keychainFields.length === 0) return
  // Only probe the secret store when there is actually something to delete.
  const store = await getSecretStore()
  for (const field of keychainFields) {
    const account = `${contextName}:${field.path.join('.')}`
    try {
      await store.delete(KEYCHAIN_SERVICE, account)
    } catch {
      // swallow
    }
  }
}

// ---------------------------------------------------------------------------
// Command handlers
// ---------------------------------------------------------------------------

/** Output shape common to add/edit/remove: summary of what happened. */
interface CommandSummary {
  configFile: string
  context: string
  action: 'added' | 'updated' | 'removed'
  current: string
  secrets: Array<{ path: string; storage: string }>
  warnings: string[]
}

async function handleContextList (options: Record<string, string | number | boolean>): Promise<JsonValue> {
  const path = await configPathFromOptions(options)
  const config = await readRawConfig(path)
  const warnings: string[] = []
  const contexts = Object.entries(config.contexts).map(([name, context]) => {
    const entry = { name, current: name === config.current_context }
    const description = context?.description
    if (typeof description === 'string') return { ...entry, description }
    if (description !== undefined) {
      warnings.push(`description for context ${JSON.stringify(name)} must be a string. Quote it in the config file or remove it.`)
    }
    return entry
  })
  return {
    configFile: path,
    current: config.current_context,
    contexts,
    ...(warnings.length > 0 && { warnings }),
  }
}

/**
 * When exactly one of --es-url / --kb-url is given, adds the guessed counterpart
 * URL to `updates` and returns a warning naming it, so the guess is never silent.
 * Falls back to probing the cluster when the Elasticsearch hostname has no `es` label.
 */
async function inferCounterpartField (updates: FieldUpdate): Promise<string[]> {
  const url = (flag: string): string | undefined => updates.plains.find(p => p.field.flag === flag)?.value
  const esUrl = url('es-url')
  const kbUrl = url('kb-url')
  if ((esUrl == null) === (kbUrl == null)) return []
  const [from, to, value] = esUrl != null
    ? ['es-url', 'kb-url', inferCounterpartUrl(esUrl, 'kibana')]
    : ['kb-url', 'es-url', inferCounterpartUrl(kbUrl!, 'elasticsearch')]
  const field = PLAIN_FIELDS.find(f => f.flag === to)!
  if (value != null) {
    updates.plains.push({ field, value })
    return [`Inferred ${field.path.join('.')}=${value} from --${from}; pass --${to} to override.`]
  }
  if (esUrl == null) return []
  const probed = await probeKibanaUrl(esUrl, updates)
  if (probed == null) return []
  updates.plains.push({ field, value: probed })
  return [`Inferred ${field.path.join('.')}=${probed} from Elasticsearch SAML settings; pass --${to} to override.`]
}

/** Best-effort: asks the cluster for its Kibana URL using the given ES credentials; undefined on any failure. */
async function probeKibanaUrl (url: string, updates: FieldUpdate): Promise<string | undefined> {
  const given = (flag: string): string | undefined =>
    [...updates.plains, ...updates.secrets].find(u => u.field.flag === flag)?.value
  const apiKey = given('es-api-key')
  const username = given('es-username')
  const password = given('es-password')
  const auth = apiKey != null ? { api_key: apiKey } : username != null && password != null ? { username, password } : undefined
  if (auth == null) return undefined
  warnIfPlaintext(url)
  const { sniffKibanaUrl } = await import('../status/checks.ts')
  const result = await sniffKibanaUrl({ url, auth })
  return result.ok ? result.value : undefined
}

async function handleContextAdd (parsed: {
  options: Record<string, string | number | boolean>
  arg?: string
}): Promise<JsonValue> {
  const { options, arg } = parsed
  const name = requireName(arg, 'context name')
  const path = await configPathFromOptions(options)
  const force = options.force === true
  const inlineSecrets = options['inline-secrets'] === true

  const config = await readRawConfig(path)
  if (name in config.contexts && !force) {
    return errorResult('context_exists', `context "${name}" already exists. Pass --force to overwrite.`)
  }

  const updates = collectFieldUpdates(options)
  if (updates.plains.length === 0 && updates.secrets.length === 0) {
    return errorResult(
      'no_fields',
      'No context fields provided. Pass at least one of --es-url / --kb-url / --cloud-url (and auth flags).'
    )
  }

  // Validate before inference, whose Kibana lookup sends credentials. Only the counterpart URL
  // that inference may still supply is allowed to be missing, so a stand-in fills it here.
  const given = (await applyFieldUpdates({}, updates, name, null, true)).context as Partial<Record<'elasticsearch' | 'kibana', { url?: string }>>
  const { elasticsearch: es, kibana: kb } = given
  if (es != null && kb != null && (es.url == null) !== (kb.url == null)) {
    const pending = es.url == null ? 'elasticsearch' : 'kibana'
    given[pending] = { ...given[pending], url: 'https://inferred.invalid' }
  }
  const givenValidation = ContextSchema.safeParse(resolveForValidation(given))
  if (!givenValidation.success) {
    return errorResult('invalid_context', `context validation failed: ${givenValidation.errors.map(e => e.message).join('; ')}`)
  }

  const inferredWarnings = await inferCounterpartField(updates)

  const store = inlineSecrets ? null : await getSecretStore()
  const { context: ctx, secretsLog, warnings } = await applyFieldUpdates({}, updates, name, store, inlineSecrets)

  const contextValidation = ContextSchema.safeParse(resolveForValidation(ctx))
  if (!contextValidation.success) {
    return errorResult('invalid_context', `context validation failed: ${contextValidation.errors.map(e => e.message).join('; ')}`)
  }

  let next = upsertContext(config, name, ctx)
  if (next.current_context === '') next = setCurrentContext(next, name)

  const result = await writeConfig(path, next, { restrictPermissions: hasInlineSecrets(next) })
  const summary: CommandSummary = {
    configFile: result.path,
    context: name,
    action: (name in config.contexts) ? 'updated' : 'added',
    current: next.current_context,
    secrets: secretsLog,
    warnings: [...inferredWarnings, ...warnings, ...result.warnings],
  }
  return summary as unknown as JsonValue
}

async function handleContextRemove (parsed: {
  options: Record<string, string | number | boolean>
  arg?: string
}): Promise<JsonValue> {
  const { options, arg } = parsed
  const name = requireName(arg, 'context name')
  const path = await configPathFromOptions(options)
  const force = options.force === true

  const config = await readRawConfig(path)
  if (!(name in config.contexts)) {
    return errorResult('context_not_found', `context "${name}" not found`)
  }
  if (config.current_context === name && !force) {
    return errorResult(
      'current_context',
      `context "${name}" is the current context. Pass --force to remove it anyway.`
    )
  }

  await purgeContextSecrets(name, config.contexts[name])

  const next = removeContext(config, name)
  if (Object.keys(next.contexts).length === 0) {
    try { await unlink(path) } catch { /* ignore */ }
    return {
      configFile: path,
      context: name,
      action: 'removed',
      current: '',
      removed_config_file: true,
    } as JsonValue
  }

  const result = await writeConfig(path, next, { restrictPermissions: hasInlineSecrets(next) })
  return {
    configFile: result.path,
    context: name,
    action: 'removed',
    current: next.current_context,
    warnings: result.warnings,
  } as JsonValue
}

async function handleContextEdit (parsed: {
  options: Record<string, string | number | boolean>
  arg?: string
}): Promise<JsonValue> {
  const { options, arg } = parsed
  const name = requireName(arg, 'context name')
  const path = await configPathFromOptions(options)
  const inlineSecrets = options['inline-secrets'] === true

  const config = await readRawConfig(path)
  if (!(name in config.contexts)) {
    return errorResult('context_not_found', `context "${name}" not found`)
  }

  const updates = collectFieldUpdates(options)
  const hasFlagEdits = updates.description !== undefined || updates.plains.length > 0 || updates.secrets.length > 0

  if (!hasFlagEdits && process.stdin.isTTY !== true) {
    return ttyRequiredError(fieldOptions().map((option) => option.long))
  }

  if (hasFlagEdits) {
    // Flag-patch mode
    const store = inlineSecrets ? null : await getSecretStore()
    const { context: ctx, secretsLog, warnings } = await applyFieldUpdates(
      extractContext(config, name),
      updates,
      name,
      store,
      inlineSecrets,
    )
    const validation = ContextSchema.safeParse(resolveForValidation(ctx))
    if (!validation.success) {
      return errorResult('invalid_context', `context validation failed: ${validation.errors.map(e => e.message).join('; ')}`)
    }
    const next = upsertContext(config, name, ctx)
    const result = await writeConfig(path, next, { restrictPermissions: hasInlineSecrets(next) })
    return {
      configFile: result.path,
      context: name,
      action: 'updated',
      current: next.current_context,
      secrets: secretsLog,
      warnings: [...warnings, ...result.warnings],
    } as unknown as JsonValue
  }

  // $EDITOR mode
  const original = extractContext(config, name)
  const edited = await editInEditor(name, original)
  if (edited == null) {
    return errorResult('edit_cancelled', 'editor exited non-zero or produced empty content; config unchanged')
  }
  const validation = ContextSchema.safeParse(resolveForValidation(edited))
  if (!validation.success) {
    return errorResult('invalid_context', `edited context failed validation: ${validation.errors.map(e => e.message).join('; ')}`)
  }
  const next = upsertContext(config, name, edited)
  const result = await writeConfig(path, next, { restrictPermissions: hasInlineSecrets(next) })
  return {
    configFile: result.path,
    context: name,
    action: 'updated',
    current: next.current_context,
    warnings: result.warnings,
  } as JsonValue
}

async function handleCurrentContextGet (options: Record<string, string | number | boolean>): Promise<JsonValue> {
  const path = await configPathFromOptions(options)
  const config = await readRawConfig(path)
  if (!config.current_context) {
    return errorResult('no_current_context', 'no current_context is set')
  }
  return { current: config.current_context } as JsonValue
}

async function handleCurrentContextSet (parsed: {
  options: Record<string, string | number | boolean>
  arg?: string
}): Promise<JsonValue> {
  const { options, arg } = parsed
  const name = requireName(arg, 'context name')
  const path = await configPathFromOptions(options)
  const config = await readRawConfig(path)
  if (!(name in config.contexts)) {
    const available = Object.keys(config.contexts).join(', ') || '(none)'
    return errorResult('context_not_found', `context "${name}" not found. Available: ${available}`)
  }
  const next = setCurrentContext(config, name)
  const result = await writeConfig(path, next, { restrictPermissions: hasInlineSecrets(next) })
  return {
    configFile: result.path,
    current: name,
    warnings: result.warnings,
  } as JsonValue
}

// ---------------------------------------------------------------------------
// Helpers used by handlers
// ---------------------------------------------------------------------------

function requireName (arg: string | undefined, label: string): string {
  if (arg == null || arg.trim().length === 0) {
    throw new Error(`${label} is required`)
  }
  return arg
}

/** Returns a factory error envelope (see `formatHandlerError` in output.ts). */
function errorResult (code: string, message: string): JsonValue {
  return { error: { code, message } }
}

/**
 * Replaces `$(...)` resolver expressions in a context with a placeholder,
 * so `ContextSchema` can validate the *shape* without actually resolving
 * secrets. The placeholder is a valid non-empty string.
 */
function resolveForValidation (v: unknown): unknown {
  if (typeof v === 'string') return v.includes('$(') ? 'placeholder' : v
  if (Array.isArray(v)) return v.map(resolveForValidation)
  if (v != null && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, val] of Object.entries(v)) out[k] = resolveForValidation(val)
    return out
  }
  return v
}

/**
 * Opens $VISUAL / $EDITOR on a single-context YAML fragment. On clean exit, returns
 * the parsed context; on cancel / empty / error, returns null.
 */
export async function editInEditor (name: string, original: RawContext): Promise<RawContext | null> {
  const editor = process.env.VISUAL || process.env.EDITOR || (process.platform === 'win32' ? 'notepad' : 'vi')
  const header =
    `# Editing context "${name}" -- save and exit to apply, or exit with an error to cancel.\n` +
    `# Any $(...) expressions are preserved as-is.\n` +
    '# This file will be deleted after editing.\n'
  const body = stringifyYaml(original, { lineWidth: 0 })

  const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-edit-'))
  // Fixed name: the context name must never reach the filesystem path or shell string.
  const path = join(dir, 'context.yml')
  try {
    await writeFile(path, header + body, { encoding: 'utf-8', mode: 0o600 })
    const exitCode = await new Promise<number>((resolve, reject) => {
      // shell: true so EDITOR="code --wait" works; Node does not quote args, so quote the path ourselves.
      // cmd.exe expands %VAR% even inside quotes, so on Windows pass the path via env (expanded once, not re-scanned).
      const win = process.platform === 'win32'
      const quoted = win ? '"%ELASTIC_CLI_EDIT_FILE%"' : `'${path.replaceAll("'", `'\\''`)}'`
      const env = win ? { ...process.env, ELASTIC_CLI_EDIT_FILE: path } : process.env
      const child = spawn(`${editor} ${quoted}`, { stdio: 'inherit', shell: true, env })
      child.on('exit', code => resolve(code ?? 0))
      child.on('error', reject)
    })
    if (exitCode !== 0) return null
    const content = await readFile(path, 'utf-8')
    const trimmed = content.replace(/^\s*#[^\n]*\n?/gm, '').trim()
    if (trimmed.length === 0) return null
    const parsed = parseYaml(content) as unknown
    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return parsed as RawContext
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// ---------------------------------------------------------------------------
// Command tree
// ---------------------------------------------------------------------------

const CONFIG_FILE_OPT = {
  long: 'config-file',
  type: 'string' as const,
  description: 'path to the config file to edit (defaults to the discovered ~/.elasticrc* file)',
}

const DESCRIPTION_OPT = {
  long: 'description',
  type: 'string' as const,
  description: 'what the context is used for (pass an empty string to clear)',
}

function fieldOptions (): Array<{ long: string; type: 'string'; description: string }> {
  return [
    DESCRIPTION_OPT,
    ...PLAIN_FIELDS.map(f => ({ long: f.flag, type: 'string' as const, description: f.description })),
    ...SECRET_FIELDS.map(f => ({ long: f.flag, type: 'string' as const, description: `${f.description} (secret -- stored in the OS keychain when available)` })),
  ]
}

/** Appends any warnings from a handler result as `Warning: <msg>` lines. */
function appendWarnings (base: string, result: JsonValue): string {
  const warnings = (result as Record<string, JsonValue>).warnings
  if (!Array.isArray(warnings)) return base
  return base + warnings.map((w) => `Warning: ${w}\n`).join('')
}

function buildContextGroup (): OpaqueCommandHandle {
  const addCmd = defineCommand({
    name: 'add',
    description: 'Add a new context to the config file',
    positionalArg: { name: 'name', description: 'context name', required: true },
    options: [
      CONFIG_FILE_OPT,
      { long: 'force', type: 'boolean', description: 'overwrite an existing context with the same name' },
      { long: 'inline-secrets', type: 'boolean', description: 'store secrets inline in the config file (instead of the OS keychain)' },
      ...fieldOptions(),
    ],
    handler: async (parsed) => handleContextAdd(parsed),
    formatOutput: (result) => appendWarnings(`Context '${(result as unknown as CommandSummary).context}' added.\n`, result),
  })

  const removeCmd = defineCommand({
    name: 'remove',
    description: 'Remove a context from the config file',
    positionalArg: { name: 'name', description: 'context name', required: true },
    options: [
      CONFIG_FILE_OPT,
      { long: 'force', type: 'boolean', description: 'allow removing the current context' },
    ],
    handler: async (parsed) => handleContextRemove(parsed),
    formatOutput: (result) => appendWarnings(`Context '${(result as unknown as CommandSummary).context}' removed.\n`, result),
  })

  const editCmd = defineCommand({
    name: 'edit',
    description: 'Edit an existing context (flag-patch or $EDITOR mode)',
    positionalArg: { name: 'name', description: 'context name', required: true },
    options: [
      CONFIG_FILE_OPT,
      { long: 'inline-secrets', type: 'boolean', description: 'store secrets inline in the config file (instead of the OS keychain)' },
      ...fieldOptions(),
    ],
    handler: async (parsed) => handleContextEdit(parsed),
    formatOutput: (result) => appendWarnings(`Context '${(result as unknown as CommandSummary).context}' updated.\n`, result),
  })

  const listCmd = defineCommand({
    name: 'list',
    description: 'List all contexts defined in the config file',
    options: [CONFIG_FILE_OPT],
    handler: async (parsed) => handleContextList(parsed.options),
    formatOutput: (result) => {
      const r = result as { contexts: Array<{ name: string; current: boolean; description?: string }> }
      if (r.contexts.length === 0) return 'No contexts configured.\n'
      const width = r.contexts.reduce((max, { name }) => Math.max(max, name.length), 0) + 2
      const rows = r.contexts.map(({ name, current, description }) => {
        const marker = current ? '* ' : '  '
        const detail = description?.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim()
        return detail ? `${marker}${name.padEnd(width)}${detail}` : `${marker}${name}`
      }).join('\n')
      return appendWarnings(rows + '\n', result)
    },
  })

  return defineGroup({ name: 'context', description: 'Manage contexts in the elastic config file' }, listCmd, addCmd, editCmd, removeCmd)
}

function buildCurrentContextGroup (): OpaqueCommandHandle {
  const setCmd = defineCommand({
    name: 'set',
    description: 'Change the current context',
    positionalArg: { name: 'name', description: 'context name', required: true },
    options: [CONFIG_FILE_OPT],
    handler: async (parsed) => handleCurrentContextSet(parsed),
    formatOutput: (result) => appendWarnings(
      `Switched to context '${(result as { current: string }).current}'.\n`, result
    ),
  })

  const getCmd = defineCommand({
    name: 'get',
    description: 'Print the current context name',
    options: [CONFIG_FILE_OPT],
    handler: async (parsed) => handleCurrentContextGet(parsed.options),
    formatOutput: (result) => (result as { current: string }).current + '\n',
  })

  return defineGroup(
    { name: 'current-context', description: 'View or change the current context' },
    getCmd,
    setCmd,
  )
}

/**
 * Builds the top-level `config` command group.
 */
export function registerConfigCommands (): OpaqueCommandHandle {
  return defineGroup(
    { name: 'config', description: 'Author and maintain the elastic config file' },
    buildContextGroup(),
    buildCurrentContextGroup(),
  )
}

