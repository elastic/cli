/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { kbNamespaceFile } from './kb-manifest.ts'

describe('kbNamespaceFile', () => {
  it('returns the namespace file of a manifest entry', () => {
    assert.match(kbNamespaceFile('alerting', 'post-alerting-rule-id'), /post_alerting_rule_id$/)
  })

  it('throws for an operation missing from the manifest', () => {
    assert.throws(() => kbNamespaceFile('alerting', 'no-such-api'), /no Kibana manifest entry for "alerting no-such-api"/)
  })
})
