/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { Command, Option } from 'commander'

const _require = createRequire(import.meta.url)
const _pkg = _require(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json')) as { version: string }
const { version } = _pkg

/**
 * Smoke-tests for the top-level program structure in cli.ts.
 * We import the program indirectly by recreating its option set here --
 * the integration point is the flag names and subcommand names that
 * registerEsCommands() and defineCommand() produce.
 */

function makeProgram(): InstanceType<typeof Command> {
  const prog = new Command('elastic')
  prog.exitOverride()
  prog.version('0.1.1', '-V, --version', 'Print the elastic CLI version')
  prog.option('--config-file <path>', 'path to a config file (default: ~/.elasticrc.yml)')
  prog.option('--use-context <name>', 'override the active context from the config file')
  prog.option('--json', 'output as JSON')
  // Mirrors cli.ts: stored as `noColor`, so per-command `--color <value>` flags survive optsWithGlobals.
  const noColor = new Option('--no-color', 'disable ANSI colors (same as NO_COLOR=1)')
  noColor.negate = false
  prog.addOption(noColor)
  return prog
}

describe('elastic CLI -- global flags', () => {
  it('registers --config-file as a string option', () => {
    const prog = makeProgram()
    const opt = prog.options.find((o) => o.long === '--config-file')
    assert.ok(opt != null, 'expected --config-file option')
  })

  it('registers --use-context as a string option', () => {
    const prog = makeProgram()
    const opt = prog.options.find((o) => o.long === '--use-context')
    assert.ok(opt != null, 'expected --use-context option')
  })

  it('registers --json as a boolean flag', () => {
    const prog = makeProgram()
    const opt = prog.options.find((o) => o.long === '--json')
    assert.ok(opt != null, 'expected --json option')
    assert.ok(!opt.required, '--json should be a boolean flag (no required value)')
  })

  it('registers --no-color as a boolean flag', () => {
    const prog = makeProgram()
    const opt = prog.options.find((o) => o.long === '--no-color')
    assert.ok(opt != null, 'expected --no-color option')
    assert.ok(!opt.required, '--no-color should be a boolean flag (no required value)')
  })

  it('registers --version as a boolean flag', () => {
    const prog = makeProgram()
    const opt = prog.options.find((o) => o.long === '--version')
    assert.ok(opt != null, 'expected --version option')
    assert.ok(!opt.required, '--version should be a boolean flag (no required value)')
    assert.equal(opt.short, '-V')
  })

  it('does not register --format as a flag', () => {
    const prog = makeProgram()
    const opt = prog.options.find((o) => o.long === '--format')
    assert.ok(opt == null, '--format must not be registered; use --json instead')
  })

  it('does not register --config as a flag', () => {
    const prog = makeProgram()
    const opt = prog.options.find((o) => o.long === '--config')
    assert.ok(opt == null, '--config must not be registered; use --config-file instead')
  })

  it('does not register --context as a flag', () => {
    const prog = makeProgram()
    const opt = prog.options.find((o) => o.long === '--context')
    assert.ok(opt == null, '--context must not be registered; use --use-context instead')
  })

  it('parses --json as true when provided', () => {
    const prog = makeProgram()
    prog.parse(['--json'], { from: 'user' })
    assert.equal(prog.opts()['json'], true)
  })

  it('parses --config-file value correctly', () => {
    const prog = makeProgram()
    prog.parse(['--config-file', '/some/path.yml'], { from: 'user' })
    assert.equal(prog.opts()['configFile'], '/some/path.yml')
  })

  it('parses --use-context value correctly', () => {
    const prog = makeProgram()
    prog.parse(['--use-context', 'staging'], { from: 'user' })
    assert.equal(prog.opts()['useContext'], 'staging')
  })
})

function runCli (args: string[], opts: { cwd?: string, env?: Record<string, string> } = {}): Promise<{ code: number | null, stdout: string, stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(process.cwd(), 'dist', 'cli.js'), ...args], {
      cwd: opts.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...opts.env }
    })
    child.stdin.end('')
    let stdout = '', stderr = ''
    child.stdout.on('data', (d: Buffer) => { stdout += d })
    child.stderr.on('data', (d: Buffer) => { stderr += d })
    child.on('close', (code: number | null) => resolve({ code, stdout, stderr }))
  })
}

describe('elastic CLI -- preAction config error handling', () => {
  it('exits with error when no config file is found', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-noconfig-'))
    try {
      const { code, stderr } = await runCli(['stack', 'es', 'ping'], { cwd: dir, env: { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir, ELASTIC_CLI_CONFIG_FILE: '' } })
      assert.equal(code, 1, `expected exit code 1, got ${code}`)
      assert.ok(stderr.includes('Error:'), `expected stderr to contain "Error:", got: ${stderr}`)
      assert.ok(stderr.includes('No configuration file found'), `expected config error message, got: ${stderr}`)
      assert.ok(stderr.includes('elastic config context add'), `expected next command, got: ${stderr}`)
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('loads config for leaf commands named like skipped top-level commands (cat help)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-leafname-'))
    try {
      const { code, stderr } = await runCli(['stack', 'es', 'cat', 'help'], { cwd: dir, env: { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir, ELASTIC_CLI_CONFIG_FILE: '' } })
      assert.equal(code, 1)
      assert.ok(stderr.includes('No configuration file found'), `expected preAction config error, got: ${stderr}`)
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('emits error.code and error.message under --json when no config file is found', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-noconfig-json-'))
    try {
      const { code, stderr, stdout } = await runCli(
        ['--json', 'stack', 'es', 'ping'],
        { cwd: dir, env: { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir, ELASTIC_CLI_CONFIG_FILE: '' } },
      )
      assert.equal(code, 1, `expected exit code 1, got ${code}`)
      assert.equal(stdout, '')
      const parsed = JSON.parse(stderr) as { error: { code: string, message: string } }
      assert.equal(parsed.error.code, 'missing_config')
      assert.match(parsed.error.message, /elastic config context add/)
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('emits missing_config JSON when --json and no config file is found', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-noconfig-json-'))
    try {
      const { code, stderr } = await runCli(
        ['--json', 'stack', 'es', 'info'],
        { cwd: dir, env: { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir } },
      )
      assert.equal(code, 1, `expected exit code 1, got ${code}`)
      const parsed = JSON.parse(stderr) as { error: { code: string, message: string } }
      assert.equal(parsed.error.code, 'missing_config')
      assert.ok(parsed.error.message.includes('No configuration file found'))
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('emits config_invalid JSON when --json and the config file is malformed', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-badyaml-'))
    try {
      const configPath = join(dir, '.elasticrc.yml')
      await writeFile(configPath, 'contexts: [\nnot yaml\n')
      const { code, stderr } = await runCli(
        ['--json', '--config-file', configPath, 'stack', 'es', 'info'],
        { cwd: dir, env: { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir } },
      )
      assert.equal(code, 1, `expected exit code 1, got ${code}`)
      const parsed = JSON.parse(stderr) as { error: { code: string, message: string } }
      assert.equal(parsed.error.code, 'config_invalid')
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('emits command_blocked JSON when a locked context is overridden', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-lock-'))
    try {
      const configPath = join(dir, 'repro.yml')
      await writeFile(configPath, [
        'current_context: agent',
        'contexts:',
        '  agent:',
        '    elasticsearch:',
        '      url: http://127.0.0.1:9',
        '      auth:',
        '        api_key: read-only-key',
        '    commands:',
        '      allowed:',
        '        - status',
        '    allow_context_override: false',
        '  admin:',
        '    elasticsearch:',
        '      url: http://127.0.0.1:9',
        '      auth:',
        '        api_key: admin-key',
      ].join('\n'))
      await chmod(configPath, 0o600)
      const env = { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir, ELASTIC_CLI_CONFIG_FILE: configPath }
      const cases: string[][] = [
        ['--json', 'stack', 'es', 'indices', 'delete', '--index', 'products', '--yes', '--use-context', 'admin'],
        ['--json', 'stack', 'es', 'indices', 'delete', '--index', 'products', '--yes', '--use-context=admin'],
        ['--json', '--use-context', 'admin', 'stack', 'es', 'indices', 'delete', '--index', 'products', '--yes'],
        ['--json', 'status', '--use-context=admin'],
      ]
      for (const args of cases) {
        const { code, stderr, stdout } = await runCli(args, { cwd: dir, env })
        assert.equal(code, 1, `expected exit 1 for ${args.join(' ')}; stderr=${stderr}`)
        assert.equal(stdout, '')
        const parsed = JSON.parse(stderr) as { error: { code: string, message: string } }
        assert.equal(parsed.error.code, 'command_blocked', `code for ${args.join(' ')}`)
        assert.match(parsed.error.message, /does not allow --use-context/)
        assert.equal(parsed.error.message.includes('admin-key'), false)
      }
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('exits with error when --config-file points to a nonexistent file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-badconfig-'))
    try {
      const { code, stderr } = await runCli(
        ['stack', 'es', 'info', '--config-file', '/nonexistent/path.yml'],
        { cwd: dir, env: { HOME: dir, XDG_CONFIG_HOME: dir } }
      )
      assert.equal(code, 1, `expected exit code 1, got ${code}`)
      assert.ok(stderr.includes('Error:'), `expected stderr to contain "Error:", got: ${stderr}`)
    } finally {
      await rm(dir, { recursive: true })
    }
  })
})

describe('elastic CLI -- config caching (preAction reuse)', () => {
  it('loads config once when no overrides are specified', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-cache-'))
    const counterFile = join(dir, 'load-count.txt')
    const scriptFile = join(dir, 'counter.js')
    const { writeFile, readFile } = await import('node:fs/promises')
    await writeFile(scriptFile, `require("fs").appendFileSync(${JSON.stringify(counterFile)},"x\\n");process.stdout.write("test-key")`)
    const configYaml = [
      'current_context: local',
      'contexts:',
      '  local:',
      '    elasticsearch:',
      '      url: http://localhost:9200',
      '      auth:',
      `        api_key: "$(cmd:node ${scriptFile.replace(/\\/g, '/')})"`,
    ].join('\n')
    const configPath = join(dir, '.elasticrc.yml')
    await writeFile(configPath, configYaml)

    try {
      await runCli(['stack', 'es', 'info', '--json'], { cwd: dir, env: { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir } })
      const content = await readFile(counterFile, 'utf-8')
      const invocations = content.trim().split('\n').length
      assert.equal(invocations, 1, `expected resolver to run once, but ran ${invocations} times`)
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('resolves config once even when --config-file override is specified', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-cache-override-'))
    const counterFile = join(dir, 'load-count.txt')
    const scriptFile = join(dir, 'counter.js')
    const { writeFile, readFile } = await import('node:fs/promises')
    await writeFile(scriptFile, `require("fs").appendFileSync(${JSON.stringify(counterFile)},"x\\n");process.stdout.write("test-key")`)
    const configYaml = [
      'current_context: local',
      'contexts:',
      '  local:',
      '    elasticsearch:',
      '      url: http://localhost:9200',
      '      auth:',
      `        api_key: "$(cmd:node ${scriptFile.replace(/\\/g, '/')})"`,
    ].join('\n')
    const configPath = join(dir, 'custom.yml')
    await writeFile(join(dir, '.elasticrc.yml'), configYaml)
    await writeFile(configPath, configYaml)

    try {
      await runCli(['stack', 'es', 'info', '--json', '--config-file', configPath], { cwd: dir, env: { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir } })
      const content = await readFile(counterFile, 'utf-8')
      const invocations = content.trim().split('\n').length
      // The early registration load skips context expression resolution (#706),
      // so it never spawns the resolver; only the preAction hook resolves secrets.
      assert.equal(invocations, 1, `expected resolver to run once, but ran ${invocations} times`)
    } finally {
      await rm(dir, { recursive: true })
    }
  })
})

describe('elastic CLI -- availability filtering honors --use-context', () => {
  // The `es get` flag --source-exclude-vectors is stack-gated since 9.2.0, so a 9.1
  // context must filter it out. The early config load (which resolves the availability
  // target before command registration) must therefore honor --use-context.
  async function writeConfig (): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-avail-'))
    const { writeFile } = await import('node:fs/promises')
    const configYaml = [
      'current_context: unset',
      'contexts:',
      '  unset:',
      '    elasticsearch:',
      '      url: http://localhost:9200',
      '  stack91:',
      '    elasticsearch:',
      '      url: http://localhost:9200',
      '      version: "9.1"',
    ].join('\n')
    await writeFile(join(dir, '.elasticrc.yml'), configYaml)
    return dir
  }

  it('shows the stack-9.2 flag when the active context has no version', async () => {
    const dir = await writeConfig()
    try {
      const { stdout } = await runCli(['es', 'get', '--help'], { cwd: dir, env: { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir } })
      assert.ok(stdout.includes('--source-exclude-vectors'), 'expected flag visible with no version target')
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('hides the stack-9.2 flag when --use-context selects a 9.1 context', async () => {
    const dir = await writeConfig()
    try {
      const { stdout } = await runCli(['--use-context', 'stack91', 'es', 'get', '--help'], { cwd: dir, env: { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir } })
      assert.ok(!stdout.includes('--source-exclude-vectors'), 'expected flag filtered for 9.1 context target')
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('hides the stack-9.2 flag when --use-context=name (equals form) selects a 9.1 context', async () => {
    const dir = await writeConfig()
    try {
      const { stdout } = await runCli(['--use-context=stack91', 'es', 'get', '--help'], { cwd: dir, env: { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir } })
      assert.ok(!stdout.includes('--source-exclude-vectors'), 'expected flag filtered for 9.1 context target')
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('honors --config-file=path (equals form)', async () => {
    const dir = await writeConfig()
    const other = await mkdtemp(join(tmpdir(), 'elastic-cli-empty-'))
    try {
      const { stdout } = await runCli([`--config-file=${join(dir, '.elasticrc.yml')}`, '--use-context=stack91', 'es', 'get', '--help'], { cwd: other, env: { HOME: other, USERPROFILE: other, XDG_CONFIG_HOME: other } })
      assert.ok(!stdout.includes('--source-exclude-vectors'), 'expected flag filtered for 9.1 context target')
    } finally {
      await rm(dir, { recursive: true })
      await rm(other, { recursive: true })
    }
  })
})

describe('elastic CLI -- version hints across YAML styles', () => {
  const styles: Record<string, string[]> = {
    'block quoted': ['    elasticsearch:', '      url: http://localhost:9200', '      version: "9.1"'],
    'block plain': ['    elasticsearch:', '      url: http://localhost:9200', '      version: 9.1.0'],
    'flow': ['    elasticsearch: {url: "http://localhost:9200", version: "9.1"}'],
  }
  for (const [style, lines] of Object.entries(styles)) {
    it(`hides the stack-9.2 flag for a 9.1 context written in ${style} style`, async () => {
      const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-style-'))
      const { writeFile } = await import('node:fs/promises')
      await writeFile(join(dir, '.elasticrc.yml'), ['current_context: c', 'contexts:', '  c:', ...lines].join('\n'))
      try {
        const { code, stdout } = await runCli(['es', 'get', '--help'], { cwd: dir, env: { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir } })
        assert.equal(code, 0)
        assert.ok(stdout.includes('--index'), 'expected es get help to render')
        assert.ok(!stdout.includes('--source-exclude-vectors'), 'expected flag filtered for 9.1 context target')
      } finally {
        await rm(dir, { recursive: true })
      }
    })
  }
})

describe('elastic CLI -- config-free commands', () => {
  it('`elastic --version` succeeds without a config file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-noconfig-'))
    try {
      const { code, stdout } = await runCli(['--version'], { cwd: dir, env: { HOME: dir } })
      assert.equal(code, 0, `expected exit code 0, got ${code}`)
      assert.equal(stdout.trim(), version)
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('`elastic -V` succeeds without a config file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-noconfig-'))
    try {
      const { code, stdout } = await runCli(['-V'], { cwd: dir, env: { HOME: dir } })
      assert.equal(code, 0, `expected exit code 0, got ${code}`)
      assert.equal(stdout.trim(), version)
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('`elastic version` succeeds without a config file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-noconfig-'))
    try {
      const { code, stdout } = await runCli(['version', '--json'], { cwd: dir, env: { HOME: dir } })
      assert.equal(code, 0, `expected exit code 0, got ${code}`)
      const parsed = JSON.parse(stdout)
      assert.ok('version' in parsed)
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('`elastic version` without --json outputs plain text', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-noconfig-'))
    try {
      const { code, stdout } = await runCli(['version'], { cwd: dir, env: { HOME: dir } })
      assert.equal(code, 0, `expected exit code 0, got ${code}`)
      assert.match(stdout.trim(), /^Elastic CLI v\d+\.\d+\.\d+$/)
    } finally {
      await rm(dir, { recursive: true })
    }
  })
})

describe('elastic CLI -- stack command tree', () => {
  it('top-level help lists `stack` and not `es` or `kb`', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-help-'))
    try {
      const { code, stdout } = await runCli(['--help'], { cwd: dir, env: { HOME: dir } })
      assert.equal(code, 0, `expected exit code 0, got ${code}`)
      assert.match(stdout, /^\s*stack\s/m, 'expected `stack` in top-level help')
      assert.doesNotMatch(stdout, /^\s*es\s/m, '`es` must not appear as a top-level command')
      assert.doesNotMatch(stdout, /^\s*kb\s/m, '`kb` must not appear as a top-level command')
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('top-level help points agents at schema discovery', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-help-agents-'))
    try {
      const { code, stdout } = await runCli(['--help'], { cwd: dir, env: { HOME: dir } })
      assert.equal(code, 0, `expected exit code 0, got ${code}`)
      assert.match(stdout, /LEARN MORE/, 'expected LEARN MORE footer in top-level help')
      assert.match(stdout, /cli-schema/, 'expected cli-schema pointer in top-level help')
      assert.match(stdout, /--help --json/, 'expected --help --json pointer in top-level help')
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('`elastic stack --help` lists `es` and `kb` sub-groups with aliases', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-stack-help-'))
    try {
      const { code, stdout } = await runCli(['stack', '--help'], { cwd: dir, env: { HOME: dir } })
      assert.equal(code, 0, `expected exit code 0, got ${code}`)
      assert.match(stdout, /es\|elasticsearch/m, 'expected `es|elasticsearch` under stack')
      assert.match(stdout, /kb\|kibana/m, 'expected `kb|kibana` under stack')
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('`elastic stack es --help` lists namespace groups (indices, cluster, ml)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-stack-es-help-'))
    try {
      const { code, stdout } = await runCli(['stack', 'es', '--help'], { cwd: dir, env: { HOME: dir } })
      assert.equal(code, 0, `expected exit code 0, got ${code}`)
      assert.match(stdout, /^\s*indices\s/m, 'expected `indices` group')
      assert.match(stdout, /^\s*cluster\s/m, 'expected `cluster` group')
      assert.match(stdout, /^\s*ml\s/m, 'expected `ml` group')
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('`elastic stack elasticsearch --help` works as alias for `elastic stack es`', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-es-alias-'))
    try {
      const { code, stdout } = await runCli(['stack', 'elasticsearch', '--help'], { cwd: dir, env: { HOME: dir } })
      assert.equal(code, 0, `expected exit code 0, got ${code}`)
      assert.match(stdout, /^\s*indices\s/m, 'expected `indices` group via elasticsearch alias')
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('`elastic stack kibana --help` works as alias for `elastic stack kb`', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-kb-alias-'))
    try {
      const { code, stdout } = await runCli(['stack', 'kibana', '--help'], { cwd: dir, env: { HOME: dir } })
      assert.equal(code, 0, `expected exit code 0, got ${code}`)
      assert.match(stdout, /kb\b/m, 'expected kb-related content via kibana alias')
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('`elastic kb --help` aliases to stack kb without a deprecation warning', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-kb-alias-'))
    try {
      const { code, stdout, stderr } = await runCli(['kb', '--help'], { cwd: dir, env: { HOME: dir } })
      assert.equal(code, 0, `expected exit code 0, got ${code}`)
      assert.doesNotMatch(stderr, /deprecated/i, 'expected no deprecation warning on stderr')
      assert.match(stdout, /kb\|kibana/m, 'expected kb commands in output')
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('`elastic es --help` aliases to stack es', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-es-alias-'))
    try {
      const { code, stdout, stderr } = await runCli(['es', '--help'], { cwd: dir, env: { HOME: dir } })
      assert.equal(code, 0, `expected exit code 0, got ${code}`)
      assert.doesNotMatch(stderr, /deprecated/i, 'expected no deprecation warning on stderr')
      assert.match(stdout, /es\|elasticsearch/m, 'expected es commands in output')
    } finally {
      await rm(dir, { recursive: true })
    }
  })
})

describe('elastic CLI -- command and option error ordering', () => {
  it('reports an unknown subcommand before parsing its trailing options', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-unknown-command-'))
    await writeFile(join(dir, '.elasticrc.yml'), [
      'current_context: local',
      'contexts:',
      '  local:',
      '    elasticsearch:',
      '      url: http://localhost:9200',
      '',
    ].join('\n'))

    try {
      const { code, stderr } = await runCli(
        ['stack', 'es', 'serch', '--index', 'my-index'],
        { cwd: dir, env: { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir } }
      )

      assert.equal(code, 1)
      assert.match(stderr, /unknown command: serch/)
      assert.doesNotMatch(stderr, /unknown option/)
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('still reports an unknown option for a valid command', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-unknown-option-'))
    await writeFile(join(dir, '.elasticrc.yml'), [
      'current_context: local',
      'contexts:',
      '  local:',
      '    elasticsearch:',
      '      url: http://localhost:9200',
      '',
    ].join('\n'))

    try {
      const { code, stderr } = await runCli(
        ['stack', 'es', 'search', '--not-a-real-option'],
        { cwd: dir, env: { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir } }
      )

      assert.equal(code, 1)
      assert.match(stderr, /unknown option '--not-a-real-option'/)
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('reports an unknown option when no subcommand is provided', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-group-unknown-option-'))
    await writeFile(join(dir, '.elasticrc.yml'), [
      'current_context: local',
      'contexts:',
      '  local:',
      '    elasticsearch:',
      '      url: http://localhost:9200',
      '',
    ].join('\n'))

    try {
      const { code, stderr } = await runCli(
        ['stack', 'es', '--not-a-real-option'],
        { cwd: dir, env: { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir } }
      )

      assert.equal(code, 1)
      assert.match(stderr, /unknown option '--not-a-real-option'/)
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('reports an unknown command after the option separator', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-option-separator-'))
    await writeFile(join(dir, '.elasticrc.yml'), [
      'current_context: local',
      'contexts:',
      '  local:',
      '    elasticsearch:',
      '      url: http://localhost:9200',
      '',
    ].join('\n'))

    try {
      const { code, stderr } = await runCli(
        ['stack', 'es', '--', 'serch'],
        { cwd: dir, env: { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir } }
      )

      assert.equal(code, 1)
      assert.match(stderr, /unknown command: serch/)
      assert.doesNotMatch(stderr, /unknown option/)
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('suggests the closest sibling for a near misspelling', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-suggest-command-'))
    await writeFile(join(dir, '.elasticrc.yml'), [
      'current_context: local',
      'contexts:',
      '  local:',
      '    elasticsearch:',
      '      url: http://localhost:9200',
      '',
    ].join('\n'))

    try {
      const { code, stderr } = await runCli(
        ['stack', 'es', 'indice'],
        { cwd: dir, env: { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir } }
      )

      assert.equal(code, 1)
      assert.match(stderr, /unknown command: indice/)
      assert.match(stderr, /Did you mean indices/)
    } finally {
      await rm(dir, { recursive: true })
    }
  })
})

describe('elastic CLI -- --help --json', () => {
  it('`elastic --help --json` emits structured JSON help', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-help-json-'))
    try {
      const { code, stdout } = await runCli(['--help', '--json'], { cwd: dir, env: { HOME: dir } })
      assert.equal(code, 0, `expected exit code 0, got ${code}`)
      const parsed = JSON.parse(stdout) as {
        name: string
        description: string
        usage: string
        options: Array<{ flags: string }>
        commands: Array<{ name: string }>
      }
      assert.equal(parsed.name, 'elastic')
      assert.ok(parsed.options.some((o) => o.flags.includes('--json')), 'expected --json option in JSON help')
      assert.ok(parsed.commands.some((c) => c.name === 'stack'), 'expected stack command in JSON help')
      assert.ok(parsed.commands.some((c) => c.name === 'version'), 'expected version command in JSON help')
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('`elastic --json --help` works regardless of flag order', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-help-json-order-'))
    try {
      const { code, stdout } = await runCli(['--json', '--help'], { cwd: dir, env: { HOME: dir } })
      assert.equal(code, 0, `expected exit code 0, got ${code}`)
      const parsed = JSON.parse(stdout) as { name: string }
      assert.equal(parsed.name, 'elastic')
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('`elastic --help` (without --json) still emits plain text', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-help-text-'))
    try {
      const { code, stdout } = await runCli(['--help'], { cwd: dir, env: { HOME: dir } })
      assert.equal(code, 0, `expected exit code 0, got ${code}`)
      assert.match(stdout, /^Usage: elastic/m, 'expected text help format')
      assert.throws(() => JSON.parse(stdout), 'text help should not be valid JSON')
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('`elastic --no-color --help` accepts the flag and lists it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-help-no-color-'))
    try {
      const { code, stdout } = await runCli(['--no-color', '--help'], { cwd: dir, env: { HOME: dir } })
      assert.equal(code, 0, `expected exit code 0, got ${code}`)
      assert.match(stdout, /--no-color/, 'expected --no-color in help output')
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('global --no-color does not clobber a per-command --color value', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-kb-color-'))
    try {
      await writeFile(join(dir, '.elasticrc.yml'), [
        'current_context: local',
        'contexts:',
        '  local:',
        '    kibana:',
        '      url: http://localhost:5601',
        '      auth: { api_key: k }',
      ].join('\n'))
      const env = { HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir, ELASTIC_CLI_CONFIG_FILE: '' }
      const withColor = await runCli(
        ['stack', 'kb', 'tags', 'post-tags', '--name', 't', '--description', 'd', '--color', '#772299', '--dry-run'],
        { cwd: dir, env },
      )
      assert.equal(withColor.code, 0, `expected exit code 0, got ${withColor.code}: ${withColor.stderr}`)
      assert.match(withColor.stdout, /dry run: inputs valid/)
      const withoutColor = await runCli(
        ['stack', 'kb', 'tags', 'post-tags', '--name', 't', '--description', 'd', '--dry-run'],
        { cwd: dir, env },
      )
      assert.equal(withoutColor.code, 0, `expected exit code 0, got ${withoutColor.code}: ${withoutColor.stderr}`)
      assert.match(withoutColor.stdout, /dry run: inputs valid/)
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('`elastic <group> --help --json` emits JSON help for groups', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-group-help-json-'))
    try {
      const { code, stdout } = await runCli(['sanitize', '--help', '--json'], { cwd: dir, env: { HOME: dir } })
      assert.equal(code, 0, `expected exit code 0, got ${code}`)
      const parsed = JSON.parse(stdout) as { name: string; commands: Array<{ name: string }> }
      assert.equal(parsed.name, 'sanitize')
      assert.ok(parsed.commands.length > 0, 'expected sanitize sub-commands in JSON help')
    } finally {
      await rm(dir, { recursive: true })
    }
  })
})

describe('elastic CLI -- alias rewriting with option values', () => {
  it('correctly rewrites es alias when --command-profile value is also "es"', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-alias-'))
    const configPath = join(dir, 'config.yml')
    await writeFile(configPath, [
      'current_context: local',
      'contexts:',
      '  local:',
      '    elasticsearch:',
      '      url: http://localhost:9200',
      '',
    ].join('\n'))

    try {
      const result = await new Promise<{ stdout: string; stderr: string; code: number | null }>((resolve) => {
        const proc = spawn(
          process.execPath,
          ['dist/cli.js', '--config-file', configPath, '--command-profile', 'es', 'es', '--help'],
          { cwd: join(dirname(fileURLToPath(import.meta.url)), '..') }
        )
        let stdout = ''
        let stderr = ''
        proc.stdout.on('data', (chunk) => { stdout += chunk })
        proc.stderr.on('data', (chunk) => { stderr += chunk })
        proc.on('close', (code) => { resolve({ stdout, stderr, code }) })
      })

      // Should show es help, not error about invalid command
      assert.match(result.stdout, /Interact with the Elasticsearch API/)
      assert.equal(result.code, 0)
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  it('correctly rewrites kb alias when --config-file value is "kb"', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-alias-'))
    const configPath = join(dir, 'kb')  // config file named "kb"
    await writeFile(configPath, [
      'current_context: local',
      'contexts:',
      '  local:',
      '    kibana:',
      '      url: http://localhost:5601',
      '',
    ].join('\n'))

    try {
      const result = await new Promise<{ stdout: string; stderr: string; code: number | null }>((resolve) => {
        const proc = spawn(
          process.execPath,
          ['dist/cli.js', '--config-file', configPath, 'kb', '--help'],
          { cwd: join(dirname(fileURLToPath(import.meta.url)), '..') }
        )
        let stdout = ''
        let stderr = ''
        proc.stdout.on('data', (chunk) => { stdout += chunk })
        proc.stderr.on('data', (chunk) => { stderr += chunk })
        proc.on('close', (code) => { resolve({ stdout, stderr, code }) })
      })

      // Should show kb help, not error about invalid command
      assert.match(result.stdout, /Interact with the Kibana API/)
      assert.equal(result.code, 0)
    } finally {
      await rm(dir, { recursive: true })
    }
  })
})

describe('elastic CLI -- JSON mode error hygiene', () => {
  it('emits only JSON to stderr (no stack trace) when --json and input validation fails', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-json-err-'))
    const configPath = join(dir, 'config.yml')
    await writeFile(configPath, [
      'current_context: local',
      'contexts:',
      '  local:',
      '    elasticsearch:',
      '      url: http://localhost:9200',
      '',
    ].join('\n'))
    try {
      // Pass an invalid --size (string instead of number) so validation fails
      const { code, stderr } = await runCli(
        ['--json', '--config-file', configPath, 'es', 'search', '--index', 'test', '--size', 'not-a-number'],
      )
      assert.equal(code, 1, `expected exit code 1, got ${code}`)
      // stderr must be valid JSON -- no stack trace mixed in
      let parsed: unknown
      try {
        parsed = JSON.parse(stderr.trim())
      } catch {
        assert.fail(`stderr is not valid JSON. Got:\n${stderr}`)
      }
      const err = (parsed as Record<string, unknown>)['error'] as Record<string, unknown>
      assert.ok(err != null, 'expected { error: ... } shape')
      assert.equal(err['code'], 'input_validation_failed')
    } finally {
      await rm(dir, { recursive: true })
    }
  })
})
describe('elastic CLI -- version detection only runs for stack subcommands', () => {
  async function withCountingServer (fn: (url: string, hits: () => number) => Promise<void>): Promise<void> {
    const { createServer } = await import('node:http')
    let n = 0
    const server = createServer((_req, res) => { n++; res.writeHead(401).end() })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    try { await fn(`http://127.0.0.1:${port}`, () => n) } finally { server.close() }
  }

  for (const args of [['es'], ['cloud'], ['stack']]) {
    it(`does not sniff for \`elastic ${args.join(' ')}\``, async () => {
      await withCountingServer(async (url, hits) => {
        const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-nosniff-'))
        try {
          const configPath = join(dir, 'config.yml')
          await writeFile(configPath, `current_context: a\ncontexts:\n  a:\n    elasticsearch:\n      url: ${url}\n      auth:\n        api_key: k\n`)
          await runCli(args, { cwd: dir, env: { HOME: dir, USERPROFILE: dir, ELASTIC_CLI_CONFIG_FILE: configPath } })
          assert.equal(hits(), 0)
        } finally {
          await rm(dir, { recursive: true })
        }
      })
    })
  }
})

describe('elastic CLI -- extension dispatch honors global config flags', { skip: process.platform === 'win32' }, () => {
  // The extension is a shell script that echoes the context URL it was given and its args.
  async function withExtension (fn: (dir: string, cfg: string) => Promise<void>): Promise<void> {
    const dir = await mkdtemp(join(tmpdir(), 'elastic-cli-ext-ctx-'))
    try {
      const run = join(dir, 'run')
      await writeFile(run, '#!/bin/sh\necho "URL=$ELASTIC_ES_URL ARGS=$*"\n', { mode: 0o755 })
      await mkdir(join(dir, '.elastic'))
      await writeFile(join(dir, '.elastic', 'extensions.json'), JSON.stringify([{ name: 'dumpenv', source: `local:${dir}`, path: dir, entrypoint: run }]))
      const cfg = join(dir, 'cfg.yml')
      await writeFile(cfg, [
        'current_context: a',
        'contexts:',
        '  a: { elasticsearch: { url: "http://a.example:9200" } }',
        '  b: { elasticsearch: { url: "http://b.example:9200" } }',
      ].join('\n'))
      await fn(dir, cfg)
    } finally {
      await rm(dir, { recursive: true })
    }
  }

  const cases: Array<[string, string[], string]> = [
    ['--use-context before the extension name', ['--use-context', 'b', 'dumpenv', 'x'], 'URL=http://b.example:9200 ARGS=x'],
    ['--use-context=name before the extension name', ['--use-context=b', 'dumpenv', 'x'], 'URL=http://b.example:9200 ARGS=x'],
    ['--use-context leading the extension args', ['dumpenv', '--use-context', 'b', 'x'], 'URL=http://b.example:9200 ARGS=x'],
    ['--use-context after an extension arg (forwarded)', ['dumpenv', 'x', '--use-context', 'b'], 'URL=http://a.example:9200 ARGS=x --use-context b'],
    ['--use-context after -- (forwarded)', ['dumpenv', '--', '--use-context', 'b'], 'URL=http://a.example:9200 ARGS=-- --use-context b'],
    ['-- before the extension name (args forwarded)', ['--use-context', 'b', '--', 'dumpenv', '--use-context', 'a'], 'URL=http://b.example:9200 ARGS=--use-context a'],
    ['--json before the extension name', ['--json', 'dumpenv', 'x'], 'URL=http://a.example:9200 ARGS=x'],
    ['--json after the extension name (forwarded)', ['dumpenv', '--json', 'x'], 'URL=http://a.example:9200 ARGS=--json x'],
    ['--help after the extension name', ['dumpenv', '--help'], 'URL=http://a.example:9200 ARGS=--help'],
    ['-h after the extension name', ['dumpenv', '-h'], 'URL=http://a.example:9200 ARGS=-h'],
    ['--help after the name with a leading context flag', ['--use-context', 'b', 'dumpenv', '--help'], 'URL=http://b.example:9200 ARGS=--help'],
    // An unknown profile fails the config load, so no credentials reach the extension.
    ['--command-profile before the extension name', ['--command-profile', 'bogus', 'dumpenv', 'x'], 'URL= ARGS=x'],
  ]
  for (const [name, args, expected] of cases) {
    it(name, async () => {
      await withExtension(async (dir, cfg) => {
        const { code, stdout } = await runCli(args, { cwd: dir, env: { HOME: dir, USERPROFILE: dir, ELASTIC_CLI_CONFIG_FILE: cfg } })
        assert.equal(code, 0)
        assert.equal(stdout.trim(), expected)
      })
    })
  }

  it('--help before the extension name shows root help', async () => {
    await withExtension(async (dir) => {
      const { code, stdout } = await runCli(['--help', 'dumpenv'], { cwd: dir, env: { HOME: dir, USERPROFILE: dir, ELASTIC_CLI_CONFIG_FILE: '' } })
      assert.equal(code, 0)
      assert.match(stdout, /^Usage: elastic/m)
      assert.doesNotMatch(stdout, /ARGS=/)
    })
  })

  it('-h before the extension name shows root help', async () => {
    await withExtension(async (dir) => {
      const { code, stdout } = await runCli(['-h', 'dumpenv'], { cwd: dir, env: { HOME: dir, USERPROFILE: dir, ELASTIC_CLI_CONFIG_FILE: '' } })
      assert.equal(code, 0)
      assert.match(stdout, /^Usage: elastic/m)
      assert.doesNotMatch(stdout, /ARGS=/)
    })
  })

  it('--help before -- still shows root help', async () => {
    await withExtension(async (dir) => {
      const { code, stdout } = await runCli(['--help', '--', 'dumpenv'], { cwd: dir, env: { HOME: dir, USERPROFILE: dir, ELASTIC_CLI_CONFIG_FILE: '' } })
      assert.equal(code, 0)
      assert.match(stdout, /^Usage: elastic/m)
      assert.doesNotMatch(stdout, /ARGS=/)
    })
  })

  it('root --help does not run an installed extension', async () => {
    await withExtension(async (dir) => {
      const { code, stdout } = await runCli(['--help'], { cwd: dir, env: { HOME: dir, USERPROFILE: dir, ELASTIC_CLI_CONFIG_FILE: '' } })
      assert.equal(code, 0)
      assert.match(stdout, /^Usage: elastic/m)
      assert.doesNotMatch(stdout, /ARGS=/)
    })
  })

  it('a built-in command --help does not run an installed extension', async () => {
    await withExtension(async (dir) => {
      const { code, stdout } = await runCli(['version', '--help'], { cwd: dir, env: { HOME: dir, USERPROFILE: dir, ELASTIC_CLI_CONFIG_FILE: '' } })
      assert.equal(code, 0)
      assert.match(stdout, /version/i)
      assert.doesNotMatch(stdout, /ARGS=/)
    })
  })

  it('--config-file before the extension name', async () => {
    await withExtension(async (dir, cfg) => {
      const { code, stdout } = await runCli(['--config-file', cfg, 'dumpenv', 'x'], { cwd: dir, env: { HOME: dir, USERPROFILE: dir, ELASTIC_CLI_CONFIG_FILE: '' } })
      assert.equal(code, 0)
      assert.equal(stdout.trim(), 'URL=http://a.example:9200 ARGS=x')
    })
  })
})
