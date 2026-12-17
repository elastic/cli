/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { buildKibanaRequestParams } from '../../src/kb/request-builder.ts'
import type { KbApiDefinition } from '../../src/kb/types.ts'
import type { ParsedResult } from '../../src/factory.ts'
import { extractSchemaArgs } from '../../src/lib/json-schema-args.ts'
import { kbNamespaceFile } from '../helpers/kb-manifest.ts'

function build (def: KbApiDefinition, p: ParsedResult) {
  return buildKibanaRequestParams(def, p, extractSchemaArgs(def.input))
}

function parsed (input?: Record<string, unknown>): ParsedResult {
  return { options: {}, ...(input !== undefined ? { input } : {}) }
}

describe('buildKibanaRequestParams', () => {
  it('returns method and path for a simple GET', () => {
    const def: KbApiDefinition = {
      name: 'get',
      namespace: 'spaces',
      description: 'List spaces',
      method: 'GET',
      path: '/api/spaces/space',
    }
    const result = build(def, parsed())
    assert.equal(result.method, 'GET')
    assert.equal(result.path, '/api/spaces/space')
    assert.equal(result.body, undefined)
    assert.equal(result.multipartFields, undefined)
  })

  describe('x-found-in space', () => {
    const def: KbApiDefinition = {
      name: 'get-rule',
      namespace: 'alerting',
      description: 'Get a rule',
      method: 'GET',
      path: '/api/alerting/rule/{id}',
      input: {
        type: 'object',
        properties: {
          id: { type: 'string', 'x-found-in': 'path' },
          space_id: { type: 'string', 'x-found-in': 'space' },
        },
        required: ['id'],
      },
    }

    it('prefixes the path with /s/<space_id> and keeps it out of query and body', () => {
      const result = build(def, parsed({ id: 'r1', space_id: 'marketing' }))
      assert.equal(result.path, '/s/marketing/api/alerting/rule/r1')
      assert.equal(result.querystring, undefined)
      assert.equal(result.body, undefined)
    })

    it('leaves the path unprefixed when space_id is absent', () => {
      assert.equal(build(def, parsed({ id: 'r1' })).path, '/api/alerting/rule/r1')
    })

    it('accepts lowercase letters, digits, "_" and "-"', () => {
      assert.equal(build(def, parsed({ id: 'r1', space_id: 'a-b_9' })).path, '/s/a-b_9/api/alerting/rule/r1')
    })

    // Kibana only routes /s/<id> when the ID matches /^[a-z0-9_-]+$/.
    for (const bad of ['', '.', '..', 'a/b?#', 'Marketing', '\ud800', null, 1]) {
      it(`rejects space_id ${JSON.stringify(bad)}`, () => {
        assert.throws(() => build(def, parsed({ id: 'r1', space_id: bad })), { code: 'input_error' })
      })
    }
  })

  it('sends a body field named "file" as JSON for a non-multipart endpoint', () => {
    // Constructed: no real non-multipart definition has a body field named `file`,
    // so this guards against reintroducing a value-based multipart heuristic.
    const def: KbApiDefinition = {
      name: 'create',
      namespace: 'spaces',
      description: 'Create a space',
      method: 'POST',
      path: '/api/spaces/space',
      input: {
        type: 'object',
        properties: {
          file: { type: 'string', 'x-found-in': 'body' },
        },
      },
    }
    const result = build(def, parsed({ file: 'not-an-upload' }))
    assert.deepEqual(result.body, { file: 'not-an-upload' })
    assert.equal(result.multipartFields, undefined)
  })

  it('sends every body field as multipart for a real multipart definition', async () => {
    const { loadKbApisInFile } = await import('../../src/kb/apis.ts')
    const defs = await loadKbApisInFile(kbNamespaceFile('saved-objects', 'post-saved-objects-resolve-import-errors'))
    const def = defs.find((d) => d.name === 'post-saved-objects-resolve-import-errors')
    assert.ok(def != null, 'expected post-saved-objects-resolve-import-errors to exist')
    const result = build(def, parsed({
      file: 'ndjson-contents',
      retries: '[{"type":"index-pattern"}]',
      createNewCopies: true,
    }))
    assert.deepEqual(result.multipartFields, { file: 'ndjson-contents', retries: '[{"type":"index-pattern"}]' })
    assert.equal(result.body, undefined)
    assert.deepEqual(result.querystring, { createNewCopies: 'true' })
  })

  it('sends streams content import as multipart not JSON', async () => {
    const { loadKbApisInFile } = await import('../../src/kb/apis.ts')
    const defs = await loadKbApisInFile(kbNamespaceFile('streams', 'post-streams-name-content-import'))
    const def = defs.find((d) => d.name === 'post-streams-name-content-import')
    assert.ok(def != null, 'expected post-streams-name-content-import to exist')
    const result = build(def, parsed({
      name: 'logs.otel.cli-ft',
      content: '/tmp/pack.zip',
      include: '{"objects":{"all":{}}}',
    }))
    assert.deepEqual(result.multipartFields, {
      content: '/tmp/pack.zip',
      include: '{"objects":{"all":{}}}',
    })
    assert.equal(result.body, undefined)
    assert.equal(result.path, '/api/streams/logs.otel.cli-ft/content/import')
  })

  it('every MULTIPART_ENDPOINTS entry matches a real definition', async () => {
    const { loadAllKbApis } = await import('../../src/kb/apis.ts')
    const { MULTIPART_ENDPOINTS } = await import('../../src/kb/request-builder.ts')
    const real = new Set((await loadAllKbApis()).map((d) => `${d.namespace} ${d.name}`))
    const stale = [...MULTIPART_ENDPOINTS].filter((key) => !real.has(key))
    assert.deepEqual(stale, [], 'stale multipart endpoint keys')
  })

  it('uses the published get-definitions path', async () => {
    const { loadAllKbApis } = await import('../../src/kb/apis.ts')
    const def = (await loadAllKbApis()).find((d) => d.namespace === 'slo' && d.name === 'get-definitions')
    assert.ok(def != null, 'expected slo get-definitions')
    assert.equal(def.path, '/api/observability/slos/_definitions')
    const result = build(def, parsed())
    assert.equal(result.path, '/api/observability/slos/_definitions')
  })

  it('upstream schemas still emit no multipart/binary signal (delete MULTIPART_ENDPOINTS when they do)', async () => {
    const { loadAllKbApis } = await import('../../src/kb/apis.ts')
    const signals = ['contentMediaType', 'contentEncoding', 'x-content-type', 'x-body-format']
    const found: string[] = []
    for (const def of await loadAllKbApis()) {
      const props = (def.input?.['properties'] ?? {}) as Record<string, Record<string, unknown>>
      for (const [name, prop] of Object.entries(props)) {
        const hit = signals.find((key) => prop[key] != null)
        if (hit != null) found.push(`${def.namespace} ${def.name}.${name}: ${hit}`)
        if (prop['format'] === 'binary') found.push(`${def.namespace} ${def.name}.${name}: format=binary`)
      }
    }
    assert.deepEqual(found, [], 'upstream now signals request-body encoding; derive multipart from the schema')
  })

  it('promotes an "x-body-root" field to be the entire body, for a real definition', async () => {
    const { loadAllKbApis } = await import('../../src/kb/apis.ts')
    const defs = await loadAllKbApis()
    const def = defs.find((d) => d.namespace === 'agent-builder' && d.name === 'post-agent-builder-a2a-agentid')
    assert.ok(def != null, 'expected post-agent-builder-a2a-agentid to exist in the manifest')
    const result = build(def, parsed({ agentId: 'a1', body: { hello: 1 } }))
    assert.deepEqual(result.body, { hello: 1 }, 'body value should be the body itself, not nested under "body"')
  })

  it('does not promote when another body field also has a value', () => {
    const def: KbApiDefinition = {
      name: 'post-thing',
      namespace: 'widgets',
      description: 'Post a thing',
      method: 'POST',
      path: '/api/widgets',
      input: {
        type: 'object',
        properties: {
          body: { type: 'object', 'x-found-in': 'body', 'x-body-root': true },
          note: { type: 'string', 'x-found-in': 'body' },
        },
      },
    }
    const result = build(def, parsed({ body: { a: 1 }, note: 'n' }))
    assert.deepEqual(result.body, { body: { a: 1 }, note: 'n' })
  })
})

describe('buildKibanaRequestParams empty-body normalisation (CLI-1)', () => {
  it('sends {} for a POST with optional body fields when none are provided', () => {
    const def: KbApiDefinition = {
      name: 'post-thing',
      namespace: 'widgets',
      description: 'Post a thing',
      method: 'POST',
      path: '/api/widgets',
      input: {
        type: 'object',
        properties: {
          note: { type: 'string', 'x-found-in': 'body' },
        },
      },
    }
    const result = build(def, parsed())
    assert.deepEqual(result.body, {}, 'POST with no body args must send {} not null/undefined')
  })

  it('sends {} for a DELETE with optional body fields when none are provided', () => {
    const def: KbApiDefinition = {
      name: 'delete-thing',
      namespace: 'widgets',
      description: 'Delete things',
      method: 'DELETE',
      path: '/api/widgets',
      input: {
        type: 'object',
        properties: {
          excludedIds: { type: 'array', items: { type: 'string' }, 'x-found-in': 'body' },
        },
      },
    }
    const result = build(def, parsed())
    assert.deepEqual(result.body, {}, 'DELETE with optional body must send {} not omit')
  })

  it('sends {} for a PATCH with optional body fields when none are provided', () => {
    const def: KbApiDefinition = {
      name: 'patch-thing',
      namespace: 'widgets',
      description: 'Patch a thing',
      method: 'PATCH',
      path: '/api/widgets/1',
      input: {
        type: 'object',
        properties: {
          note: { type: 'string', 'x-found-in': 'body' },
        },
      },
    }
    const result = build(def, parsed())
    assert.deepEqual(result.body, {}, 'PATCH with no body args must send {}')
  })

  it('does not set body for a GET with body-routed properties', () => {
    // GET requests must never carry a body regardless of property routing
    const def: KbApiDefinition = {
      name: 'get-thing',
      namespace: 'widgets',
      description: 'Get a thing',
      method: 'GET',
      path: '/api/widgets',
      input: {
        type: 'object',
        properties: {
          note: { type: 'string', 'x-found-in': 'body' },
        },
      },
    }
    const result = build(def, parsed())
    assert.equal(result.body, undefined, 'GET must not send a body')
  })

  it('does not set body for a multipart endpoint with no body fields provided', () => {
    const def: KbApiDefinition = {
      name: 'post-saved-objects-import',
      namespace: 'saved-objects',
      description: 'Import saved objects',
      method: 'POST',
      path: '/api/saved_objects/_import',
      input: {
        type: 'object',
        properties: {
          file: { type: 'string', 'x-found-in': 'body' },
        },
      },
    }
    // With no file provided, multipart endpoints should have neither body nor multipartFields
    const result = build(def, parsed())
    assert.equal(result.body, undefined, 'empty multipart endpoint must not send JSON body')
    assert.equal(result.multipartFields, undefined, 'empty multipart endpoint must not send empty form')
  })

  it('sends {} for a POST with x-body-root field and no input, using a real definition', async () => {
    const { loadAllKbApis } = await import('../../src/kb/apis.ts')
    const apis = await loadAllKbApis()
    const def = apis.find((d) => d.namespace === 'misc' && d.name === 'post-security-role-query')
    assert.ok(def != null, 'expected misc post-security-role-query in manifest')
    const result = build(def, parsed())
    assert.deepEqual(result.body, {}, 'bodyless misc POST must send {} not null/undefined')
  })

  it('sends {} for search-alerts with no args, using a real definition', async () => {
    const { loadAllKbApis } = await import('../../src/kb/apis.ts')
    const apis = await loadAllKbApis()
    const def = apis.find((d) => d.namespace === 'security-detections-api' && d.name === 'search-alerts')
    assert.ok(def != null, 'expected security-detections-api search-alerts in manifest')
    const result = build(def, parsed())
    assert.deepEqual(result.body, {}, 'search-alerts with no args must send {} not null/undefined')
  })

  it('sends {} for delete-all-conversations (DELETE with optional body) using a real definition', async () => {
    const { loadAllKbApis } = await import('../../src/kb/apis.ts')
    const apis = await loadAllKbApis()
    const def = apis.find((d) => d.namespace === 'security-ai-assistant-api' && d.name === 'delete-all-conversations')
    assert.ok(def != null, 'expected security-ai-assistant-api delete-all-conversations in manifest')
    const result = build(def, parsed())
    assert.deepEqual(result.body, {}, 'DELETE with optional body must send {} not null/undefined')
  })
})

describe('buildKibanaRequestParams query arrays', () => {
  function defWithQueryArray (): KbApiDefinition {
    return {
      name: 'get-fleet-agent-status-data',
      namespace: 'elastic-agents',
      description: 'Agent status data',
      method: 'GET',
      path: '/api/fleet/agent_status/data',
      input: {
        type: 'object',
        properties: {
          agentsIds: { type: 'array', items: { type: 'string' }, 'x-found-in': 'query' },
        },
        required: ['agentsIds'],
      },
    }
  }

  it('serializes a query array as JSON', () => {
    const result = build(defWithQueryArray(), parsed({ agentsIds: ['abc'] }))
    assert.deepEqual(result.querystring, { agentsIds: '["abc"]' })
  })

  it('serializes an empty query array as []', () => {
    const result = build(defWithQueryArray(), parsed({ agentsIds: [] }))
    assert.deepEqual(result.querystring, { agentsIds: '[]' })
  })

  it('serializes a multi-value query array as JSON', () => {
    const result = build(defWithQueryArray(), parsed({ agentsIds: ['abc', 'def'] }))
    assert.deepEqual(result.querystring, { agentsIds: '["abc","def"]' })
  })

  it('JSON-encodes adversarial query array elements', () => {
    const result = build(defWithQueryArray(), parsed({ agentsIds: ['../', '?#', ''] }))
    assert.deepEqual(result.querystring, { agentsIds: JSON.stringify(['../', '?#', '']) })
  })

  it('keeps a query array as an array when the schema also accepts a single value', () => {
    const def: KbApiDefinition = {
      name: 'find-cases',
      namespace: 'cases',
      description: 'Search cases',
      method: 'GET',
      path: '/api/cases/_find',
      input: {
        type: 'object',
        properties: {
          tags: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }], 'x-found-in': 'query' },
        },
      },
    }
    assert.deepEqual(build(def, parsed({ tags: ['a', 'b'] })).querystring, { tags: ['a', 'b'] })
    assert.deepEqual(build(def, parsed({ tags: 'a' })).querystring, { tags: 'a' })
    // A string (e.g. from --input-file) is one value, commas and brackets included
    assert.deepEqual(build(def, parsed({ tags: 'ops,prod' })).querystring, { tags: 'ops,prod' })
    assert.deepEqual(build(def, parsed({ tags: ',' })).querystring, { tags: ',' })
    assert.deepEqual(build(def, parsed({ tags: '["a","b"]' })).querystring, { tags: '["a","b"]' })
  })

  it('still stringifies scalar query values', () => {
    const def: KbApiDefinition = {
      name: 'find',
      namespace: 'saved-objects',
      description: 'Find',
      method: 'GET',
      path: '/api/saved_objects/_find',
      input: {
        type: 'object',
        properties: {
          type: { type: 'string', 'x-found-in': 'query' },
          perPage: { type: 'number', 'x-found-in': 'query' },
        },
      },
    }
    const result = build(def, parsed({ type: 'lens', perPage: 20 }))
    assert.deepEqual(result.querystring, { type: 'lens', perPage: '20' })
  })
})

describe('buildKibanaRequestParams path param requiredness (BUG A regression)', () => {
  // ponytail: no real Kibana definition currently has an optional path param
  // (0 of 555 upstream definitions exercise this — see test/kb/register.test.ts),
  // so this exercises the branch with a constructed definition.
  it('strips an optional path param placeholder instead of leaving it literal', () => {
    const def: KbApiDefinition = {
      name: 'get-widget',
      namespace: 'widgets',
      description: 'Get a widget, optionally scoped',
      method: 'GET',
      path: '/api/widgets/{scope}',
      input: {
        type: 'object',
        properties: {
          scope: { type: 'string', 'x-found-in': 'path' },
        },
        // no `required` array -> scope is optional
      },
    }
    const result = build(def, parsed())
    assert.equal(result.path, '/api/widgets')
  })

  it('still interpolates a required path param when provided', () => {
    const def: KbApiDefinition = {
      name: 'get-widget',
      namespace: 'widgets',
      description: 'Get a widget',
      method: 'GET',
      path: '/api/widgets/{id}',
      input: {
        type: 'object',
        properties: {
          id: { type: 'string', 'x-found-in': 'path' },
        },
        required: ['id'],
      },
    }
    const result = build(def, parsed({ id: 'abc' }))
    assert.equal(result.path, '/api/widgets/abc')
  })
})

describe('buildKibanaRequestParams missing required path param', () => {
  it('rejects instead of collapsing get-space into list-spaces', () => {
    const def: KbApiDefinition = {
      name: 'get-space',
      namespace: 'spaces',
      description: 'Get a space',
      method: 'GET',
      path: '/api/spaces/space/{id}',
      input: { type: 'object', properties: { id: { type: 'string', 'x-found-in': 'path' } }, required: ['id'] },
    }
    assert.throws(() => build(def, parsed()), { code: 'input_error', message: 'missing required path parameter "id"' })
  })
})

describe('buildKibanaRequestParams path traversal rejection', () => {
  function defWithPathParam (): KbApiDefinition {
    return {
      name: 'get-space',
      namespace: 'spaces',
      description: 'Get a space',
      method: 'GET',
      path: '/api/spaces/space/{spaceId}',
      input: {
        type: 'object',
        properties: { spaceId: { type: 'string', 'x-found-in': 'path' } },
        required: ['spaceId'],
      },
    }
  }

  it('encodes path params to prevent path traversal', () => {
    const result = build(defWithPathParam(), parsed({ spaceId: '../../../secret?#' }))
    assert.ok(!result.path.includes('../'), 'dot-dot-slash must be encoded')
    assert.equal(result.path, '/api/spaces/space/..%2F..%2F..%2Fsecret%3F%23')
  })

  for (const widening of ['', '.', '..']) {
    it(`rejects "${widening}" as a path param`, () => {
      assert.throws(
        () => build(defWithPathParam(), parsed({ spaceId: widening })),
        (err: unknown) => {
          assert.ok(err instanceof Error)
          assert.equal((err as { code?: string }).code, 'input_error')
          return true
        }
      )
    })
  }
})
