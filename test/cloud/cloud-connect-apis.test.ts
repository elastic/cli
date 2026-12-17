/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { loadCloudConnectApis } from '../../src/cloud/cloud-connect-apis.ts'
import { buildCloudRequestParams } from '../../src/cloud/request-builder.ts'
import { extractSchemaArgs } from '../../src/lib/json-schema-args.ts'
import { resolveRootRef } from '../../src/lib/json-schema-refs.ts'

async function def (name: string) {
  const found = (await loadCloudConnectApis()).find((d) => d.name === name)
  assert.ok(found, `missing ${name}`)
  return found
}

function build (d: Awaited<ReturnType<typeof def>>, input: Record<string, unknown>) {
  return buildCloudRequestParams(d, { options: {}, input }, extractSchemaArgs(resolveRootRef(d.input!)))
}

describe('loadCloudConnectApis', () => {
  it('loads and memoises the Cloud Connect definitions', async () => {
    const first = await loadCloudConnectApis()
    assert.equal(first.length, 12)
    assert.equal(await loadCloudConnectApis(), first)
    assert.ok(first.some((d) => d.name === 'rotate-cluster-api-key' && d.destructive === true))
    assert.ok(first.some((d) => d.name === 'create-cluster' && d.destructive === false))
  })

  it('routes delete-cluster If-Match as a header, not a body field', async () => {
    const params = build(await def('delete-cluster'), { id: 'c1', 'If-Match': 'etag-1' })
    assert.deepEqual(params, {
      method: 'DELETE',
      path: '/api/v1/cloud-connected/clusters/c1',
      headers: { 'If-Match': 'etag-1' },
    })
  })

  it('encodes an adversarial cluster id', async () => {
    const params = build(await def('delete-cluster'), { id: '../x?#' })
    assert.equal(params.path, '/api/v1/cloud-connected/clusters/..%2Fx%3F%23')
    assert.equal(params.headers, undefined)
  })
})
