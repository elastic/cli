/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { warnIfPlaintext } from '../../src/lib/http-core.ts'
import { captureDuring } from '../helpers/capture.ts'

describe('warnIfPlaintext', () => {
  const warns = async (url: string): Promise<boolean> =>
    (await captureDuring(async () => warnIfPlaintext(url))).stderr.join('').includes('plaintext HTTP')

  it('warns for a remote http URL regardless of scheme case', async () => {
    assert.equal(await warns('http://elastic.example.com:9200'), true)
    assert.equal(await warns('HTTP://elastic.example.com:9200'), true)
  })

  it('does not warn for https, loopback, or unparseable URLs', async () => {
    assert.equal(await warns('https://elastic.example.com'), false)
    assert.equal(await warns('HTTP://localhost:9200'), false)
    assert.equal(await warns('not a url'), false)
  })
})
