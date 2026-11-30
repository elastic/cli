/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { KB_COMMAND_NAMING, resolveKbCommandNaming, matchesKbCommandToken } from '../../src/kb/aliases.ts'
import { kbApiManifest } from '../../src/kb/apis.ts'
import { validateName } from '../../src/factory-core.ts'

describe('KB_COMMAND_NAMING', () => {
  it('maps every slo upstream name to its canonical name and legacy alias', () => {
    assert.deepEqual(KB_COMMAND_NAMING['slo'], {
      'find-slos-op': { name: 'list', aliases: ['find-slos-op'] },
      'create-slo-op': { name: 'create', aliases: ['create-slo-op'] },
      'get-slo-op': { name: 'get', aliases: ['get-slo-op'] },
      'update-slo-op': { name: 'update', aliases: ['update-slo-op'] },
      'delete-slo-op': { name: 'delete', aliases: ['delete-slo-op'] },
      'enable-slo-op': { name: 'enable', aliases: ['enable-slo-op'] },
      'disable-slo-op': { name: 'disable', aliases: ['disable-slo-op'] },
      'reset-slo-op': { name: 'reset', aliases: ['reset-slo-op'] },
      'get-definitions-op': { name: 'list-definitions', aliases: ['get-definitions-op'] },
      'get-snapshot-op': { name: 'get-snapshot', aliases: ['get-snapshot-op'] },
      'bulk-snapshot-op': { name: 'bulk-snapshot', aliases: ['bulk-snapshot-op'] },
      'bulk-delete-op': { name: 'bulk-delete', aliases: ['bulk-delete-op'] },
      'bulk-delete-status-op': { name: 'bulk-delete-status', aliases: ['bulk-delete-status-op'] },
      'delete-rollup-data-op': { name: 'delete-rollup-data', aliases: ['delete-rollup-data-op'] },
      'delete-slo-instances-op': { name: 'delete-instances', aliases: ['delete-slo-instances-op'] },
    })
  })

  it('has entries for every key in the current Kibana manifest', () => {
    const missing: string[] = []
    for (const [namespace, entries] of Object.entries(KB_COMMAND_NAMING)) {
      for (const upstreamName of Object.keys(entries)) {
        if (!kbApiManifest.some(m => m.namespace === namespace && m.name === upstreamName)) {
          missing.push(`${namespace} ${upstreamName}`)
        }
      }
    }
    assert.deepEqual(missing, [])
  })

  it('keeps every renamed upstream name as an alias', () => {
    const dropped: string[] = []
    for (const [namespace, entries] of Object.entries(KB_COMMAND_NAMING)) {
      for (const [upstreamName, naming] of Object.entries(entries)) {
        if (naming.name !== upstreamName && !(naming.aliases ?? []).includes(upstreamName)) {
          dropped.push(`${namespace} ${upstreamName}`)
        }
      }
    }
    assert.deepEqual(dropped, [])
  })

  it('uses valid command names for every resolved name and alias', () => {
    for (const m of kbApiManifest) {
      const { name, aliases } = resolveKbCommandNaming(m.namespace ?? '', m.name)
      for (const n of [name, ...aliases]) assert.doesNotThrow(() => validateName(n, 'command'), `${m.namespace} ${n}`)
    }
  })

  it('has no duplicate names or aliases within a namespace', () => {
    const seen = new Map<string, Set<string>>()
    const duplicates: string[] = []
    for (const m of kbApiManifest) {
      const namespace = m.namespace ?? ''
      let names = seen.get(namespace)
      if (names == null) {
        names = new Set()
        seen.set(namespace, names)
      }
      const { name, aliases } = resolveKbCommandNaming(namespace, m.name)
      for (const n of [name, ...aliases]) {
        if (names.has(n)) duplicates.push(`${namespace} ${n}`)
        names.add(n)
      }
    }
    assert.deepEqual(duplicates, [])
  })
})

describe('resolveKbCommandNaming', () => {
  it('returns the upstream name with no aliases for an unmapped command', () => {
    assert.deepEqual(resolveKbCommandNaming('spaces', 'get-spaces-space'), { name: 'get-spaces-space', aliases: [] })
  })

  it('returns the canonical name and aliases for a mapped command', () => {
    assert.deepEqual(resolveKbCommandNaming('slo', 'find-slos-op'), { name: 'list', aliases: ['find-slos-op'] })
  })

  it('ignores prototype keys', () => {
    for (const key of ['constructor', '__proto__', 'toString']) {
      assert.deepEqual(resolveKbCommandNaming(key, 'find-slos-op'), { name: 'find-slos-op', aliases: [] })
      assert.deepEqual(resolveKbCommandNaming('slo', key), { name: key, aliases: [] })
    }
  })
})

describe('matchesKbCommandToken', () => {
  it('matches the canonical name and the legacy alias', () => {
    assert.equal(matchesKbCommandToken('slo', 'find-slos-op', 'list'), true)
    assert.equal(matchesKbCommandToken('slo', 'find-slos-op', 'find-slos-op'), true)
  })

  it('does not match an unrelated token', () => {
    assert.equal(matchesKbCommandToken('slo', 'find-slos-op', 'find'), false)
  })

  it('matches the upstream name of an unmapped command', () => {
    assert.equal(matchesKbCommandToken('spaces', 'get-spaces-space', 'get-spaces-space'), true)
  })

  it('never matches through prototype keys', () => {
    for (const key of ['constructor', '__proto__', 'toString']) {
      assert.equal(matchesKbCommandToken(key, 'find-slos-op', 'list'), false)
      assert.equal(matchesKbCommandToken('slo', key, 'list'), false)
      assert.equal(matchesKbCommandToken('slo', 'find-slos-op', key), false)
    }
  })
})
