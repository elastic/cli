/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { kbApiManifest, loadKbApi, loadKbApisInFile } from '../../src/kb/apis.ts'
import { kbNamespaceFile } from '../helpers/kb-manifest.ts'

describe('loadKbApisInFile', () => {
  it('flattens post-alerting-rule-id\'s allOf body into top-level properties', async () => {
    const defs = await loadKbApisInFile(kbNamespaceFile('alerting', 'post-alerting-rule-id'))
    const create = defs.find((d) => d.namespace === 'alerting' && d.name === 'post-alerting-rule-id')
    assert.ok(create?.input != null)

    const props = create.input['properties'] as Record<string, Record<string, unknown>>
    // path param stays present
    assert.equal(props['id']?.['x-found-in'], 'path')
    // body fields merged in from the allOf entry
    assert.ok('name' in props)
    assert.ok('schedule' in props)
    assert.equal(props['consumer']?.['type'], 'string')
    assert.equal(props['rule_type_id']?.['type'], 'string')
    assert.deepEqual(new Set(create.input['required'] as string[]), new Set(['id', 'name', 'consumer', 'schedule', 'rule_type_id']))
    assert.equal('allOf' in create.input, false)
  })

  it('promotes an x-body-root object into top-level flag properties', async () => {
    const defs = await loadKbApisInFile(kbNamespaceFile('connectors', 'post-actions-connector-id'))
    const create = defs.find((d) => d.name === 'post-actions-connector-id')
    assert.ok(create?.input != null)

    const props = create.input['properties'] as Record<string, Record<string, unknown>>
    // path param stays; opaque `body` wrapper is gone
    assert.equal(props['id']?.['x-found-in'], 'path')
    assert.equal('body' in props, false)
    // body fields promoted and routed to the request body
    assert.equal(props['connector_type_id']?.['x-found-in'], 'body')
    assert.equal(props['name']?.['x-found-in'], 'body')
    assert.ok('config' in props)
    assert.deepEqual(
      new Set(create.input['required'] as string[]),
      new Set(['id', 'name', 'connector_type_id'])
    )
  })

  it('keeps the --body blob when a body sub-field collides with a top-level key', async () => {
    const defs = await loadKbApisInFile(kbNamespaceFile('spaces', 'put-spaces-space-id'))
    const put = defs.find((d) => d.name === 'put-spaces-space-id')
    assert.ok(put?.input != null)

    const props = put.input['properties'] as Record<string, Record<string, unknown>>
    // body.id would collide with path id, so promotion is skipped
    assert.equal(props['body']?.['x-body-root'], true)
  })

  it('loads a namespace file whose stem contains a dot', async () => {
    const defs = await loadKbApisInFile(kbNamespaceFile('agent-builder', 'get-agent-builder-a2a-agentid-json'))
    assert.ok(defs.length > 0)
  })

  it('leaves no unresolved sidecar $refs in nested input schemas', async () => {
    const defs = await loadKbApisInFile(kbNamespaceFile('connectors', 'post-actions-connector-id'))
    const create = defs.find((d) => d.name === 'post-actions-connector-id')
    assert.ok(create?.input != null)

    const refs: string[] = []
    JSON.stringify(create.input, (key, value) => {
      if (key === '$ref' && typeof value === 'string') refs.push(value)
      return value
    })
    assert.ok(refs.length > 0, 'expected the schema to contain $refs')
    assert.deepEqual(refs.filter((r) => !r.startsWith('#/$defs/')), [])

    const $defs = create.input['$defs'] as Record<string, unknown>
    for (const ref of refs) {
      assert.ok(ref.slice('#/$defs/'.length) in $defs, `missing $defs entry for ${ref}`)
    }
  })

  it('returns the cached promise on a repeated call for the same namespace file', async () => {
    const [first, second] = await Promise.all([
      loadKbApisInFile(kbNamespaceFile('connectors', 'post-actions-connector-id')),
      loadKbApisInFile(kbNamespaceFile('connectors', 'post-actions-connector-id')),
    ])
    assert.equal(first, second)
    assert.ok(first.length > 0)
  })
})

describe('loadKbApi', () => {
  it('locates a definition by manifest entry', async () => {
    const meta = kbApiManifest.find((m) => m.name === 'get-spaces-space') ?? kbApiManifest[0]!
    const def = await loadKbApi(meta)
    assert.equal(def.name, meta.name)
    assert.equal(def.namespace, meta.namespace)
  })

  it('throws when the manifest entry has no match in its namespace file', async () => {
    const meta = kbApiManifest[0]!
    await assert.rejects(
      async () => loadKbApi({ ...meta, name: 'does-not-exist-in-file' }),
      /internal error: manifest entry ".*" has no match in/
    )
  })
})
