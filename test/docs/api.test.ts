/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { docsApi } from '../../src/docs/client.ts'
import { createApiGroup, createApiGetCommand, createApiListCommand, createApiSearchCommand } from '../../src/docs/api.ts'
import type { ApiDeps } from '../../src/docs/api.ts'
import { _testSetStdinReader } from '../../src/factory.ts'
import type { OpaqueCommandHandle } from '../../src/factory.ts'
import { captureDuring } from '../helpers/capture.ts'

const realFetch = globalThis.fetch

describe('docsApi', () => {
  afterEach(() => { globalThis.fetch = realFetch })

  function install (body: string, status = 200): Array<{ url: string; init: RequestInit }> {
    const calls: Array<{ url: string; init: RequestInit }> = []
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return new Response(body, { status })
    }) as typeof fetch
    return calls
  }

  it('adds no query string when there are no params', async () => {
    const calls = install(JSON.stringify({ apis: [] }))
    await docsApi('/apis', { version: undefined })
    assert.equal(calls[0]!.url, 'https://www.elastic.co/docs/_api/v1/apis')
  })

  it('GETs the path with encoded params, dropping null and undefined', async () => {
    const calls = install(JSON.stringify({ totalHits: 1, results: [] }))
    const reply = await docsApi('/apis/elasticsearch/operations', { q: 'GET /{index}/_search?x=1#y', version: undefined, include_deprecated: true, size: null })
    assert.deepEqual(reply, { totalHits: 1, results: [] })
    assert.equal(calls[0]!.url, 'https://www.elastic.co/docs/_api/v1/apis/elasticsearch/operations?q=GET+%2F%7Bindex%7D%2F_search%3Fx%3D1%23y&include_deprecated=true')
    assert.equal(calls[0]!.init.method, undefined)
    assert.equal(calls[0]!.init.redirect, 'error')
    assert.deepEqual(calls[0]!.init.headers, { Accept: 'application/json, application/problem+json' })
  })

  const problem = {
    type: 'https://docs-v3-preview.elastic.dev/elastic/docs-builder/tree/main/data/api#operation-not-found',
    title: 'API operation not found',
    status: 404,
    detail: 'No API operation matches nope in elasticsearch.',
    traceId: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
  }

  it('throws the detail of an RFC 9457 problem', async () => {
    install(JSON.stringify(problem), 404)
    await assert.rejects(docsApi('/apis/elasticsearch/operations/nope', {}), /^Error: docs api error \(404\): No API operation matches nope in elasticsearch\.$/)
  })

  it('falls back to the title of a problem without a detail', async () => {
    install(JSON.stringify({ ...problem, detail: undefined }), 404)
    await assert.rejects(docsApi('/apis/elasticsearch/operations/nope', {}), /^Error: docs api error \(404\): API operation not found$/)
  })

  it('keeps the status text for JSON that is not a problem', async () => {
    install(JSON.stringify({ errorType: 'operation_not_found', message: 'old shape' }), 404)
    await assert.rejects(docsApi('/apis', {}), /^Error: docs api error \(404\): Not Found$/)
  })

  it('names a 2xx reply that is not JSON instead of throwing a SyntaxError', async () => {
    install('<html>maintenance</html>', 200)
    await assert.rejects(docsApi('/apis', {}), /^Error: docs api error \(200\): the reply is not JSON$/)
  })

  it('drops an HTML error page and keeps the status', async () => {
    install('<html>forbidden</html>', 403)
    await assert.rejects(docsApi('/apis', {}), /^Error: docs api error \(403\): Forbidden$/)
  })
})

async function run (cmd: OpaqueCommandHandle, argv: string[], stdin = ''): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const restoreStdin = _testSetStdinReader(() => stdin)
  cmd.exitOverride()
  // Error output, such as the --json error object, goes through Commander's writeErr.
  const errors: string[] = []
  cmd.configureOutput({ writeOut: () => {}, writeErr: (s) => { errors.push(s) } })
  let thrown = false
  const captured = await captureDuring(async () => {
    try {
      await cmd.parseAsync(argv, { from: 'user' })
    } catch {
      // exitOverride turns validation failures into a thrown CommanderError
      thrown = true
    }
  }).finally(restoreStdin)
  const exitCode = thrown ? 1 : Number(process.exitCode ?? 0)
  process.exitCode = 0
  return { stdout: captured.stdout.join(''), stderr: captured.stderr.join('') + errors.join(''), exitCode }
}

/** Answers each call with the next reply; the last one repeats. */
function fake (...replies: unknown[]): { deps: ApiDeps; calls: Array<{ path: string; params: Record<string, unknown> }> } {
  const calls: Array<{ path: string; params: Record<string, unknown> }> = []
  return { calls, deps: { docsApi: async (path, params) => { calls.push({ path, params }); return replies[Math.min(calls.length, replies.length) - 1] } } }
}

const op = { api: 'elasticsearch', title: 'Get cluster health', url: '/docs/api/doc/elasticsearch/operation/operation-cluster-health', method: 'GET', path: '/_cluster/health', operationId: 'cluster-health', endpoints: [] }

describe('docs api commands', () => {
  it('groups search, get and list under api', () => {
    assert.deepEqual(createApiGroup().commands.map((c) => c.name()), ['search', 'get', 'list'])
  })

  it('search sends the positional query as q with its flags to the API\'s operations', async () => {
    const { deps, calls } = fake({ query: 'health', totalHits: 1, results: [{ operation: op, score: 1, matchedFields: [] }] })
    const { stdout, exitCode } = await run(createApiSearchCommand(deps), ['GET /_cluster/health', '--api', 'elasticsearch', '--include-deprecated', '--size', '5'])
    assert.equal(exitCode, 0)
    assert.deepEqual(calls, [{ path: '/apis/elasticsearch/operations', params: { q: 'GET /_cluster/health', version: undefined, include_deprecated: true, size: 5, page: 1 } }])
    assert.match(stdout, /GET {4}\/_cluster\/health {2}\(cluster-health\)/)
    assert.match(stdout, /https:\/\/www\.elastic\.co\/docs\/api\/doc\/elasticsearch\/operation\/operation-cluster-health/)
  })

  it('search rejects an out-of-range page size before calling the server', async () => {
    const { deps, calls } = fake({})
    const { exitCode } = await run(createApiSearchCommand(deps), ['x', '--api', 'elasticsearch', '--size', '0'])
    assert.equal(exitCode, 1)
    assert.equal(calls.length, 0)
  })

  it('search rejects an unknown key in JSON input', async () => {
    const { deps, calls } = fake({})
    const { exitCode } = await run(createApiSearchCommand(deps), [], '{"query":"x","api":"elasticsearch","bogus":1}')
    assert.equal(exitCode, 1)
    assert.equal(calls.length, 0)
  })

  it('get with an endpoint reads every match in the API with its fields in one request', async () => {
    const other = { ...op, operationId: 'indices-get', path: '/{index}' }
    const level = { name: 'level', path: 'level', type: 'string', location: 'query', description: 'Detail level' }
    const { deps, calls } = fake({ totalHits: 2, results: [{ operation: op, versions: ['9'], fields: [level], body: 'Body' }, { operation: other, versions: [], fields: [] }] })
    const { stdout, exitCode } = await run(createApiGetCommand(deps), ['GET /_cluster/health', '--api', 'elasticsearch', '--include-body'])
    assert.equal(exitCode, 0)
    assert.deepEqual(calls, [{ path: '/apis/elasticsearch/operations', params: { endpoint: 'GET /_cluster/health', version: undefined, view: 'full', include_body: true } }])
    assert.match(stdout, /# Get cluster health/)
    assert.match(stdout, /query {4}level <string> Detail level/)
    assert.match(stdout, /\nBody\n/)
    assert.match(stdout, /Other matches:\nGET {4}\/\{index\} {2}\(indices-get\)/)
  })

  it('get --json returns one operation shape for an endpoint lookup', async () => {
    const { deps } = fake({ totalHits: 1, results: [{ operation: op, versions: ['9'], fields: [] }] })
    const cmd = createApiGetCommand(deps)
    cmd.option('--json')
    const { stdout } = await run(cmd, ['GET /_cluster/health', '--api', 'elasticsearch', '--json'])
    assert.deepEqual(JSON.parse(stdout), { operation: op, versions: ['9'], fields: [], body: null, otherMatches: [] })
  })

  it('get with an endpoint that nothing serves fails', async () => {
    const { deps, calls } = fake({ totalHits: 0, results: [] })
    const { stdout, exitCode } = await run(createApiGetCommand(deps), ['GET /nope', '--api', 'elasticsearch'])
    assert.equal(exitCode, 1)
    assert.equal(stdout, '')
    assert.equal(calls.length, 1)
  })

  it('get with an operation id and an api reads the operation by its id', async () => {
    const { deps, calls } = fake({ operation: op, versions: [], fields: [], otherMatches: [] })
    const { exitCode } = await run(createApiGetCommand(deps), ['cluster-health', '--api', 'elasticsearch', '--api-version', '9'])
    assert.equal(exitCode, 0)
    assert.deepEqual(calls, [{ path: '/apis/elasticsearch/operations/cluster-health', params: { version: '9', include_body: undefined } }])
  })

  it('get encodes the api key and the operation id into one path segment each', async () => {
    const { deps, calls } = fake({ operation: op, versions: [], fields: [], otherMatches: [] })
    await run(createApiGetCommand(deps), ['--operation-id', '../x?y=1#z', '--api', 'a/b'])
    assert.equal(calls[0]!.path, '/apis/a%2Fb/operations/..%2Fx%3Fy%3D1%23z')
  })

  it('get rejects both an operation id and an endpoint without calling the server', async () => {
    const { deps, calls } = fake({})
    const { exitCode } = await run(createApiGetCommand(deps), ['--operation-id', 'a', '--endpoint', 'GET /b', '--api', 'elasticsearch'])
    assert.equal(exitCode, 1)
    assert.equal(calls.length, 0)
  })

  it('get reports a server error with exit code 1', async () => {
    const cmd = createApiGetCommand({ docsApi: async () => { throw new Error('No API operation matches nope.') } })
    const { stdout, exitCode } = await run(cmd, ['nope', '--api', 'elasticsearch'])
    assert.equal(exitCode, 1)
    assert.equal(stdout, '')
  })

  it('search without a query fails without calling the server', async () => {
    const { deps, calls } = fake({})
    const { exitCode } = await run(createApiSearchCommand(deps), [])
    assert.equal(exitCode, 1)
    assert.equal(calls.length, 0)
  })

  it('search reports no results', async () => {
    const { deps } = fake({ query: 'x', totalHits: 0, results: [] })
    assert.equal((await run(createApiSearchCommand(deps), ['x', '--api', 'elasticsearch'])).stdout, 'No operations found.\n')
  })

  it('get prints the description, body, deprecation and other matches', async () => {
    const { deps } = fake({
      operation: { ...op, description: 'Checks health.', deprecated: true },
      versions: [],
      fields: [{ name: 'index', path: 'index', type: 'string', location: 'path', description: '' }],
      body: 'Full body.',
      otherMatches: [{ ...op, api: 'kibana', path: '/api/health' }],
    })
    const { stdout } = await run(createApiGetCommand(deps), ['cluster-health', '--api', 'elasticsearch'])
    assert.match(stdout, /\[deprecated\]/)
    assert.match(stdout, /Checks health\./)
    assert.match(stdout, /path {5}index <string>\n/)
    assert.match(stdout, /Full body\./)
    assert.match(stdout, /Other matches:\nGET {4}\/api\/health/)
  })

  it('falls back to JSON when --output-fields strips what the formatter reads', async () => {
    const { deps } = fake({ query: 'x', totalHits: 3, results: [] })
    const cmd = createApiSearchCommand(deps)
    cmd.option('--output-fields <fields>')
    const { stdout } = await run(cmd, ['x', '--api', 'elasticsearch', '--output-fields', 'totalHits'])
    assert.deepEqual(JSON.parse(stdout), { totalHits: 3 })
  })

  it('list without a key lists the APIs', async () => {
    const { deps, calls } = fake({ apis: [{ key: 'elasticsearch', title: 'Elasticsearch API', url: '/x', versions: ['main', '9'] }] })
    const { stdout } = await run(createApiListCommand(deps), [])
    assert.deepEqual(calls[0], { path: '/apis', params: {} })
    assert.match(stdout, /elasticsearch\s+Elasticsearch API {2}\[main, 9\]/)
  })

  it('list keeps a space between an API key longer than the column and its title', async () => {
    const { deps } = fake({ apis: [
      { key: 'es', title: 'Short', url: '/x', versions: ['main'] },
      { key: 'elasticsearch-serverless', title: 'Elasticsearch Serverless API', url: '/x', versions: ['main'] },
    ] })
    const { stdout } = await run(createApiListCommand(deps), [])
    assert.equal(stdout, 'es                        Short  [main]\nelasticsearch-serverless  Elasticsearch Serverless API  [main]\n')
  })

  it('list with a key counts the API\'s groups', async () => {
    const { deps, calls } = fake({ api: 'kibana', totalOperations: 41, groups: [{ name: 'cluster', count: 1 }, { name: 'ml', count: 40 }] })
    const { stdout } = await run(createApiListCommand(deps), ['kibana'])
    assert.deepEqual(calls[0], { path: '/apis/kibana/groups', params: { version: undefined } })
    assert.equal(stdout, 'cluster (1)\nml (40)\n')
  })

  it('list with a group lists its operations a page at a time', async () => {
    const { deps, calls } = fake({ totalHits: 12, results: [{ operation: op }] })
    const { stdout } = await run(createApiListCommand(deps), ['elasticsearch', '--group', 'cluster', '--page', '2'])
    assert.deepEqual(calls[0], { path: '/apis/elasticsearch/operations', params: { version: undefined, group: 'cluster', page: 2, size: undefined } })
    assert.match(stdout, /^GET {4}\/_cluster\/health {2}\(cluster-health\)\n.*\n1 of 12 operations\n$/)
  })

  it('list encodes the api key into one path segment', async () => {
    const { deps, calls } = fake({ api: 'x', totalOperations: 0, groups: [] })
    await run(createApiListCommand(deps), ['../x'])
    assert.equal(calls[0]!.path, '/apis/..%2Fx/groups')
  })

  it('search and list send --api-version as the version query parameter', async () => {
    const search = fake({ totalHits: 0, results: [] })
    await run(createApiSearchCommand(search.deps), ['health', '--api', 'elasticsearch', '--api-version', '9'])
    assert.equal(search.calls[0]!.params['version'], '9')
    assert.equal('api_version' in search.calls[0]!.params, false)
    const list = fake({ groups: [] })
    await run(createApiListCommand(list.deps), ['elasticsearch', '--api-version', '8'])
    assert.deepEqual(list.calls[0], { path: '/apis/elasticsearch/groups', params: { version: '8' } })
  })

  it('list rejects --api-version without an api key', async () => {
    const { deps, calls } = fake({})
    const { exitCode } = await run(createApiListCommand(deps), ['--api-version', '9'])
    assert.equal(exitCode, 1)
    assert.equal(calls.length, 0)
  })

  // The schema enforces these before any handler runs, so --dry-run rejects what a real run would.
  for (const dryRun of [[], ['--dry-run']]) {
    const mode = dryRun.length > 0 ? ' under --dry-run' : ''
    for (const [name, create, argv] of [
      ['search without a query', createApiSearchCommand, []],
      ['search with a blank query', createApiSearchCommand, ['   ']],
      ['search without --api', createApiSearchCommand, ['x']],
      ['search with a blank --api', createApiSearchCommand, ['x', '--api', ' ']],
      ['get without an operation', createApiGetCommand, []],
      ['get with a blank operation', createApiGetCommand, ['  ']],
      ['get with both an endpoint and an operation id', createApiGetCommand, ['GET /_cluster/health', '--operation-id', 'cluster-health', '--api', 'elasticsearch']],
      ['get without --api', createApiGetCommand, ['cluster-health']],
      ['list with --group but no api', createApiListCommand, ['--group', 'cluster']],
      ['list with --page but no --group', createApiListCommand, ['elasticsearch', '--page', '2']],
      ['list with a blank api', createApiListCommand, [' ']],
      ['list with a blank --api', createApiListCommand, ['--api', '']],
      ['list with a blank --group', createApiListCommand, ['elasticsearch', '--group', '']],
      ['list with a whitespace --group', createApiListCommand, ['elasticsearch', '--group', '  ']],
      ['list with a blank --api-version', createApiListCommand, ['elasticsearch', '--api-version', '']],
      ['search with a blank --api-version', createApiSearchCommand, ['x', '--api', 'elasticsearch', '--api-version', ' ']],
      ['get with a blank --api-version', createApiGetCommand, ['cluster-health', '--api', 'elasticsearch', '--api-version', '']],
      ['get with --version, the CLI\'s own flag', createApiGetCommand, ['cluster-health', '--api', 'elasticsearch', '--version', '9']],
      // `.` and `..` survive encodeURIComponent and URL parsing resolves them, leaving the intended route.
      ['search with the query as an argument and as --query', createApiSearchCommand, ['foo', '--query', 'bar', '--api', 'elasticsearch']],
      ['get with the operation as an argument and as --operation-id', createApiGetCommand, ['cluster-health', '--operation-id', 'nodes-info', '--api', 'elasticsearch']],
      ['get with the operation as an argument and as --endpoint', createApiGetCommand, ['GET /_cluster/health', '--endpoint', 'GET /_nodes', '--api', 'elasticsearch']],
      ['list with the api as an argument and as --api', createApiListCommand, ['elasticsearch', '--api', 'kibana']],
      ['list with the api ..', createApiListCommand, ['..']],
      ['list with the api .', createApiListCommand, ['.']],
      ['list with --api ..', createApiListCommand, ['--api', '..']],
      ['search with --api ..', createApiSearchCommand, ['x', '--api', '..']],
      ['get with the operation id ..', createApiGetCommand, ['..', '--api', 'elasticsearch']],
      ['get with --operation-id .', createApiGetCommand, ['--operation-id', '.', '--api', 'elasticsearch']],
      ['get with --api ..', createApiGetCommand, ['cluster-health', '--api', '..']],
    ] as const) {
      it(`rejects ${name}${mode} without calling the server`, async () => {
        const { deps, calls } = fake({})
        const { exitCode } = await run(create(deps), [...argv, ...dryRun])
        assert.equal(exitCode, 1)
        assert.equal(calls.length, 0)
      })
    }
  }

  // A flag must not turn a JSON root that is not an object into a valid input.
  for (const root of ['null', '42', 'true', '[]', '"x"']) {
    for (const dryRun of [[], ['--dry-run']]) {
      it(`rejects the JSON root ${root} given with --api${dryRun.length > 0 ? ' under --dry-run' : ''}`, async () => {
        const { deps, calls } = fake({})
        const { exitCode } = await run(createApiGetCommand(deps), ['cluster-health', '--api', 'elasticsearch', ...dryRun], root)
        assert.equal(exitCode, 1)
        assert.equal(calls.length, 0)
      })
    }
  }

  it('still merges --api into a JSON object', async () => {
    const { deps, calls } = fake({ operation: {}, versions: [], fields: [] })
    const { exitCode } = await run(createApiGetCommand(deps), ['--api', 'elasticsearch'], '{"operation_id":"cluster-health"}')
    assert.equal(exitCode, 0)
    assert.equal(calls[0]?.path, '/apis/elasticsearch/operations/cluster-health')
  })

  // --no-validate skips the schema; the path encoding still refuses a dot segment before any request.
  for (const [name, create, argv] of [
    ['list', createApiListCommand, ['..']],
    ['get', createApiGetCommand, ['..', '--api', 'elasticsearch']],
  ] as const) {
    it(`${name} with a dot segment and --no-validate fails with input_error without calling the server`, async () => {
      const { deps, calls } = fake({})
      const cmd = create(deps)
      cmd.option('--json')
      const { stderr, exitCode } = await run(cmd, [...argv, '--no-validate', '--json'])
      assert.equal(exitCode, 1)
      assert.equal(calls.length, 0)
      assert.equal(JSON.parse(stderr).error.code, 'input_error')
    })
  }

  it('accepts a valid query under --dry-run without calling the server', async () => {
    const { deps, calls } = fake({})
    const { exitCode } = await run(createApiGetCommand(deps), ['GET /_cluster/health', '--api', 'elasticsearch', '--dry-run'])
    assert.equal(exitCode, 0)
    assert.equal(calls.length, 0)
  })

  it('--json passes the server reply through unchanged', async () => {
    const reply = { apis: [] }
    const { deps } = fake(reply)
    const cmd = createApiListCommand(deps)
    cmd.option('--json')
    const { stdout } = await run(cmd, ['--json'])
    assert.deepEqual(JSON.parse(stdout), reply)
  })
})
