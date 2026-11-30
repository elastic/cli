/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { KB_COMMAND_NAMES, resolveKbCommandName } from '../../src/kb/command-names.ts'
import { kbApiManifest } from '../../src/kb/apis.ts'
import { validateName } from '../../src/factory-core.ts'

describe('KB_COMMAND_NAMES', () => {
  it('maps every slo upstream name to its CLI name', () => {
    assert.deepEqual(KB_COMMAND_NAMES['slo'], {
      'find-slos-op': 'list',
      'create-slo-op': 'create',
      'get-slo-op': 'get',
      'update-slo-op': 'update',
      'delete-slo-op': 'delete',
      'enable-slo-op': 'enable',
      'disable-slo-op': 'disable',
      'reset-slo-op': 'reset',
      'get-definitions-op': 'list-definitions',
      'get-snapshot-op': 'get-snapshot',
      'bulk-snapshot-op': 'bulk-snapshot',
      'bulk-delete-op': 'bulk-delete',
      'bulk-delete-status-op': 'bulk-delete-status',
      'delete-rollup-data-op': 'delete-rollup-data',
      'delete-slo-instances-op': 'delete-instances',
    })
  })

  it('has entries for every key in the current Kibana manifest', () => {
    const missing: string[] = []
    for (const [namespace, entries] of Object.entries(KB_COMMAND_NAMES)) {
      for (const upstreamName of Object.keys(entries)) {
        if (!kbApiManifest.some(m => m.namespace === namespace && m.name === upstreamName)) {
          missing.push(`${namespace} ${upstreamName}`)
        }
      }
    }
    assert.deepEqual(missing, [])
  })

  it('uses a valid command name for every resolved name', () => {
    for (const m of kbApiManifest) {
      const name = resolveKbCommandName(m.namespace ?? '', m.name)
      assert.doesNotThrow(() => validateName(name, 'command'), `${m.namespace} ${name}`)
    }
  })

  it('has no duplicate CLI names within a namespace', () => {
    const seen = new Map<string, Set<string>>()
    const duplicates: string[] = []
    for (const m of kbApiManifest) {
      const namespace = m.namespace ?? ''
      let names = seen.get(namespace)
      if (names == null) {
        names = new Set()
        seen.set(namespace, names)
      }
      const name = resolveKbCommandName(namespace, m.name)
      if (names.has(name)) duplicates.push(`${namespace} ${name}`)
      names.add(name)
    }
    assert.deepEqual(duplicates, [])
  })
})

describe('resolveKbCommandName', () => {
  it('returns the upstream name for an unmapped command', () => {
    assert.equal(resolveKbCommandName('spaces', 'get-spaces-space'), 'get-spaces-space')
  })

  it('returns the CLI name for a mapped command', () => {
    assert.equal(resolveKbCommandName('slo', 'find-slos-op'), 'list')
  })

  it('ignores prototype keys', () => {
    for (const key of ['constructor', '__proto__', 'toString']) {
      assert.equal(resolveKbCommandName(key, 'find-slos-op'), 'find-slos-op')
      assert.equal(resolveKbCommandName('slo', key), key)
    }
  })
})
