#!/usr/bin/env node
/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import './compile-cache.ts'
import { Command, Option } from 'commander'
import { hideBlockedCommands, configureJsonHelp, hasGlobalJsonFlag } from './factory-core.js'
import type { OpaqueCommandHandle } from './factory-core.ts'
import { BUILT_IN_PROFILES, type BuiltInProfile } from './config/profiles.ts'
import { NAMESPACES } from './namespaces.ts'
import type { LoadConfigResult } from './config/loader.ts'
import type { EarlyHints } from './config/early-scan.ts'
import { emitClaudePluginHint } from './lib/claude-plugin-hint.ts'

// Argv pre-scan (single pass to detect flags, help, and operands)
const argv = process.argv.slice(2)
let hasGlobalFlags = false
let wantsHelp = false
const operandsFromScan: string[] = []
for (const arg of argv) {
  if (arg === '--help' || arg === '-h') wantsHelp = true
  else if (arg.charCodeAt(0) === 45) { // starts with '-'
    if (arg.charCodeAt(1) === 45 && arg !== '--json' && arg !== '--no-color') hasGlobalFlags = true
  } else operandsFromScan.push(arg)
}

// --no-color is an alias for NO_COLOR=1: normalize early so every color
// decision downstream (logo, banners, markdown, status) honors the flag.
if (argv.includes('--no-color')) process.env.NO_COLOR = '1'

// x-release-please-start-version
const VERSION = '0.10.0';
// x-release-please-end

const program = new Command()

program
  .name('elastic')
  .description('Interface with the Elastic Stack and Elastic Cloud from the command line.')

// Shortcuts (e.g. `elastic es ...` to `elastic stack es ...`)
// Derived from NAMESPACES to keep a single canonical list.
const SHORTCUTS: ReadonlyMap<string, readonly string[]> = new Map(
  NAMESPACES.flatMap(ns => (ns.shortcuts ?? []).map(s => [s.from, s.to] as const))
)

interface Routing {
  operands: string[]
  firstArg: string | undefined
}

function registerGlobalOptions (): void {
  // Config flags stay lazy (most invocations do not pass them). Output flags are
  // always registered so `elastic --help` lists them (#630).
  if (hasGlobalFlags) {
    program
      .option('--config-file <path>', 'path to a config file (defaults to the discovered ~/.elasticrc* file)')
      .option('--use-context <name>', 'override the active context from the config file')
      .option(`--command-profile <name>`, `restrict available commands to a deployment profile (${BUILT_IN_PROFILES.join(', ')})`)
  }
  program
    .option('--output-fields <list>', 'comma-separated list of fields to include in output (dot-notation supported)')
    .option('--output-template <string>', 'Mustache-like template for custom text output (e.g. "{{id}}: {{name}}")')
    .option('--json', 'output as JSON')
  // Commander maps `--no-color` to a `color` key defaulting to true, and
  // optsWithGlobals lets that default overwrite per-command `--color <value>`
  // flags. Storing it as `noColor` keeps those local flags intact.
  const noColor = new Option('--no-color', 'disable ANSI colors (same as NO_COLOR=1)')
  noColor.negate = false
  program.addOption(noColor)
}

function registerConfigHook (): void {
  // preAction hook (skipped for --help paths since the hook never fires)
  if (wantsHelp) return
  program.hook('preAction', async (thisCommand, actionCommand) => {
    const skipActionNames: ReadonlySet<string> = new Set(['version', 'completion', '__complete', 'status', 'help'])
    // Match only top-level commands: leaves like `cat help` or `async-search status` share names.
    if (actionCommand.parent === thisCommand && skipActionNames.has(actionCommand.name())) return
    // Groups with no sub-command will just call group.help() -- no real action fires.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if ((actionCommand as any)._isGroup === true && actionCommand.args.length === 0) return

    const skipConfigNames: ReadonlySet<string> = new Set(['docs', 'config', 'sanitize', 'cli-schema', 'help'])
    let top: Command = actionCommand
    while (top.parent != null && top.parent !== thisCommand) top = top.parent
    if (skipConfigNames.has(top.name())) return

    for (let c = actionCommand.parent; c != null; c = c.parent) {
      if (c.name() === 'extension') return
    }

    const { configFile: configPath, useContext: contextName, commandProfile: profileName } = thisCommand.opts()
    const typedProfileName = profileName as BuiltInProfile | undefined

    const { loadConfig } = await import('./config/loader.js')
    const { setResolvedConfig } = await import('./config/store.js')
    const result = await loadConfig({
      ...(configPath != null && { configPath }),
      ...(contextName != null && { contextName }),
      ...(typedProfileName != null && { profileName: typedProfileName }),
    })
    if (result.ok) {
      setResolvedConfig(result.value)
    } else {
      const { configLoadErrorCode } = await import('./help/catalog.js')
      const payload = {
        error: {
          code: configLoadErrorCode(result.error),
          message: result.error.message,
        },
      }
      if (hasGlobalJsonFlag(program)) {
        process.stderr.write(JSON.stringify(payload) + '\n')
      } else {
        process.stderr.write(`Error: ${payload.error.message}\n`)
      }
      process.exit(1)
    }
  })
}

/** Finds the routed namespace, applying shortcut rewrites to `process.argv` and the operands. */
function parseRouting (): Routing {
  let operands: string[]
  let firstArg: string | undefined
  if (!hasGlobalFlags) {
    operands = operandsFromScan
    firstArg = operands[0]
  } else {
    const parsed = program.parseOptions(argv)
    operands = parsed.operands
    firstArg = operands[0]
  }

  const shortcutTarget = firstArg != null ? SHORTCUTS.get(firstArg) : undefined
  if (shortcutTarget != null) {
    const parentNs = shortcutTarget[0]
    if (parentNs != null) {
      if (!hasGlobalFlags) {
        process.argv.splice(2, 0, parentNs)
      } else {
        const isValueOpt = (s: string): boolean =>
          s === '--config-file' || s === '--use-context' || s === '--command-profile' ||
          s === '--output-fields' || s === '--output-template'
        let idx = 2
        while (idx < process.argv.length) {
          const arg = process.argv[idx]
          if (arg == null) break
          if (arg === firstArg) { process.argv.splice(idx, 0, parentNs); break }
          idx++
          if (arg.startsWith('-') && arg.indexOf('=') === -1 && isValueOpt(arg)) idx++
        }
      }
      operands.splice(0, 0, parentNs)
      firstArg = parentNs
    }
  }
  return { operands, firstArg }
}

/**
 * Loads the version hints and command policy that registration and help need, and stores
 * them for namespace `load()`. Returns the full load result when the full loader ran.
 */
async function loadEarlyConfig ({ operands, firstArg }: Routing): Promise<LoadConfigResult | undefined> {
  let earlyConfig: LoadConfigResult | undefined
  const SKIP_EARLY_CONFIG: ReadonlySet<string> = new Set([
    'version', 'extension', 'status', 'completion', '__complete',
    'docs', 'config', 'sanitize', 'cli-schema', 'help',
  ])
  if (firstArg != null && !SKIP_EARLY_CONFIG.has(firstArg)) {
    const sniffArg = (flag: string): string | undefined => {
      const idx = process.argv.findIndex((a) => a === flag || a.startsWith(`${flag}=`))
      const arg = process.argv[idx]
      if (arg == null) return undefined
      return arg.startsWith(`${flag}=`) ? arg.slice(flag.length + 1) : process.argv[idx + 1]
    }
    const earlyProfile = sniffArg('--command-profile') as BuiltInProfile | undefined
    const earlyContext = sniffArg('--use-context')
    const earlyConfigPath = sniffArg('--config-file')
    const hasOverrides = earlyConfigPath != null || earlyContext != null || earlyProfile != null

    // Cheap gate: with no overrides and no config file on disk there is no version
    // hint and no command policy, so registration/help needs nothing from config.
    // Skip the heavy `config/loader` import (ajv + yaml + resolver) in that case so
    // `--help` and bare-namespace startup stay off the config stack. See #706.
    const { findConfigFile } = await import('./config/discover.js')
    const earlyPath = await findConfigFile(earlyConfigPath)
    if (earlyPath != null || hasOverrides) {
      // Version auto-detection (#766) runs first so registration below sees the detected
      // version. Only `stack <group> <command>` uses versions, so bare namespaces (which print
      // help) and other namespaces skip it, as do help and dry-run. A no-op unless a sniff is due.
      const noSniff = firstArg !== 'stack' || operands.length < 3 ||
        process.argv.some((a) => a === '--help' || a === '-h' || a === '--dry-run')
      if (earlyPath != null && !noSniff) {
        const { sniffIfDue } = await import('./config/sniff.js')
        await sniffIfDue({ path: earlyPath, ...(earlyContext != null && { contextName: earlyContext }), json: process.argv.includes('--json'), explicitPath: earlyConfigPath != null })
      }
      // Fast path: a dependency-free scan of the version hints avoids loading `yaml`
      // (~60 modules). Command policies and anything it cannot prove it understands
      // fall through to the full loader below.
      let hints: EarlyHints | 'unsupported' = 'unsupported'
      if (earlyPath != null && earlyProfile == null) {
        const { scanEarlyConfigFile } = await import('./config/early-scan.js')
        hints = await scanEarlyConfigFile(earlyPath, earlyContext)
      }
      if (hints !== 'unsupported') {
        const { setVersionHints } = await import('./config/store.js')
        setVersionHints(hints)
      } else {
        const { loadConfig } = await import('./config/loader.js')
        earlyConfig = await loadConfig({
          ...(earlyConfigPath != null && { configPath: earlyConfigPath }),
          ...(earlyContext != null && { contextName: earlyContext }),
          ...(earlyProfile != null && { profileName: earlyProfile }),
          // Registration/help only needs version hints + command policy. Skip resolving
          // the active context so `--help` never spawns `$(cmd:...)` secret subprocesses;
          // the preAction hook does the full resolve before any handler runs. See #706.
          skipContextResolve: true,
        })
        if (earlyConfig.ok) {
          const { setResolvedConfig, setVersionHints } = await import('./config/store.js')
          setResolvedConfig(earlyConfig.value)
          const { elasticsearch, kibana } = earlyConfig.value.context
          setVersionHints({
            ...(elasticsearch?.version != null && { elasticsearch: elasticsearch.version }),
            ...(kibana?.version != null && { kibana: kibana.version }),
          })
        }
      }
    }
  }
  return earlyConfig
}

/** Registers the targeted namespace (lazy), or lightweight stubs for root help. */
async function registerNamespace ({ operands, firstArg }: Routing, earlyConfig: LoadConfigResult | undefined): Promise<void> {
  // Version and JSON help only needed for root invocations
  if (firstArg == null) {
    program.version(VERSION, '-V, --version', 'Print the Elastic CLI version')
    configureJsonHelp(program)
  }

  // Load the targeted namespace, or register lightweight stubs for --help
  const nsMap: ReadonlyMap<string, typeof NAMESPACES[0]> = new Map(NAMESPACES.map(ns => [ns.name, ns]))

  if (firstArg != null) {
    const matchedNs = nsMap.get(firstArg)
    if (matchedNs != null) {
      const targetSubNamespace = operands[1]
      program.addCommand(await matchedNs.load({ version: VERSION, rootProgram: program, targetSubNamespace }))
    }
  } else {
    for (const ns of NAMESPACES) {
      const stub = new Command(ns.name)
      stub.description(ns.description)
      stub.allowUnknownOption(true)
      program.addCommand(stub)
    }
  }

  // Apply command-profile hiding now that commands are registered.
  if (earlyConfig?.ok === true) {
    hideBlockedCommands(program, earlyConfig.value.commands)
  }
}

/** Registers completion, version, shortcut, extension, and status commands (or their root stubs). */
async function registerBuiltins (firstArg: string | undefined): Promise<void> {
  // Completion commands
  if (firstArg === 'completion' || firstArg === '__complete') {
    const { registerCompletionCommands } = await import('./completion/index.js')
    for (const cmd of registerCompletionCommands()) {
      program.addCommand(cmd)
    }
  } else if (firstArg == null) {
    const completionStub = new Command('completion')
    completionStub.description('Print a shell completion script (bash, zsh, fish, powershell)')
    completionStub.allowUnknownOption(true)
    completionStub.action(async () => {
      const { registerCompletionCommands: real } = await import('./completion/index.js')
      for (const cmd of real()) { program.addCommand(cmd) }
      await program.parseAsync(process.argv)
    })
    program.addCommand(completionStub)
  }

  // Version command
  if (firstArg == null || firstArg === 'version') {
    const versionCmd = new Command('version')
    versionCmd.description('Print the elastic CLI version')
    versionCmd.option('--json', 'Output as JSON')
    versionCmd.action(() => {
      const json = versionCmd.opts().json === true || hasGlobalJsonFlag(versionCmd)
      if (json) {
        process.stdout.write(JSON.stringify({ version: VERSION }) + '\n')
      } else {
        process.stdout.write(`Elastic CLI v${VERSION}\n`)
      }
    })
    program.addCommand(versionCmd)
  }

  // Shortcut stubs (only for root --help display)
  if (firstArg == null) {
    const stubsByTarget = new Map<string, OpaqueCommandHandle>()
    for (const [from, to] of SHORTCUTS) {
      const targetKey = to.join('.')
      const existing = stubsByTarget.get(targetKey)
      if (existing == null) {
        const stub = new Command(from)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ;(stub as any).description(`Shortcut for 'elastic ${to.join(' ')}'`)
        stubsByTarget.set(targetKey, stub)
        program.addCommand(stub)
      } else {
        existing.alias(from)
      }
    }
  }

  // Extension commands
  if (firstArg === 'extension') {
    const { registerExtensionCommands } = await import('./extension/register.ts')
    program.addCommand(registerExtensionCommands())
  } else if (firstArg == null) {
    const stub = new Command('extension')
    stub.description('Manage elastic CLI extensions')
    stub.allowUnknownOption(true)
    program.addCommand(stub)
  }

  // Status command
  if (firstArg === 'status') {
    const { registerStatusCommand } = await import('./status/register.ts')
    program.addCommand(registerStatusCommand())
  } else if (firstArg == null) {
    const stub = new Command('status')
    stub.description('Verify connectivity and authentication for the active context')
    program.addCommand(stub)
  }
}

/** Registers the help command, root help footer, and logo banner. */
async function registerHelp (firstArg: string | undefined, earlyConfig: LoadConfigResult | undefined): Promise<void> {
  // Logo banner (root help only). Loaded lazily -- dynamic import keeps it out of the
  // startup graph for every other invocation, and esbuild/pkg can still bundle it.
  if (firstArg == null || firstArg === 'help') {
    const { registerHelpCommand, helpTopicResult, LEARN_MORE } = await import('./help-topics.js')
    registerHelpCommand(program).action((topic?: string) => {
      const result = helpTopicResult(topic, hasGlobalJsonFlag(program))
      if (result.stderr !== '') process.stderr.write(result.stderr)
      if (result.stdout !== '') process.stdout.write(result.stdout)
      if (result.code !== 0) process.exit(result.code)
    })
    if (firstArg == null) {
      program.addHelpText('after', () => hasGlobalJsonFlag(program) ? '' : `${LEARN_MORE.trimEnd()}
  See JSON schema for this command's accepted inputs: elastic <command> --help --json
  See schemas for the entire command tree: elastic cli-schema`)
    }
  }

  // argv, not hasGlobalJsonFlag: options are not parsed yet, so it would always be false here
  if (firstArg == null && !process.argv.includes('--json') && !(earlyConfig?.ok === true && earlyConfig.value.banner === false)) {
    const { renderLogo } = await import('./lib/logo.js')
    program.addHelpText('before', () => renderLogo(VERSION).replace(/\n$/, ''))
  }
}

/** True when `--help` or `-h` appears before the extension name on the command line. */
function helpPrecedesExtension (name: string): boolean {
  const h = argv.findIndex(a => a === '--help' || a === '-h')
  return h >= 0 && h < argv.indexOf(name)
}

/** Runs an installed extension named by an unrecognized first argument, then exits. Returns when there is none. */
async function dispatchExtension (firstArg: string | undefined): Promise<void> {
  // --help/-h after an extension name belongs to the extension. A help flag
  // before the name stays CLI help, so `elastic --help <ext>` does not run it.
  // A built-in name still prints that command's help. Bare `elastic --help` has no firstArg.
  if (firstArg == null || helpPrecedesExtension(firstArg) || program.commands.some(c => c.name() === firstArg)) return
  const { findExtension } = await import('./extension/store.ts')
  const ext = await findExtension(firstArg)
  if (ext == null) return
  const { buildContextEnv } = await import('./extension/context.ts')
  const { runExtension } = await import('./extension/runner.ts')
  const { loadConfig: loadCfg } = await import('./config/loader.js')
  // Global flags before the extension name, and context flags leading its args, pick the
  // context the extension gets credentials for (#738). passThroughOptions stops parsing at
  // the extension's first own arg; output flags after the name and anything from `--` on
  // are the extension's and are forwarded untouched. Help is disabled so --help/-h are
  // forwarded instead of being swallowed as this parser's own help option.
  const before = new Command().helpOption(false).passThroughOptions()
  const after = new Command().helpOption(false).passThroughOptions()
  for (const o of program.options) {
    before.addOption(o)
    if (o.long === '--config-file' || o.long === '--use-context' || o.long === '--command-profile') after.addOption(o)
  }
  // parseOptions drops a `--` it consumes, so split there first: a `--` before the name
  // ends option parsing for everything after it.
  const dd = argv.indexOf('--')
  const named = before.parseOptions(dd < 0 ? argv : argv.slice(0, dd)).operands
  const rest = named.length > 0 ? [...named.slice(1), ...(dd < 0 ? [] : argv.slice(dd))] : argv.slice(dd + 2)
  const sep = named.length === 0 ? 0 : rest.includes('--') ? rest.indexOf('--') : rest.length
  const { operands, unknown } = after.parseOptions(rest.slice(0, sep))
  const { configFile, useContext, commandProfile } = { ...before.opts(), ...after.opts() }
  const cachedConfig = await loadCfg({
    ...(configFile != null && { configPath: configFile }),
    ...(useContext != null && { contextName: useContext }),
    ...(commandProfile != null && { profileName: commandProfile }),
  })
  const contextEnv = cachedConfig?.ok === true ? buildContextEnv(cachedConfig.value) : {}
  const exitCode = await runExtension(ext, [...operands, ...unknown, ...rest.slice(sep)], contextEnv)
  process.exit(exitCode)
}

async function main (): Promise<void> {
  emitClaudePluginHint()
  registerGlobalOptions()
  registerConfigHook()
  // after registerGlobalOptions: parseOptions must know which options take values.
  // Every later step reads the shortcut-rewritten firstArg and process.argv.
  const routing = parseRouting()
  // before registerNamespace: namespace load() filters commands by the stored ES/Kibana version
  const earlyConfig = await loadEarlyConfig(routing)
  // hides blocked commands, so it needs earlyConfig
  await registerNamespace(routing, earlyConfig)
  await registerBuiltins(routing.firstArg)
  // the logo banner honors banner: false from earlyConfig
  await registerHelp(routing.firstArg, earlyConfig)

  // after all root registration: bare invocation prints the full help
  if (argv.length === 0) {
    program.outputHelp()
    process.exit(0)
  }

  // after all registration: a built-in name must never fall through to extension lookup
  await dispatchExtension(routing.firstArg)

  try {
    await program.parseAsync(process.argv)
  } catch (err) {
    // The factory already wrote a JSON error to stderr; suppress the raw stack trace.
    // For unhandled errors without an exitCode marker, re-throw so Node prints the stack.
    if (err != null && typeof err === 'object' && 'exitCode' in err) {
      process.exit((err as { exitCode: number }).exitCode)
    }
    throw err
  }
}

await main()
