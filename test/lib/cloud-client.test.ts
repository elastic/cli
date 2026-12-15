/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { getCloudClient, _testResetCloudClient } from '../../src/lib/cloud-client.ts'
import { HttpResponseError } from '../../src/lib/http-errors.ts'
import { setResolvedConfig } from '../../src/config/store.ts'
import type { ResolvedConfig } from '../../src/config/types.ts'
import { YamlResponse } from '../../src/lib/yaml-response.ts'

afterEach(() => {
  _testResetCloudClient()
  setResolvedConfig(undefined as unknown as ResolvedConfig)
})

describe('getCloudClient', () => {
  it('throws missing_config when no cloud service is configured', () => {
    setResolvedConfig({ context: { elasticsearch: { url: 'http://localhost:9200', auth: { api_key: 'x' } } } })
    assert.throws(() => getCloudClient(), (err: Error) => {
      assert.match(err.message, /missing_config/)
      assert.match(err.message, /elastic config context add/)
      assert.match(err.message, /--cloud-api-key/)
      assert.doesNotMatch(err.message, /config set/)
      return true
    })
  })

  it('throws missing_config when no config is set at all', () => {
    assert.throws(() => getCloudClient(), /missing_config/)
  })

  it('returns a client with the correct baseUrl', () => {
    setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com', auth: { api_key: 'test-key' } } } })
    const client = getCloudClient()
    assert.equal(client.baseUrl, 'https://api.elastic-cloud.com')
  })

  it('strips trailing slash from baseUrl', () => {
    setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com/', auth: { api_key: 'test-key' } } } })
    const client = getCloudClient()
    assert.equal(client.baseUrl, 'https://api.elastic-cloud.com')
  })

  it('returns the same cached instance on repeated calls', () => {
    setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com', auth: { api_key: 'k' } } } })
    const a = getCloudClient()
    const b = getCloudClient()
    assert.strictEqual(a, b)
  })

  it('returns a fresh instance after _testResetCloudClient', () => {
    setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com', auth: { api_key: 'k' } } } })
    const a = getCloudClient()
    _testResetCloudClient()
    const b = getCloudClient()
    assert.notStrictEqual(a, b)
  })

  it('client.request makes a fetch call with correct method, url, headers', async () => {
    setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com', auth: { api_key: 'my-key' } } } })
    const client = getCloudClient()

    const calls: { url: string; init: RequestInit }[] = []
    client._testSetFetch(((url: string, init: RequestInit) => {
      calls.push({ url, init })
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    }) as typeof fetch)

    const result = await client.request({ method: 'GET', path: '/api/v1/deployments' })
    assert.equal(calls.length, 1)
    assert.equal(calls[0]!.url, 'https://api.elastic-cloud.com/api/v1/deployments')
    assert.equal(calls[0]!.init.method, 'GET')
    const headers = calls[0]!.init.headers as Record<string, string>
    assert.equal(headers['Authorization'], 'ApiKey my-key')
    assert.deepEqual(result, { ok: true })
  })

  it('client.request sends JSON body when provided', async () => {
    setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com', auth: { api_key: 'k' } } } })
    const client = getCloudClient()

    const calls: { init: RequestInit }[] = []
    client._testSetFetch(((url: string, init: RequestInit) => {
      calls.push({ init })
      return Promise.resolve(new Response('{}', { status: 200 }))
    }) as typeof fetch)

    await client.request({ method: 'POST', path: '/api/v1/deployments', body: { name: 'test' } })
    assert.equal(calls[0]!.init.body, JSON.stringify({ name: 'test' }))
  })

  it('client.request throws HttpResponseError carrying the status and raw body', async () => {
    setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com', auth: { api_key: 'k' } } } })
    const client = getCloudClient()
    const body = JSON.stringify({ errors: [{ message: 'not found' }] })
    client._testSetFetch((() => Promise.resolve(new Response(body, { status: 404 }))) as typeof fetch)

    await assert.rejects(client.request({ method: 'GET', path: '/api/v1/bad' }), (err: unknown) => {
      assert.ok(err instanceof HttpResponseError)
      assert.equal(err.statusCode, 404)
      assert.equal(err.body, body)
      assert.equal(err.message, `Cloud API error 404: ${body}`)
      return true
    })
  })

  it('sends If-Match and keeps Authorization on a 412', async () => {
    setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com', auth: { api_key: 'secret-key' } } } })
    const client = getCloudClient()
    let captured: RequestInit = {}
    client._testSetFetch(((url: string, init: RequestInit) => {
      captured = init
      return Promise.resolve(new Response('mismatch', { status: 412 }))
    }) as typeof fetch)

    await assert.rejects(
      client.request({
        method: 'DELETE',
        path: '/api/v1/cloud-connected/clusters/c1',
        headers: { 'If-Match': 'etag-1', Authorization: 'ApiKey stolen' },
      }),
      (err: unknown) => {
        assert.ok(err instanceof HttpResponseError)
        assert.equal(err.statusCode, 412)
        assert.equal(err.message, 'ETag mismatch, GET again')
        return true
      },
    )
    const headers = captured.headers as Record<string, string>
    assert.equal(headers['If-Match'], 'etag-1')
    assert.equal(headers['Authorization'], 'ApiKey secret-key')
    assert.equal(captured.redirect, 'error')
  })

  it('returns the body from request and the ETag from requestWithMeta', async () => {
    setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com', auth: { api_key: 'k' } } } })
    const client = getCloudClient()
    let captured: RequestInit = {}
    const etag = '"' + '../x?#' + '"'
    client._testSetFetch(((url: string, init: RequestInit) => {
      captured = init
      return Promise.resolve(new Response(JSON.stringify({ id: 'c1' }), {
        status: 200,
        headers: { etag, 'content-type': 'application/json' },
      }))
    }) as typeof fetch)

    const body = await client.request({ method: 'GET', path: '/api/v1/cloud-connected/clusters/c1' })
    assert.deepEqual(body, { id: 'c1' })
    const meta = await client.requestWithMeta({ method: 'GET', path: '/api/v1/cloud-connected/clusters/c1' })
    assert.deepEqual(meta, { body: { id: 'c1' }, etag })
    assert.equal(captured.redirect, 'error')
  })

  it('omits etag when the response has no ETag header', async () => {
    setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com', auth: { api_key: 'k' } } } })
    const client = getCloudClient()
    client._testSetFetch((() => Promise.resolve(new Response('{}', { status: 200 }))) as typeof fetch)
    const meta = await client.requestWithMeta({ method: 'GET', path: '/api/v1/deployments' })
    assert.deepEqual(meta, { body: {} })
  })

  it('treats any If-Match casing as the etag mismatch, and ignores a lookalike header', async () => {
    setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com', auth: { api_key: 'k' } } } })
    const client = getCloudClient()
    for (const name of ['if-match', 'IF-MATCH', 'If-Match']) {
      client._testSetFetch((() => Promise.resolve(new Response('mismatch', { status: 412 }))) as typeof fetch)
      await assert.rejects(
        client.request({ method: 'DELETE', path: '/api/v1/cloud-connected/clusters/c1', headers: { [name]: 'etag-1' } }),
        (err: unknown) => {
          assert.ok(err instanceof HttpResponseError)
          assert.equal(err.message, 'ETag mismatch, GET again')
          return true
        },
      )
    }
    client._testSetFetch((() => Promise.resolve(new Response('nope', { status: 412 }))) as typeof fetch)
    await assert.rejects(
      client.request({
        method: 'DELETE',
        path: '/api/v1/cloud-connected/clusters/c1',
        headers: { 'If-Match-Extra': 'etag-1', 'x-if-match': 'etag-1' },
      }),
      (err: unknown) => {
        assert.ok(err instanceof HttpResponseError)
        assert.equal(err.message, 'Cloud API error 412: nope')
        return true
      },
    )
  })

  it('leaves a 412 that did not send If-Match as a Cloud API error', async () => {
    setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com', auth: { api_key: 'k' } } } })
    const client = getCloudClient()
    client._testSetFetch((() => Promise.resolve(new Response('nope', { status: 412 }))) as typeof fetch)
    await assert.rejects(
      client.request({ method: 'POST', path: '/api/v1/deployments' }),
      (err: unknown) => {
        assert.ok(err instanceof HttpResponseError)
        assert.equal(err.message, 'Cloud API error 412: nope')
        return true
      },
    )
  })

  it('sends ApiKey authorization header', async () => {
    setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com', auth: { api_key: 'secret-key' } } } })
    const client = getCloudClient()

    let capturedHeaders: Record<string, string> = {}
    client._testSetFetch(((url: string, init: RequestInit) => {
      capturedHeaders = init.headers as Record<string, string>
      return Promise.resolve(new Response('{}', { status: 200 }))
    }) as typeof fetch)

    await client.request({ method: 'GET', path: '/test' })
    assert.equal(capturedHeaders['Authorization'], 'ApiKey secret-key')
  })

  it('throws missing_config when auth has no api_key', () => {
    setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com', auth: {} } } } as unknown as ResolvedConfig)
    assert.throws(() => getCloudClient(), (err: Error) => {
      assert.match(err.message, /missing_config/)
      assert.match(err.message, /elastic config context add/)
      assert.match(err.message, /--cloud-api-key/)
      assert.doesNotMatch(err.message, /config set/)
      return true
    })
  })

  it('handles empty response body without throwing', async () => {
    setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com', auth: { api_key: 'k' } } } })
    const client = getCloudClient()

    client._testSetFetch((() =>
      Promise.resolve(new Response('', { status: 200 }))
    ) as typeof fetch)

    const result = await client.request({ method: 'DELETE', path: '/api/v1/something' })
    assert.deepEqual(result, {})
  })

  it('wraps a YAML response in a YamlResponse', async () => {
    setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com', auth: { api_key: 'k' } } } })
    const client = getCloudClient()
    client._testSetFetch((() =>
      Promise.resolve(new Response('a: 1\n', { status: 200, headers: { 'content-type': 'application/yaml' } }))
    ) as typeof fetch)

    const result = await client.request({ method: 'GET', path: '/api/v1/something' })
    assert.ok(result instanceof YamlResponse)
    assert.equal(result.text, 'a: 1\n')
  })

  it('throws on a non-JSON, non-YAML body', async () => {
    setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com', auth: { api_key: 'k' } } } })
    const client = getCloudClient()
    client._testSetFetch((() =>
      Promise.resolve(new Response('not json', { status: 200, headers: { 'content-type': 'text/plain' } }))
    ) as typeof fetch)

    await assert.rejects(client.request({ method: 'GET', path: '/api/v1/something' }), SyntaxError)
  })

  describe('ELASTIC_CLOUD_ADMIN_API path rewrite', () => {
    let savedEnv: string | undefined

    beforeEach(() => {
      savedEnv = process.env['ELASTIC_CLOUD_ADMIN_API']
    })

    afterEach(() => {
      if (savedEnv === undefined) {
        delete process.env['ELASTIC_CLOUD_ADMIN_API']
      } else {
        process.env['ELASTIC_CLOUD_ADMIN_API'] = savedEnv
      }
    })

    it('rewrites serverless paths when ELASTIC_CLOUD_ADMIN_API=true', async () => {
      process.env['ELASTIC_CLOUD_ADMIN_API'] = 'true'
      setResolvedConfig({ context: { cloud: { url: 'https://admin.qa.cld.elstc.co', auth: { api_key: 'k' } } } })
      const client = getCloudClient()

      const calls: { url: string }[] = []
      client._testSetFetch(((url: string) => {
        calls.push({ url })
        return Promise.resolve(new Response('[]', { status: 200 }))
      }) as typeof fetch)

      await client.request({ method: 'GET', path: '/api/v1/serverless/regions' })
      assert.equal(calls[0]!.url, 'https://admin.qa.cld.elstc.co/api/v1/admin/serverless/regions')
    })

    it('does not rewrite paths when env var is not set', async () => {
      delete process.env['ELASTIC_CLOUD_ADMIN_API']
      setResolvedConfig({ context: { cloud: { url: 'https://api.elastic-cloud.com', auth: { api_key: 'k' } } } })
      const client = getCloudClient()

      const calls: { url: string }[] = []
      client._testSetFetch(((url: string) => {
        calls.push({ url })
        return Promise.resolve(new Response('[]', { status: 200 }))
      }) as typeof fetch)

      await client.request({ method: 'GET', path: '/api/v1/serverless/regions' })
      assert.equal(calls[0]!.url, 'https://api.elastic-cloud.com/api/v1/serverless/regions')
    })
  })
})
