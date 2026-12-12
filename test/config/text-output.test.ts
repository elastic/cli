/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Command } from 'commander'
import { registerConfigCommands } from '../../src/config/commands.ts'
import { captureDuring } from '../helpers/capture.ts'

const probed: string[] = []
const realFetch = globalThis.fetch
/** Records Kibana URL probes instead of touching the network. */
const noNetwork = (async (url: string | URL | Request) => {
  probed.push(String(url))
  return new Response('{}', { status: 200 })
}) as typeof fetch

/**
 * Runs a config sub-command in-process (text mode), capturing stdout and
 * stderr and restoring process.exitCode (error envelopes set it to 1).
 */
async function runCapture (args: string[]): Promise<{ stdout: string; stderr: string }> {
  const prog = new Command('elastic')
  const group = registerConfigCommands()
  prog.addCommand(group)
  prog.exitOverride()
  group.exitOverride()
  const origExitCode = process.exitCode
  try {
    const { stdout, stderr } = await captureDuring(() => prog.parseAsync(['config', ...args], { from: 'user' }))
    return { stdout: stdout.join(''), stderr: stderr.join('') }
  } finally {
    process.exitCode = origExitCode
  }
}

async function runText (args: string[]): Promise<string> {
  return (await runCapture(args)).stdout
}

describe('config commands text output', () => {
  let dir: string
  let cfg: string

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), 'elastic-cli-text-'))
    cfg = join(dir, 'cfg.yml')
  })
  after(async () => rm(dir, { recursive: true, force: true }))
  before(() => { globalThis.fetch = noNetwork })
  after(() => { globalThis.fetch = realFetch })

  it('context add prints a confirmation sentence', async () => {
    const out = await runText([
      'context', 'add', 'local',
      '--config-file', cfg,
      '--es-url', 'http://localhost:9200',
      '--es-api-key', 'k1',
      '--inline-secrets',
    ])
    assert.match(out, /^Context 'local' added\.\n/)
  })

  it('context add probes through the stubbed global fetch', () => {
    assert.deepEqual(probed.map(u => new URL(u).host), ['localhost:9200'])
  })

  it('context list marks the current context with an asterisk', async () => {
    await runText([
      'context', 'add', 'staging',
      '--config-file', cfg,
      '--es-url', 'https://staging:9200',
      '--es-api-key', 'k2',
      '--inline-secrets',
    ])
    const out = await runText(['context', 'list', '--config-file', cfg])
    assert.equal(out, '* local\n  staging\n')
  })

  it('context list aligns descriptions to the widest name and leaves other rows unpadded', async () => {
    const own = join(dir, 'descriptions.yml')
    await writeFile(own, [
      'current_context: metrics',
      'contexts:',
      '  metrics:',
      '    description: |-',
      '      Nightly benchmarks',
      '      Includes failed races',
      '    elasticsearch: { url: "http://localhost:9200" }',
      '  界:',
      '    description: Wide name',
      '    elasticsearch: { url: "http://localhost:9201" }',
      '  a:',
      '    description: Short name',
      '    elasticsearch: { url: "http://localhost:9201" }',
      '  監視履歴:',
      '    elasticsearch: { url: "http://localhost:9201" }',
      '  "legacy ":',
      '    elasticsearch: { url: "http://localhost:9201" }',
      '  blank:',
      '    description: "  "',
      '    elasticsearch: { url: "http://localhost:9201" }',
      '',
    ].join('\n'))
    assert.equal(await runText(['context', 'list', '--config-file', own]), [
      '* metrics   Nightly benchmarks Includes failed races',
      '  界        Wide name',
      '  a         Short name',
      '  監視履歴',
      '  legacy ',
      '  blank',
      '',
    ].join('\n'))
    assert.equal(await runText(['current-context', 'get', '--config-file', own]), 'metrics\n')
  })

  it('context list aligns names with enclosing and nonspacing marks', async () => {
    const own = join(dir, 'combining-marks.yml')
    await writeFile(own, [
      'current_context: bb',
      'contexts:',
      '  a\u20dd:',
      '    description: Enclosing mark',
      '    elasticsearch: { url: "http://localhost:9200" }',
      '  c\u1ab0\u1ab1:',
      '    description: Nonspacing marks',
      '    elasticsearch: { url: "http://localhost:9200" }',
      '  bb:',
      '    description: Two ASCII letters',
      '    elasticsearch: { url: "http://localhost:9200" }',
      '',
    ].join('\n'))
    assert.equal(await runText(['context', 'list', '--config-file', own]), [
      '  a\u20dd   Enclosing mark',
      '  c\u1ab0\u1ab1   Nonspacing marks',
      '* bb  Two ASCII letters',
      '',
    ].join('\n'))
  })

  it('current-context set prints a switch confirmation', async () => {
    const out = await runText(['current-context', 'set', 'staging', '--config-file', cfg])
    assert.match(out, /^Switched to context 'staging'\.\n/)
  })

  it('current-context get prints just the name', async () => {
    const out = await runText(['current-context', 'get', '--config-file', cfg])
    assert.equal(out, 'staging\n')
  })

  it('context edit prints an update confirmation', async () => {
    const out = await runText([
      'context', 'edit', 'local',
      '--config-file', cfg,
      '--es-url', 'http://new:9200',
      '--inline-secrets',
    ])
    assert.match(out, /^Context 'local' updated\.\n/)
  })

  it('context remove prints a removal confirmation', async () => {
    const out = await runText(['context', 'remove', 'local', '--config-file', cfg])
    assert.match(out, /^Context 'local' removed\.\n/)
  })

  it('context add of an existing name without --force errors', async () => {
    const { stderr } = await runCapture([
      'context', 'add', 'staging',
      '--config-file', cfg,
      '--es-url', 'http://x:9200',
      '--es-api-key', 'k',
      '--inline-secrets',
    ])
    assert.match(stderr, /already exists/)
  })

  it('context add with no fields errors', async () => {
    const { stderr } = await runCapture(['context', 'add', 'bare', '--config-file', cfg])
    assert.match(stderr, /No context fields provided/)
  })

  it('context edit without flags names them when stdin is not a TTY', async () => {
    const origIsTTY = process.stdin.isTTY
    Object.defineProperty(process.stdin, 'isTTY', { value: undefined, configurable: true, writable: true })
    try {
      const { stderr } = await runCapture(['context', 'edit', 'staging', '--config-file', cfg])
      assert.match(stderr, /--es-url/)
      assert.match(stderr, /--es-api-key/)
      assert.match(stderr, /not a TTY/)
    } finally {
      Object.defineProperty(process.stdin, 'isTTY', { value: origIsTTY, configurable: true, writable: true })
    }
  })

  it('context edit of an unknown context errors', async () => {
    const { stderr } = await runCapture([
      'context', 'edit', 'missing',
      '--config-file', cfg,
      '--es-url', 'http://y:9200',
    ])
    assert.match(stderr, /not found/)
  })

  it('current-context set of an unknown context errors', async () => {
    const { stderr } = await runCapture(['current-context', 'set', 'nope', '--config-file', cfg])
    assert.match(stderr, /not found/)
  })

  it('context remove of the current context without --force errors', async () => {
    const { stderr } = await runCapture(['context', 'remove', 'staging', '--config-file', cfg])
    assert.match(stderr, /current context/)
  })

  it('context remove of an unknown context errors', async () => {
    const { stderr } = await runCapture(['context', 'remove', 'ghost', '--config-file', cfg])
    assert.match(stderr, /not found/)
  })

  it('context add --force overwrites an existing context', async () => {
    const out = await runText([
      'context', 'add', 'staging',
      '--config-file', cfg,
      '--es-url', 'http://forced:9200',
      '--es-username', 'user',
      '--es-password', 'pw',
      '--inline-secrets',
      '--force',
    ])
    assert.match(out, /^Context 'staging' added\.\n/)
  })

  it('context remove of the last context deletes the config file', async () => {
    const out = await runText(['context', 'remove', 'staging', '--config-file', cfg, '--force'])
    assert.match(out, /removed/)
    const listOut = await runText(['context', 'list', '--config-file', cfg])
    assert.equal(listOut, 'No contexts configured.\n')
  })
})

describe('context add Kibana lookup', () => {
  let dir: string
  let cfg: string
  // --force so each test reaches the lookup instead of stopping at context_exists.
  const add = (esUrl: string): Promise<{ stdout: string; stderr: string }> => runCapture([
    'context', 'add', 'probe', '--config-file', cfg, '--es-url', esUrl, '--es-api-key', 'k', '--inline-secrets', '--force',
  ])

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), 'elastic-cli-probe-'))
    cfg = join(dir, 'cfg.yml')
    globalThis.fetch = noNetwork
  })
  beforeEach(() => { probed.length = 0 })
  after(async () => {
    globalThis.fetch = realFetch
    await rm(dir, { recursive: true, force: true })
  })

  it('does not send credentials when the context is invalid', async () => {
    const { stderr } = await add('ftp://elastic.example.com:9200')
    assert.match(stderr, /context validation failed/)
    assert.deepEqual(probed, [])
  })

  it('does not send credentials when another block is invalid', async () => {
    const { stderr } = await runCapture([
      'context', 'add', 'probe', '--config-file', cfg, '--es-url', 'https://elastic.example.com', '--es-api-key', 'k',
      '--cloud-url', 'ftp://cloud.example.com', '--inline-secrets', '--force',
    ])
    assert.match(stderr, /context validation failed/)
    assert.deepEqual(probed, [])
  })

  it('does not send credentials when auth is ambiguous', async () => {
    const { stderr } = await runCapture([
      'context', 'add', 'probe', '--config-file', cfg, '--es-url', 'https://elastic.example.com',
      '--es-api-key', 'k', '--es-username', 'u', '--es-password', 'p', '--inline-secrets',
    ])
    assert.match(stderr, /context validation failed/)
    assert.deepEqual(probed, [])
  })

  it('infers the Kibana URL before validating Kibana credentials', async () => {
    const { stdout, stderr } = await runCapture([
      'context', 'add', 'infer-kb', '--config-file', cfg, '--es-url', 'https://p-abc.es.us-east-1.aws.elastic.cloud',
      '--es-api-key', 'k', '--kb-api-key', 'k', '--inline-secrets',
    ])
    assert.doesNotMatch(stderr, /validation failed/)
    assert.match(stdout, /Inferred kibana\.url/)
  })

  it('infers the Elasticsearch URL before validating Elasticsearch credentials', async () => {
    const { stdout, stderr } = await runCapture([
      'context', 'add', 'infer-es', '--config-file', cfg, '--kb-url', 'https://p-abc.kb.us-east-1.aws.elastic.cloud',
      '--kb-api-key', 'k', '--es-api-key', 'k', '--inline-secrets',
    ])
    assert.doesNotMatch(stderr, /validation failed/)
    assert.match(stdout, /Inferred elasticsearch\.url/)
  })

  it('warns before sending credentials over plaintext HTTP to a remote host', async () => {
    const { stderr } = await add('http://elastic.example.com:9200')
    assert.match(stderr, /plaintext HTTP/)
    assert.equal(probed.length, 1)
  })

  it('does not warn for loopback HTTP', async () => {
    const { stderr } = await add('http://localhost:9200')
    assert.doesNotMatch(stderr, /plaintext HTTP/)
    assert.equal(probed.length, 1)
  })
})
