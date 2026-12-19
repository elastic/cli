/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { createServer, type IncomingMessage } from 'node:http'
import { promisify } from 'node:util'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { parse as parseYaml } from 'yaml'

const CLI = resolve('dist/cli.js')

interface CliResult {
  exitCode: number
  stdout: string
  stderr: string
  json?: unknown
}

function run (args: string[], env: Record<string, string> = {}): CliResult {
  const res = spawnSync('node', [CLI, ...args, '--json'], {
    encoding: 'utf-8',
    env: { ...process.env, ...env },
  })
  const out: CliResult = {
    exitCode: res.status ?? 1,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
  }
  const body = out.stdout.trim().length > 0 ? out.stdout : out.stderr
  if (body.trim().length > 0) {
    try { out.json = JSON.parse(body) } catch { /* leave undefined */ }
  }
  return out
}

describe('elastic config (integration)', () => {
  let dir: string
  let cfg: string

  before(async () => {
    // Ensure dist/cli.js is built
    try {
      await stat(CLI)
    } catch {
      throw new Error(`${CLI} missing; run \`npm run build\` before these tests`)
    }
    dir = await mkdtemp(join(tmpdir(), 'elastic-cli-cmd-'))
    cfg = join(dir, 'cfg.yml')
  })
  after(async () => rm(dir, { recursive: true, force: true }))

  it('context add creates a config file with one context and sets current_context', async () => {
    const res = run([
      'config', 'context', 'add', 'local',
      '--config-file', cfg,
      '--es-url', 'http://es.invalid:9200',
      '--es-api-key', 'k1',
      '--inline-secrets',
    ])
    assert.equal(res.exitCode, 0, res.stderr)
    assert.equal((res.json as { current: string }).current, 'local')

    if (process.platform !== 'win32') {
      const st = await stat(cfg)
      assert.equal(st.mode & 0o777, 0o600, 'inline secrets must be chmod 0600')
    }
  })

  it('context add infers counterpart Cloud URLs without overwriting explicit flags', async () => {
    const own = join(dir, 'inferred.yml')
    const es = 'https://p-abc.es.us-east-1.aws.elastic.cloud'
    const kb = 'https://p-abc.kb.us-east-1.aws.elastic.cloud'
    const fromEs = run(['config', 'context', 'add', 'from-es', '--config-file', own, '--es-url', es])
    assert.equal(fromEs.exitCode, 0)
    assert.deepEqual((fromEs.json as { warnings: string[] }).warnings, [`Inferred kibana.url=${kb} from --es-url; pass --kb-url to override.`])
    const fromKb = run(['config', 'context', 'add', 'from-kb', '--config-file', own, '--kb-url', kb])
    assert.equal(fromKb.exitCode, 0)
    assert.deepEqual((fromKb.json as { warnings: string[] }).warnings, [`Inferred elasticsearch.url=${es} from --kb-url; pass --es-url to override.`])
    const both = run(['config', 'context', 'add', 'both', '--config-file', own, '--es-url', es, '--kb-url', 'https://custom.kb.example.com'])
    assert.equal(both.exitCode, 0)
    assert.deepEqual((both.json as { warnings: string[] }).warnings, [])
    const parsed = parseYaml(await readFile(own, 'utf-8')) as { contexts: Record<string, unknown> }
    assert.deepEqual(parsed.contexts['from-es'], { elasticsearch: { url: es }, kibana: { url: kb } })
    assert.deepEqual(parsed.contexts['from-kb'], { elasticsearch: { url: es }, kibana: { url: kb } })
    assert.deepEqual(parsed.contexts['both'], { elasticsearch: { url: es }, kibana: { url: 'https://custom.kb.example.com' } })
  })

  describe('context add Kibana URL probe', () => {
    const kbUrl = 'https://dep.kb.us-west2.gcp.elastic-cloud.com'
    const settings = JSON.stringify({ defaults: { xpack: { security: { authc: { realms: { saml: {
      'cloud-saml-kibana': { sp: { acs: `${kbUrl}/api/security/saml/callback` } },
    } } } } } } })

    // Async spawn: spawnSync would block the event loop serving the fake cluster.
    async function addWithServer (status: number, flags: string[]): Promise<{ requests: IncomingMessage[], json: { warnings: string[] }, ctx: unknown }> {
      const requests: IncomingMessage[] = []
      const server = createServer((req, res) => { requests.push(req); res.writeHead(status).end(status === 200 ? settings : '{}') })
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      const { port } = server.address() as { port: number }
      const own = join(dir, `probe-${port}.yml`)
      try {
        const { stdout } = await promisify(execFile)('node', [CLI, 'config', 'context', 'add', 'p', '--config-file', own, '--inline-secrets', '--json', '--es-url', `http://127.0.0.1:${port}`, ...flags])
        const parsed = parseYaml(await readFile(own, 'utf-8')) as { contexts: Record<string, unknown> }
        return { requests, json: JSON.parse(stdout) as { warnings: string[] }, ctx: parsed.contexts['p'] }
      } finally {
        server.close()
      }
    }

    it('reads the Kibana URL from the SAML realm with the given credentials', async () => {
      const { requests, json, ctx } = await addWithServer(200, ['--es-api-key', 'k'])
      assert.equal(requests.length, 1)
      assert.equal(requests[0]?.url, '/_cluster/settings?include_defaults=true&filter_path=defaults.xpack.security.authc.realms.saml.*.sp.acs')
      assert.equal(requests[0]?.headers.authorization, 'ApiKey k')
      assert.equal((ctx as { kibana?: { url: string } }).kibana?.url, kbUrl)
      assert.ok(json.warnings.includes(`Inferred kibana.url=${kbUrl} from Elasticsearch SAML settings; pass --kb-url to override.`))
    })

    it('uses basic auth when username and password are given', async () => {
      const { requests, ctx } = await addWithServer(200, ['--es-username', 'u', '--es-password', 'p'])
      assert.equal(requests[0]?.headers.authorization, `Basic ${Buffer.from('u:p').toString('base64')}`)
      assert.equal((ctx as { kibana?: { url: string } }).kibana?.url, kbUrl)
    })

    it('still adds the context without a Kibana URL when the probe fails', async () => {
      const { json, ctx } = await addWithServer(403, ['--es-api-key', 'k'])
      assert.equal((ctx as { kibana?: unknown }).kibana, undefined)
      assert.ok(!json.warnings.some(w => w.startsWith('Inferred')))
    })

    it('does not probe without credentials or when --kb-url is given', async () => {
      assert.equal((await addWithServer(200, [])).requests.length, 0)
      assert.equal((await addWithServer(200, ['--es-api-key', 'k', '--kb-url', 'https://kb.example.com'])).requests.length, 0)
    })
  })

  it('context add without any service flags errors with code=no_fields', () => {
    const res = run([
      'config', 'context', 'add', 'barebones',
      '--config-file', cfg,
    ])
    assert.equal(res.exitCode, 1)
    assert.equal((res.json as { error?: { code: string } }).error?.code, 'no_fields')
  })

  it('context add fails with context_exists when the name already exists', () => {
    const res = run([
      'config', 'context', 'add', 'local',
      '--config-file', cfg,
      '--es-url', 'http://es.invalid:9200',
      '--es-api-key', 'k1',
      '--inline-secrets',
    ])
    assert.equal(res.exitCode, 1)
    assert.equal((res.json as { error?: { code: string } }).error?.code, 'context_exists')
  })

  it('context add --force overwrites', () => {
    const res = run([
      'config', 'context', 'add', 'local',
      '--config-file', cfg,
      '--es-url', 'http://other.invalid:9200',
      '--es-api-key', 'k1b',
      '--inline-secrets',
      '--force',
    ])
    assert.equal(res.exitCode, 0, res.stderr)
  })

  it('context list reports current marker', () => {
    const res = run(['config', 'context', 'list', '--config-file', cfg])
    assert.equal(res.exitCode, 0, res.stderr)
    const out = res.json as { contexts: Array<{ name: string; current: boolean }> }
    assert.deepEqual(out.contexts, [{ name: 'local', current: true }])
  })

  it('context list warns about non-string descriptions and omits them from JSON', async () => {
    const own = join(dir, 'invalid-descriptions.yml')
    await writeFile(own, [
      'current_context: local',
      'contexts:',
      '  local:',
      '    description:',
      '    elasticsearch: { url: "http://localhost:9200" }',
      '  archive:',
      '    description: 2024',
      '    elasticsearch: { url: "http://localhost:9200" }',
      '  named:',
      '    description: "2024"',
      '    elasticsearch: { url: "http://localhost:9200" }',
      '',
    ].join('\n'))

    const result = run(['config', 'context', 'list', '--config-file', own])
    assert.equal(result.exitCode, 0, result.stderr)
    assert.deepEqual(result.json, {
      configFile: own,
      current: 'local',
      contexts: [
        { name: 'local', current: true },
        { name: 'archive', current: false },
        { name: 'named', current: false, description: '2024' },
      ],
    })
    assert.deepEqual(result.stderr.trimEnd().split('\n'), [
      'Warning: description for context "local" must be a string. Quote it in the config file or remove it.',
      'Warning: description for context "archive" must be a string. Quote it in the config file or remove it.',
    ])
  })

  it('adds, edits, lists, and clears a context description', async () => {
    const own = join(dir, 'descriptions.yml')
    const url = 'http://localhost:9200'
    await writeFile(own, `current_context: legacy\ncontexts:\n  legacy:\n    elasticsearch:\n      url: ${url}\n`)
    const add = run([
      'config', 'context', 'add', 'metrics', '--config-file', own, '--inline-secrets',
      '--es-url', url, '--description', 'Benchmark results: staging #1',
    ])
    assert.equal(add.exitCode, 0, add.stderr)

    function list (): unknown {
      const result = run(['config', 'context', 'list', '--config-file', own])
      assert.equal(result.exitCode, 0, result.stderr)
      return result.json
    }

    assert.deepEqual(list(), {
      configFile: own,
      current: 'legacy',
      contexts: [
        { name: 'legacy', current: true },
        { name: 'metrics', current: false, description: 'Benchmark results: staging #1' },
      ],
    })

    const description = 'Nightly benchmarks\nIncludes failed races'
    const edit = run(['config', 'context', 'edit', 'metrics', '--config-file', own, '--inline-secrets', '--description', description])
    assert.equal(edit.exitCode, 0, edit.stderr)
    const parsed = parseYaml(await readFile(own, 'utf-8')) as { contexts: Record<string, unknown> }
    assert.deepEqual(parsed.contexts['metrics'], { description, elasticsearch: { url } })
    assert.deepEqual(list(), {
      configFile: own,
      current: 'legacy',
      contexts: [{ name: 'legacy', current: true }, { name: 'metrics', current: false, description }],
    })

    const clear = run(['config', 'context', 'edit', 'metrics', '--config-file', own, '--inline-secrets', '--description', ''])
    assert.equal(clear.exitCode, 0, clear.stderr)
    assert.deepEqual(list(), {
      configFile: own,
      current: 'legacy',
      contexts: [{ name: 'legacy', current: true }, { name: 'metrics', current: false }],
    })
  })

  it('context add with only a description still requires a service', async () => {
    const own = join(dir, 'description-only.yml')
    const res = run(['config', 'context', 'add', 'bare', '--config-file', own, '--description', 'No service'])
    assert.equal(res.exitCode, 1)
    assert.equal((res.json as { error?: { code: string } }).error?.code, 'no_fields')
    await assert.rejects(stat(own), { code: 'ENOENT' })
  })

  it('context add second context keeps current_context on the first', () => {
    const res = run([
      'config', 'context', 'add', 'staging',
      '--config-file', cfg,
      '--es-url', 'https://staging.invalid:9200',
      '--es-api-key', 'k2',
      '--inline-secrets',
    ])
    assert.equal(res.exitCode, 0, res.stderr)
    assert.equal((res.json as { current: string }).current, 'local')
  })

  it('current-context set switches contexts', () => {
    const res = run(['config', 'current-context', 'set', 'staging', '--config-file', cfg])
    assert.equal(res.exitCode, 0, res.stderr)
    assert.equal((res.json as { current: string }).current, 'staging')
  })

  it('current-context set errors on unknown context', () => {
    const res = run(['config', 'current-context', 'set', 'nope', '--config-file', cfg])
    assert.equal(res.exitCode, 1)
    assert.equal((res.json as { error?: { code: string } }).error?.code, 'context_not_found')
  })

  it('current-context get returns the active name', () => {
    const res = run(['config', 'current-context', 'get', '--config-file', cfg])
    assert.equal(res.exitCode, 0, res.stderr)
    assert.equal((res.json as { current: string }).current, 'staging')
  })

  it('context edit --set updates a URL without touching secrets', () => {
    const res = run([
      'config', 'context', 'edit', 'local',
      '--config-file', cfg,
      '--es-url', 'http://new:9200',
      '--inline-secrets',
    ])
    assert.equal(res.exitCode, 0, res.stderr)
  })

  it('context remove of current without --force errors', () => {
    const res = run(['config', 'context', 'remove', 'staging', '--config-file', cfg])
    assert.equal(res.exitCode, 1)
    assert.equal((res.json as { error?: { code: string } }).error?.code, 'current_context')
  })

  it('context remove of non-current succeeds', () => {
    const res = run(['config', 'context', 'remove', 'local', '--config-file', cfg])
    assert.equal(res.exitCode, 0, res.stderr)
  })

  it('context remove last context deletes the config file', async () => {
    const res = run(['config', 'context', 'remove', 'staging', '--config-file', cfg, '--force'])
    assert.equal(res.exitCode, 0, res.stderr)
    await assert.rejects(stat(cfg), { code: 'ENOENT' })
  })

  it('context edit on unknown context errors', async () => {
    await writeFile(cfg, 'current_context: only\ncontexts:\n  only:\n    elasticsearch:\n      url: http://x:9200\n      auth:\n        api_key: k\n')
    const res = run([
      'config', 'context', 'edit', 'missing',
      '--config-file', cfg,
      '--es-url', 'http://y:9200',
    ])
    assert.equal(res.exitCode, 1)
    assert.equal((res.json as { error?: { code: string } }).error?.code, 'context_not_found')
  })

  it('context add emits a stderr warning when a secret flag is supplied', async () => {
    await writeFile(cfg, 'current_context: only\ncontexts:\n  only:\n    elasticsearch:\n      url: http://x:9200\n      auth:\n        api_key: k\n')
    const res = run([
      'config', 'context', 'add', 'withsecret',
      '--config-file', cfg,
      '--es-url', 'http://es.invalid:9200',
      '--es-api-key', 'supersecret',
      '--inline-secrets',
    ])
    assert.ok(res.stderr.includes('Warning:'), 'expected a Warning on stderr')
    assert.ok(res.stderr.includes('--es-api-key'), 'expected --es-api-key in the warning')
    assert.ok(res.stderr.includes('process listings'), 'expected visibility warning text')
  })

  it('context add does not emit a stderr warning when no secret flag is supplied', async () => {
    await writeFile(cfg, 'current_context: only\ncontexts:\n  only:\n    elasticsearch:\n      url: http://x:9200\n      auth:\n        api_key: k\n')
    const res = run([
      'config', 'context', 'add', 'nosecret',
      '--config-file', cfg,
      '--es-url', 'http://localhost:9200',
    ])
    const secretWarning = res.stderr.split('\n').filter(l => l.startsWith('Warning:') && l.includes('process listings'))
    assert.equal(secretWarning.length, 0, 'expected no secret-flag warning on stderr')
  })
})

describe('elastic config context add (home config discovery)', () => {
  let home: string

  before(async () => { home = await mkdtemp(join(tmpdir(), 'elastic-cli-home-write-')) })
  after(async () => rm(home, { recursive: true, force: true }))

  const homeEnv = () => ({ HOME: home, USERPROFILE: home, ELASTIC_CLI_CONFIG_FILE: '' })

  for (const name of ['.elasticrc', '.elasticrc.json', '.elasticrc.yaml']) {
    it(`writes to the existing ~/${name} and creates no ~/.elasticrc.yml (#727)`, async () => {
      const existing = join(home, name)
      await writeFile(existing, JSON.stringify({ current_context: 'a', contexts: { a: { elasticsearch: { url: 'http://a:9200' } } } }))
      try {
        const res = run(['config', 'context', 'add', 'b', '--es-url', 'http://b:9200'], homeEnv())
        assert.equal(res.exitCode, 0, res.stderr)
        const written = await readFile(existing, 'utf-8')
        assert.match(written, /http:\/\/b:9200/)
        if (name.endsWith('.json')) JSON.parse(written)
        await assert.rejects(stat(join(home, '.elasticrc.yml')), { code: 'ENOENT' })
        const list = run(['config', 'context', 'list'], homeEnv())
        assert.deepEqual((list.json as { contexts: Array<{ name: string }> }).contexts.map(c => c.name), ['a', 'b'])
      } finally {
        await rm(existing, { force: true })
      }
    })
  }

  it('creates ~/.elasticrc.yml when no config file exists', async () => {
    const res = run(['config', 'context', 'add', 'fresh', '--es-url', 'http://f:9200'], homeEnv())
    assert.equal(res.exitCode, 0, res.stderr)
    assert.match(await readFile(join(home, '.elasticrc.yml'), 'utf-8'), /fresh/)
    await rm(join(home, '.elasticrc.yml'))
  })
})
