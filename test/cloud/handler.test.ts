/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createCloudHandler, isCreateProjectCommand } from '../../src/cloud/handler.ts'
import type { CloudApiDefinition } from '../../src/cloud/types.ts'
import { HttpResponseError } from '../../src/lib/http-errors.ts'
import type { CloudClient, CloudRequestParams } from '../../src/lib/cloud-client.ts'
import type { ParsedResult } from '../../src/factory.ts'
import { capture } from '../helpers/capture.ts'

function listDef(): CloudApiDefinition {
  return {
    name: 'list',
    namespace: 'deployments',
    description: 'List deployments',
    method: 'GET',
    path: '/api/v1/deployments',
  }
}

function createEsProjectDef(): CloudApiDefinition {
  return {
    name: 'create-elasticsearch-project',
    namespace: 'elasticsearch-projects',
    description: 'Create an Elasticsearch project',
    method: 'POST',
    path: '/api/v1/serverless/projects/elasticsearch',
  }
}

function parsed(input?: Record<string, unknown>, options: Record<string, unknown> = {}): ParsedResult {
  return { options, ...(input !== undefined ? { input } : {}) }
}

function stubClient(response: unknown): CloudClient {
  return {
    baseUrl: 'https://api.elastic-cloud.com',
    request: async () => response,
    _testSetFetch: () => {},
  } as unknown as CloudClient
}

function failingClient(err: Error): CloudClient {
  return {
    baseUrl: 'https://api.elastic-cloud.com',
    request: async () => { throw err },
    requestWithMeta: async () => { throw err },
    _testSetFetch: () => {},
  } as unknown as CloudClient
}

describe('createCloudHandler', () => {
  it('returns the API response as JsonValue', async () => {
    const handler = createCloudHandler(listDef(), {
      getCloudClient: () => stubClient({ deployments: [{ id: 'abc' }] }),
      buildCloudRequestParams: () => ({ method: 'GET', path: '/api/v1/deployments' }),
    })
    const result = await handler(parsed())
    assert.deepEqual(result, { deployments: [{ id: 'abc' }] })
  })

  it('passes the definition and parsed result to buildCloudRequestParams', async () => {
    const captured: { def: CloudApiDefinition; parsed: ParsedResult }[] = []
    const def = listDef()
    const p = parsed({ foo: 'bar' })

    const handler = createCloudHandler(def, {
      getCloudClient: () => stubClient({}),
      buildCloudRequestParams: (d, pr) => {
        captured.push({ def: d, parsed: pr })
        return { method: 'GET', path: '/test' }
      },
    })
    await handler(p)
    assert.equal(captured.length, 1)
    assert.strictEqual(captured[0]!.def, def)
    assert.strictEqual(captured[0]!.parsed, p)
  })

  it('derives routing args from the resolved def.input once, at creation', async () => {
    const def: CloudApiDefinition = {
      ...listDef(),
      path: '/api/v1/deployments/{id}',
      input: {
        $ref: '#/$defs/Req',
        $defs: { Req: { type: 'object', properties: { id: { type: 'string', 'x-found-in': 'path' } } } },
      },
    }
    const seen: unknown[] = []
    const handler = createCloudHandler(def, {
      getCloudClient: () => stubClient({}),
      buildCloudRequestParams: (_d, _p, args) => {
        seen.push(args)
        return { method: 'GET', path: '/test' }
      },
    })
    await handler(parsed())
    await handler(parsed())
    assert.equal(seen.length, 2)
    assert.strictEqual(seen[0], seen[1])
    assert.deepEqual((seen[0] as Array<{ schemaKey: string, foundIn: string }>).map((a) => [a.schemaKey, a.foundIn]), [['id', 'path']])
  })

  it('passes the built request params to client.request', async () => {
    const capturedParams: CloudRequestParams[] = []
    const fakeClient = {
      baseUrl: 'https://api.elastic-cloud.com',
      request: async (params: CloudRequestParams) => {
        capturedParams.push(params)
        return { ok: true }
      },
    } as unknown as CloudClient

    const handler = createCloudHandler(listDef(), {
      getCloudClient: () => fakeClient,
      buildCloudRequestParams: () => ({ method: 'POST', path: '/api/v1/test', body: { x: 1 } }),
    })
    await handler(parsed())
    assert.equal(capturedParams.length, 1)
    assert.equal(capturedParams[0]!.method, 'POST')
    assert.equal(capturedParams[0]!.path, '/api/v1/test')
    assert.deepEqual(capturedParams[0]!.body, { x: 1 })
  })

  it('returns a missing_config error when getCloudClient throws', async () => {
    const handler = createCloudHandler(listDef(), {
      getCloudClient: () => { throw new Error('missing_config: No Cloud connection') },
      buildCloudRequestParams: () => ({ method: 'GET', path: '/test' }),
    })
    const result = await handler(parsed())
    assert.deepEqual(result, {
      error: { code: 'missing_config', message: 'missing_config: No Cloud connection' },
    })
  })

  it('returns a cloud_api_error when client.request throws', async () => {
    const handler = createCloudHandler(listDef(), {
      getCloudClient: () => failingClient(new HttpResponseError(404, '{"errors":[{"message":"not found"}]}')),
      buildCloudRequestParams: () => ({ method: 'GET', path: '/test' }),
    })
    const result = await handler(parsed())
    assert.deepEqual(result, {
      error: {
        code: 'cloud_api_error',
        message: 'not found',
        status_code: 404,
        hint: 'Run `elastic cloud hosted deployments list-deployments`.',
      },
    })
  })

  it('parses errors[].message and adds list-regions hint on a bad region', async () => {
    const handler = createCloudHandler(createEsProjectDef(), {
      getCloudClient: () => failingClient(new HttpResponseError(400, '{"errors":[{"message":"project not found for region not-a-region"}]}')),
      buildCloudRequestParams: () => ({ method: 'POST', path: '/api/v1/serverless/projects/elasticsearch' }),
    })
    const result = await handler(parsed()) as { error: { message: string; hint?: string } }
    assert.equal(result.error.message, 'project not found for region not-a-region')
    assert.match(result.error.hint ?? '', /list-regions/)
  })

  it('does not suggest list-regions for a create 400 that is not a region error', async () => {
    for (const message of ['name is required', '', '../', '?#']) {
      const body = JSON.stringify({ errors: [{ message }] })
      const handler = createCloudHandler(createEsProjectDef(), {
        getCloudClient: () => failingClient(new HttpResponseError(400, body)),
        buildCloudRequestParams: () => ({ method: 'POST', path: '/api/v1/serverless/projects/elasticsearch' }),
      })
      const result = await handler(parsed()) as { error: { message: string; hint?: string } }
      assert.equal(result.error.message, message)
      assert.equal(result.error.hint, undefined, JSON.stringify(message))
    }
  })

  it('keeps the ETag mismatch message when the 412 body is a MultiErrorResponse', async () => {
    const body = JSON.stringify({ errors: [{ message: 'precondition failed', code: 'conflict' }] })
    const handler = createCloudHandler({
      name: 'delete-cluster',
      namespace: 'clusters',
      description: 'Disconnect a cluster',
      method: 'DELETE',
      path: '/api/v1/cloud-connected/clusters/{id}',
    }, {
      getCloudClient: () => failingClient(new HttpResponseError(412, body, 'ETag mismatch, GET again')),
      buildCloudRequestParams: () => ({ method: 'DELETE', path: '/api/v1/cloud-connected/clusters/c1' }),
    })
    const result = await handler(parsed()) as { error: { message: string } }
    assert.equal(result.error.message, 'ETag mismatch, GET again')
  })

  it('still reports a 412 body when the client did not send If-Match', async () => {
    const body = JSON.stringify({ errors: [{ message: 'precondition failed' }] })
    const handler = createCloudHandler(listDef(), {
      getCloudClient: () => failingClient(new HttpResponseError(412, body)),
      buildCloudRequestParams: () => ({ method: 'GET', path: '/test' }),
    })
    const result = await handler(parsed()) as { error: { message: string } }
    assert.equal(result.error.message, 'precondition failed')
  })

  it('adds the response ETag for Cloud Connect commands without keying on the command name', async () => {
    for (const spec of [
      { name: 'fetch-cluster', method: 'GET' as const },
      { name: 'patch-cluster', method: 'PATCH' as const },
      { name: 'rotate-cluster-api-key', method: 'POST' as const },
    ]) {
      const handler = createCloudHandler({
        name: spec.name,
        namespace: 'clusters',
        description: 'Cloud Connect',
        method: spec.method,
        path: '/api/v1/cloud-connected/clusters/{id}',
      }, {
        getCloudClient: () => ({
          baseUrl: 'https://api.elastic-cloud.com',
          request: async () => { throw new Error('cloud connect must use requestWithMeta') },
          requestWithMeta: async () => ({ body: { id: 'c1', name: 'prod' }, etag: '"abc"' }),
          _testSetFetch: () => {},
        } as unknown as CloudClient),
        buildCloudRequestParams: () => ({ method: spec.method, path: '/api/v1/cloud-connected/clusters/c1' }),
      })
      const result = await handler(parsed())
      assert.deepEqual(result, { id: 'c1', name: 'prod', etag: '"abc"' })
    }
  })

  it('leaves other Cloud command bodies unchanged when an ETag is available', async () => {
    const handler = createCloudHandler(listDef(), {
      getCloudClient: () => ({
        baseUrl: 'https://api.elastic-cloud.com',
        request: async () => ({ items: [{ id: 'd1' }] }),
        requestWithMeta: async () => { throw new Error('list must use request') },
        _testSetFetch: () => {},
      } as unknown as CloudClient),
      buildCloudRequestParams: () => ({ method: 'GET', path: '/api/v1/deployments' }),
    })
    const result = await handler(parsed())
    assert.deepEqual(result, { items: [{ id: 'd1' }] })
  })

  it('adds Cloud API key hint on 401', async () => {
    const handler = createCloudHandler(listDef(), {
      getCloudClient: () => failingClient(new HttpResponseError(401, '{"errors":[{"message":"unauthorized"}]}')),
      buildCloudRequestParams: () => ({ method: 'GET', path: '/test' }),
    })
    const result = await handler(parsed()) as { error: { message: string; hint?: string } }
    assert.equal(result.error.message, 'unauthorized')
    assert.match(result.error.hint ?? '', /Cloud API key/)
    assert.match(result.error.hint ?? '', /cloud.elastic.co\/account\/keys/)
  })

  it('writes a create hint on stderr for an empty project list and keeps the body', async (t) => {
    const { stderr: chunks } = capture(t)
    const handler = createCloudHandler({
      name: 'list-elasticsearch-projects',
      namespace: 'elasticsearch-projects',
      description: 'List',
      method: 'GET',
      path: '/api/v1/serverless/projects/elasticsearch',
    }, {
      getCloudClient: () => stubClient({ items: [] }),
      buildCloudRequestParams: () => ({ method: 'GET', path: '/api/v1/serverless/projects/elasticsearch' }),
    })
    const result = await handler(parsed())
    assert.deepEqual(result, { items: [] })
    assert.ok(chunks.some((c) => c.includes('elastic cloud serverless projects search create')))
  })

  it('does not hint on a non-empty list', async (t) => {
    const { stderr: chunks } = capture(t)
    const handler = createCloudHandler({
      name: 'list-elasticsearch-projects',
      namespace: 'elasticsearch-projects',
      description: 'List',
      method: 'GET',
      path: '/api/v1/serverless/projects/elasticsearch',
    }, {
      getCloudClient: () => stubClient({ items: [{ id: 'p1' }] }),
      buildCloudRequestParams: () => ({ method: 'GET', path: '/list' }),
    })
    await handler(parsed())
    assert.equal(chunks.join(''), '')
  })

  it('returns a structured input_error when buildCloudRequestParams throws, without calling client.request', async () => {
    const requests: unknown[] = []
    const handler = createCloudHandler(listDef(), {
      getCloudClient: () => ({
        baseUrl: 'https://api.elastic-cloud.com',
        request: async (...args: unknown[]) => { requests.push(args); return {} },
        _testSetFetch: () => {},
      } as unknown as CloudClient),
      buildCloudRequestParams: () => {
        throw Object.assign(new Error('Invalid path parameter ".."'), { code: 'input_error' })
      },
    })
    const result = await handler(parsed()) as Record<string, unknown>
    const err = result['error'] as Record<string, unknown>
    assert.equal(err['code'], 'input_error')
    assert.match(err['message'] as string, /Invalid path parameter/)
    assert.equal(requests.length, 0, 'must fail closed before sending a request')
  })

  it('returns an invalid_request error for a buildCloudRequestParams error with no input_error code', async () => {
    const handler = createCloudHandler(listDef(), {
      getCloudClient: () => stubClient({}),
      buildCloudRequestParams: () => { throw new Error('unexpected bug') },
    })
    const result = await handler(parsed())
    assert.deepEqual(result, {
      error: { code: 'invalid_request', message: 'unexpected bug' },
    })
  })
})

describe('isCreateProjectCommand', () => {
  it('matches all three project types', () => {
    assert.ok(isCreateProjectCommand('create-elasticsearch-project'))
    assert.ok(isCreateProjectCommand('create-observability-project'))
    assert.ok(isCreateProjectCommand('create-security-project'))
  })

  it('does not match other commands', () => {
    assert.ok(!isCreateProjectCommand('list-elasticsearch-projects'))
    assert.ok(!isCreateProjectCommand('delete-elasticsearch-project'))
    assert.ok(!isCreateProjectCommand('create'))
  })
})

describe('--wait polling (#91)', () => {
  it('polls status endpoint until initialized when --wait is set', async () => {
    let pollCount = 0
    const client = {
      baseUrl: 'https://api.elastic-cloud.com',
      request: async (params: CloudRequestParams) => {
        if (params.method === 'POST') {
          return { id: 'proj-123', name: 'demo' }
        }
        pollCount++
        if (pollCount < 3) return { phase: 'initializing' }
        return { phase: 'initialized' }
      },
      _testSetFetch: () => {},
    } as unknown as CloudClient

    const handler = createCloudHandler(createEsProjectDef(), {
      getCloudClient: () => client,
      buildCloudRequestParams: () => ({ method: 'POST', path: '/api/v1/serverless/projects/elasticsearch' }),
      pollIntervalMs: 10,
      pollTimeoutMs: 5000,
    })

    const result = await handler(parsed(undefined, { wait: true }))
    assert.deepEqual(result, { id: 'proj-123', name: 'demo' })
    assert.equal(pollCount, 3)
  })

  it('does not poll when --wait is not set', async () => {
    let pollCount = 0
    const client = {
      baseUrl: 'https://api.elastic-cloud.com',
      request: async (params: CloudRequestParams) => {
        if (params.method === 'POST') return { id: 'proj-123' }
        pollCount++
        return { phase: 'initialized' }
      },
      _testSetFetch: () => {},
    } as unknown as CloudClient

    const handler = createCloudHandler(createEsProjectDef(), {
      getCloudClient: () => client,
      buildCloudRequestParams: () => ({ method: 'POST', path: '/api/v1/serverless/projects/elasticsearch' }),
      pollIntervalMs: 10,
    })

    await handler(parsed())
    assert.equal(pollCount, 0, 'should not poll without --wait')
  })

  it('returns cloud_api_error on poll timeout', async () => {
    const client = {
      baseUrl: 'https://api.elastic-cloud.com',
      request: async (params: CloudRequestParams) => {
        if (params.method === 'POST') return { id: 'proj-123' }
        return { phase: 'initializing' }
      },
      _testSetFetch: () => {},
    } as unknown as CloudClient

    const handler = createCloudHandler(createEsProjectDef(), {
      getCloudClient: () => client,
      buildCloudRequestParams: () => ({ method: 'POST', path: '/api/v1/serverless/projects/elasticsearch' }),
      pollIntervalMs: 10,
      pollTimeoutMs: 50,
    })

    const result = await handler(parsed(undefined, { wait: true })) as { error: { message: string } }
    assert.ok(result.error.message.includes('Timed out'))
  })
})

describe('createCloudHandler request-building errors (BUG C regression)', () => {
  it('returns an invalid_request error naming the missing param when buildCloudRequestParams throws', async () => {
    const handler = createCloudHandler(listDef(), {
      getCloudClient: () => stubClient({}),
      buildCloudRequestParams: () => { throw new Error('missing required path parameter "deployment_id"') },
    })
    const result = await handler(parsed())
    assert.deepEqual(result, {
      error: { code: 'invalid_request', message: 'missing required path parameter "deployment_id"' },
    })
  })
})
