/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { Command } from 'commander'
import { buildStubLeaf } from '../../src/lib/lazy-leaf.ts'
import { defineCommand } from '../../src/factory.ts'
import type { ParsedResult } from '../../src/factory-core.ts'
import { capture } from '../helpers/capture.ts'

describe('buildStubLeaf', () => {
  it('registers aliases on the stub', () => {
    const stub = buildStubLeaf(
      { name: 'get', description: 'd', aliases: ['get-slo-op'] },
      async () => new Command('get'),
    )
    assert.deepEqual(stub.aliases(), ['get-slo-op'])
  })

  it('has no aliases when none are given', () => {
    const stub = buildStubLeaf({ name: 'get', description: 'd' }, async () => new Command('get'))
    assert.deepEqual(stub.aliases(), [])
  })

  it('swaps itself for the real leaf when invoked through an alias', async (t) => {
    const received: ParsedResult[] = []
    const real = defineCommand({
      name: 'get',
      aliases: ['get-slo-op'],
      description: 'd',
      options: [{ long: 'id', type: 'string', description: 'id' }],
      handler: (p) => { received.push(p); return {} },
    })
    let loads = 0
    const stub = buildStubLeaf(
      { name: 'get', description: 'd', aliases: ['get-slo-op'] },
      async () => { loads++; return real },
    )
    const parent = new Command('slo')
    parent.exitOverride()
    parent.addCommand(stub)
    capture(t)

    await parent.parseAsync(['get-slo-op', '--id', 'x'], { from: 'user' })

    assert.equal(loads, 1)
    assert.deepEqual(parent.commands, [real])
    assert.equal(received.length, 1)
    assert.equal(received[0]?.options['id'], 'x')
  })
})
