/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { renderText, renderTable, renderTsv, formatHandlerError, formatTextResponse } from '../src/output.ts'
import { colorsEnabled } from '../src/lib/colors.ts'

describe('formatTextResponse', () => {
  it('prints nothing for an empty CAT body', () => {
    assert.equal(formatTextResponse({}), '')
    assert.equal(formatTextResponse([]), '')
    assert.equal(formatTextResponse(''), '')
    assert.equal(formatTextResponse(null), '')
    assert.equal(formatTextResponse(undefined), '')
  })

  it('does not stringify objects to [object Object]', () => {
    assert.equal(formatTextResponse({ health: 'green' }).includes('[object Object]'), false)
    assert.equal(formatTextResponse({ health: 'green' }), '')
  })

  it('prints CAT text and adds a trailing newline when missing', () => {
    assert.equal(formatTextResponse('green open my-index\n'), 'green open my-index\n')
    assert.equal(formatTextResponse('green open my-index'), 'green open my-index\n')
  })

  it('does not treat adversarial strings as objects', () => {
    assert.equal(formatTextResponse('../'), '../\n')
    assert.equal(formatTextResponse('?#'), '?#\n')
    assert.equal(formatTextResponse('[object Object]'), '[object Object]\n')
  })
})

describe('renderTable', () => {
  it('returns empty string for an empty array', () => {
    assert.equal(renderTable([]), '')
  })

  it('renders a single row with a header and separator', () => {
    // cli-table3 layout: top border / header / separator / data / bottom border = 5 lines
    const out = renderTable([{ name: 'foo', count: 3 }])
    const lines = out.trimEnd().split('\n')
    assert.equal(lines.length, 5)
    assert.match(lines[1]!, /name/)
    assert.match(lines[1]!, /count/)
    assert.match(lines[3]!, /foo/)
    assert.match(lines[3]!, /3/)
  })

  it('renders multiple rows', () => {
    // cli-table3 layout: top / header / sep / row / sep / row / bottom = 7 lines
    const out = renderTable([
      { name: 'foo', count: 3 },
      { name: 'bar', count: 12 },
    ])
    const lines = out.trimEnd().split('\n')
    assert.equal(lines.length, 7)
    assert.match(lines[3]!, /foo/)
    assert.match(lines[5]!, /bar/)
  })

  it('includes all values in the output', () => {
    const out = renderTable([
      { name: 'short', count: 1 },
      { name: 'a-much-longer-name', count: 999 },
    ])
    assert.match(out, /short/)
    assert.match(out, /a-much-longer-name/)
    assert.match(out, /999/)
  })

  it('uses the first row keys as column headers', () => {
    const out = renderTable([{ alpha: 'x', beta: 'y' }])
    assert.match(out, /alpha/)
    assert.match(out, /beta/)
  })

  it('treats null values as empty strings', () => {
    const out = renderTable([{ name: 'foo', value: null }])
    const lines = out.trimEnd().split('\n')
    assert.match(lines[3]!, /foo/)
  })

  it('separator line uses box-drawing characters', () => {
    const out = renderTable([{ id: 'abc' }])
    const lines = out.trimEnd().split('\n')
    // line 2 is the separator between header and data
    assert.match(lines[2]!, /[─├┤┼]/)
  })

  it('does not have trailing spaces on each line', () => {
    const out = renderTable([{ a: 'x', bb: 'y', ccc: 'z' }])
    for (const line of out.split('\n').filter((l) => l.length > 0)) {
      assert.doesNotMatch(line, / $/, `line has trailing space: ${JSON.stringify(line)}`)
    }
  })

  it('includes keys that first appear in a later row', () => {
    const out = renderTable([{ a: 1 }, { a: 2, b: 3 }])
    assert.match(out, /a/)
    assert.match(out, /b/)
    assert.match(out, /3/)
  })

  it('renders a missing key as empty instead of an inherited prototype member', () => {
    const out = renderTable([{ a: 1 }, { constructor: 'v' }])
    assert.doesNotMatch(out, /native code/)
    assert.match(out, /v/)
  })
})

describe('renderText', () => {
  describe('primitives', () => {
    it('renders a string as itself with a newline', () => {
      assert.equal(renderText('hello'), 'hello\n')
    })

    it('renders a number as its string form with a newline', () => {
      assert.equal(renderText(42), '42\n')
    })

    it('renders a boolean as its string form with a newline', () => {
      assert.equal(renderText(true), 'true\n')
      assert.equal(renderText(false), 'false\n')
    })

    it('renders null as "null" with a newline', () => {
      assert.equal(renderText(null), 'null\n')
    })
  })

  describe('arrays of primitives', () => {
    it('renders each primitive on its own line', () => {
      assert.equal(renderText(['alpha', 'beta', 'gamma']), 'alpha\nbeta\ngamma\n')
    })

    it('renders an array of numbers one per line', () => {
      assert.equal(renderText([1, 2, 3]), '1\n2\n3\n')
    })

    it('renders an empty array as a single newline', () => {
      assert.equal(renderText([]), '\n')
    })
  })

  describe('arrays of flat objects', () => {
    it('renders an array of flat objects as a table', () => {
      const out = renderText([
        { name: 'foo', status: 'ok' },
        { name: 'bar', status: 'error' },
      ])
      assert.match(out, /name/)
      assert.match(out, /status/)
      assert.match(out, /foo/)
      assert.match(out, /bar/)
    })

    it('table output has a separator line with box-drawing characters', () => {
      const out = renderText([{ name: 'foo' }])
      const lines = out.trimEnd().split('\n')
      assert.match(lines[2]!, /[─├┤┼]/)
    })

    it('renders TSV without borders when plain is set', () => {
      const out = renderText(
        [
          { name: 'foo', count: 3 },
          { name: 'bar', count: 12 },
        ],
        { plain: true },
      )
      assert.equal(out, 'name\tcount\nfoo\t3\nbar\t12\n')
    })
  })

  describe('renderTsv', () => {
    it('renders an empty array as an empty string', () => {
      assert.equal(renderTsv([]), '')
    })

    it('renders a header line plus one line per row', () => {
      assert.equal(renderTsv([{ a: 'x', bb: 'y' }]), 'a\tbb\nx\ty\n')
    })

    it('replaces tabs and newlines inside cells with spaces', () => {
      assert.equal(renderTsv([{ a: 'x\ty\nz' }]), 'a\nx y z\n')
    })

    it('renders null cells as empty strings', () => {
      assert.equal(renderTsv([{ a: null }]), 'a\n\n')
    })

    it('includes keys that first appear in a later row', () => {
      assert.equal(renderTsv([{ a: 1 }, { a: 2, b: 3 }]), 'a\tb\n1\t\n2\t3\n')
    })

    it('renders a missing key as empty instead of an inherited prototype member', () => {
      assert.equal(renderTsv([{ a: 1 }, { constructor: 'v' }]), 'a\tconstructor\n1\t\n\tv\n')
      assert.equal(renderTsv([{ a: 1 }, { toString: 'v' }]), 'a\ttoString\n1\t\n\tv\n')
    })
  })

  describe('colorsEnabled', () => {
    it('is disabled when NO_COLOR is set, even on a TTY', () => {
      const prev = process.env.NO_COLOR
      const prevForce = process.env.FORCE_COLOR
      process.env.NO_COLOR = '1'
      delete process.env.FORCE_COLOR
      try {
        assert.equal(colorsEnabled(true), false)
        assert.equal(colorsEnabled(false), false)
      } finally {
        if (prev === undefined) delete process.env.NO_COLOR
        else process.env.NO_COLOR = prev
        if (prevForce === undefined) delete process.env.FORCE_COLOR
        else process.env.FORCE_COLOR = prevForce
      }
    })

    it('is forced on by FORCE_COLOR unless it is 0', () => {
      const prev = process.env.NO_COLOR
      const prevForce = process.env.FORCE_COLOR
      delete process.env.NO_COLOR
      try {
        process.env.FORCE_COLOR = '1'
        assert.equal(colorsEnabled(false), true)
        process.env.FORCE_COLOR = '0'
        assert.equal(colorsEnabled(false), false)
      } finally {
        if (prev === undefined) delete process.env.NO_COLOR
        else process.env.NO_COLOR = prev
        if (prevForce === undefined) delete process.env.FORCE_COLOR
        else process.env.FORCE_COLOR = prevForce
      }
    })

    it('follows the TTY state otherwise', () => {
      const prev = process.env.NO_COLOR
      const prevForce = process.env.FORCE_COLOR
      delete process.env.NO_COLOR
      delete process.env.FORCE_COLOR
      try {
        assert.equal(colorsEnabled(true), true)
        assert.equal(colorsEnabled(false), false)
      } finally {
        if (prev === undefined) delete process.env.NO_COLOR
        else process.env.NO_COLOR = prev
        if (prevForce === undefined) delete process.env.FORCE_COLOR
        else process.env.FORCE_COLOR = prevForce
      }
    })
  })

  describe('flat objects — key: value pairs', () => {
    it('renders a flat object as key: value lines', () => {
      assert.equal(renderText({ status: 'ok', count: 3 }), 'status: ok\ncount: 3\n')
    })

    it('renders null values as empty string', () => {
      assert.equal(renderText({ name: 'foo', value: null }), 'name: foo\nvalue: \n')
    })

    it('renders a single-key flat object', () => {
      assert.equal(renderText({ version: '1.2.3' }), 'version: 1.2.3\n')
    })
  })

  describe('complex types — fall back to pretty JSON', () => {
    it('renders a nested object as pretty-printed JSON', () => {
      const val = { key: 'value', nested: { x: 1 } }
      assert.equal(renderText(val), JSON.stringify(val, null, 2) + '\n')
    })

    it('renders an array of nested objects as pretty-printed JSON', () => {
      const val = [{ name: 'foo', tags: ['a', 'b'] }]
      assert.equal(renderText(val), JSON.stringify(val, null, 2) + '\n')
    })

    it('renders a mixed array (primitives and objects) as pretty-printed JSON', () => {
      const val = ['hello', { key: 1 }]
      assert.equal(renderText(val as never), JSON.stringify(val, null, 2) + '\n')
    })
  })

  describe('no-ANSI contract', () => {
    // eslint-disable-next-line no-control-regex
    const ansi = /\u001B\[[\d;]*m/
    let prevNoColor: string | undefined
    let prevForceColor: string | undefined
    beforeEach(() => {
      prevNoColor = process.env.NO_COLOR
      prevForceColor = process.env.FORCE_COLOR
      process.env.NO_COLOR = '1'
      delete process.env.FORCE_COLOR
    })
    afterEach(() => {
      if (prevNoColor === undefined) delete process.env.NO_COLOR
      else process.env.NO_COLOR = prevNoColor
      if (prevForceColor === undefined) delete process.env.FORCE_COLOR
      else process.env.FORCE_COLOR = prevForceColor
    })
    it('renderTable emits no ANSI sequences', () => {
      assert.doesNotMatch(renderTable([{ name: 'foo', count: 3 }]), ansi)
    })

    it('renderText emits no ANSI sequences', () => {
      assert.doesNotMatch(renderText('hello'), ansi)
      assert.doesNotMatch(renderText([{ name: 'foo' }]), ansi)
      assert.doesNotMatch(renderText([{ name: 'foo' }], { plain: true }), ansi)
      assert.doesNotMatch(renderText({ key: { nested: 1 } }), ansi)
    })

    it('formatTextResponse emits no ANSI sequences', () => {
      assert.doesNotMatch(formatTextResponse('line one\nline two\n'), ansi)
    })

    it('formatHandlerError emits no ANSI sequences', () => {
      assert.doesNotMatch(formatHandlerError({ error: { code: 'missing_config', message: 'nope' } }), ansi)
      assert.doesNotMatch(
        formatHandlerError({ error: { code: 'transport_error', status_code: 500, body: {} } }),
        ansi,
      )
    })
  })
})

describe('formatHandlerError', () => {
  it('extracts type and reason from not_found with ES body', () => {
    const val = {
      error: {
        code: 'not_found',
        status_code: 404,
        body: { error: { type: 'index_not_found_exception', reason: 'no such index [foo]', root_cause: [] } }
      }
    }
    assert.equal(formatHandlerError(val), 'index_not_found_exception: no such index [foo]')
  })

  it('extracts type and reason from transport_error with ES body', () => {
    const val = {
      error: {
        code: 'transport_error',
        status_code: 404,
        body: { error: { type: 'index_not_found_exception', reason: 'no such index [foo]', root_cause: [] } }
      }
    }
    assert.equal(formatHandlerError(val), 'index_not_found_exception: no such index [foo]')
  })

  it('returns string body.error when body.error is a string', () => {
    const val = { error: { code: 'transport_error', status_code: 500, body: { error: 'internal failure' } } }
    assert.equal(formatHandlerError(val), 'internal failure')
  })

  it('falls back to status_code when body has no parseable error', () => {
    const val = { error: { code: 'transport_error', status_code: 503, body: { ok: false } } }
    assert.equal(formatHandlerError(val), 'request failed with status 503')
  })

  it('does not invent an auth hint when error.hint is absent', () => {
    const val = { error: { code: 'transport_error', status_code: 401, body: { ok: false } } }
    assert.equal(formatHandlerError(val), 'request failed with status 401')
  })

  it('returns message for missing_config', () => {
    const val = { error: { code: 'missing_config', message: 'No Elasticsearch connection configured' } }
    assert.equal(formatHandlerError(val), 'No Elasticsearch connection configured')
  })

  it('returns message for cloud_api_error', () => {
    const val = { error: { code: 'cloud_api_error', message: 'Cloud API error 404: not found' } }
    assert.equal(formatHandlerError(val), 'Cloud API error 404: not found')
  })

  it('returns message for transport_error without body', () => {
    const val = { error: { code: 'transport_error', message: 'Connection refused' } }
    assert.equal(formatHandlerError(val), 'Connection refused')
  })

  it('returns fallback for unknown code without message', () => {
    const val = { error: { code: 'weird_error' } }
    assert.equal(formatHandlerError(val), 'unknown error (code: weird_error)')
  })

  it('appends error.hint after the original message', () => {
    const val = {
      error: {
        code: 'transport_error',
        status_code: 401,
        body: { error: 'unauthorized' },
        hint: 'Run `elastic status --json` then `elastic config context edit`.',
      },
    }
    assert.equal(
      formatHandlerError(val),
      'unauthorized\nRun `elastic status --json` then `elastic config context edit`.',
    )
  })
})
