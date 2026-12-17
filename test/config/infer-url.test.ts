/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { inferCounterpartUrl } from '../../src/config/infer-url.ts'

describe('inferCounterpartUrl', () => {
  it('swaps es -> kb on Cloud hosted', () => {
    assert.equal(
      inferCounterpartUrl('https://abc123.es.us-east-1.aws.found.io:9243', 'kibana'),
      'https://abc123.kb.us-east-1.aws.found.io:9243'
    )
  })
  it('swaps es -> kb on Cloud hosted cloud.es.io', () => {
    assert.equal(
      inferCounterpartUrl('https://abc.es.us-central1.gcp.cloud.es.io', 'kibana'),
      'https://abc.kb.us-central1.gcp.cloud.es.io'
    )
  })
  it('swaps es -> kb on serverless', () => {
    assert.equal(
      inferCounterpartUrl('https://my-proj-abc123.es.us-east-1.aws.elastic.cloud', 'kibana'),
      'https://my-proj-abc123.kb.us-east-1.aws.elastic.cloud'
    )
  })
  it('swaps kb -> es', () => {
    assert.equal(
      inferCounterpartUrl('https://my-proj.kb.us-east-1.aws.elastic.cloud', 'elasticsearch'),
      'https://my-proj.es.us-east-1.aws.elastic.cloud'
    )
  })
  it('swaps on elastic-cloud.com and drops the trailing slash', () => {
    assert.equal(
      inferCounterpartUrl('https://my-proj.kb.us-east-1.aws.elastic-cloud.com/', 'elasticsearch'),
      'https://my-proj.es.us-east-1.aws.elastic-cloud.com'
    )
  })
  it('returns undefined for non-cloud, same-service, or invalid URLs', () => {
    assert.equal(inferCounterpartUrl('http://localhost:9200', 'kibana'), undefined)
    assert.equal(inferCounterpartUrl('https://x.es.evil.example.com', 'kibana'), undefined)
    assert.equal(inferCounterpartUrl('https://x.kb.us-east-1.aws.elastic.cloud', 'kibana'), undefined)
    assert.equal(inferCounterpartUrl('not a url', 'kibana'), undefined)
    assert.equal(inferCounterpartUrl('https://abc123.us-west2.gcp.elastic-cloud.com', 'kibana'), undefined)
  })
})
