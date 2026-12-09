/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { loadAutoOpsApis } from '../../src/cloud/auto-ops-apis.ts'
import { buildCloudRequestParams } from '../../src/cloud/request-builder.ts'
import { extractSchemaArgs } from '../../src/lib/json-schema-args.ts'
import { resolveRootRef } from '../../src/lib/json-schema-refs.ts'

async function def (name: string) {
  const found = (await loadAutoOpsApis()).find((d) => d.name === name)
  assert.ok(found, `missing ${name}`)
  return found
}

function build (d: Awaited<ReturnType<typeof def>>, input: Record<string, unknown>) {
  return buildCloudRequestParams(d, { options: {}, input }, extractSchemaArgs(resolveRootRef(d.input!)))
}

describe('loadAutoOpsApis', () => {
  it('loads and memoises the AutoOps definitions', async () => {
    const first = await loadAutoOpsApis()
    assert.deepEqual(first.map((d) => d.name).sort(), ['get-insight-by-id', 'search-insights'])
    assert.equal(await loadAutoOpsApis(), first)
  })

  it('routes search-insights to a POST with path params and body fields', async () => {
    const params = build(await def('search-insights'), {
      resourceType: 'deployments', resourceId: 'abc', size: 10, severities: ['critical'],
    })
    assert.deepEqual(params, {
      method: 'POST',
      path: '/api/v1/monitoring/deployments/abc/insights/_search',
      body: { size: 10, severities: ['critical'] },
    })
  })

  it('routes get-insight-by-id to a GET with no body or querystring', async () => {
    const params = build(await def('get-insight-by-id'), {
      resourceType: 'projects', resourceId: 'p1', insightId: 'u-1',
    })
    assert.deepEqual(params, { method: 'GET', path: '/api/v1/monitoring/projects/p1/insights/u-1' })
  })

  it('encodes adversarial path params', async () => {
    const params = build(await def('get-insight-by-id'), {
      resourceType: 'clusters', resourceId: '../x?#', insightId: '/a b',
    })
    assert.equal(params.path, '/api/v1/monitoring/clusters/..%2Fx%3F%23/insights/%2Fa%20b')
  })
})
