'use strict'

const { inspect } = require('node:util')
const Busboy = require('..')
const { test } = require('node:test')

const EMPTY_FN = function () {
}

const tests = [
  {
    source: ['foo'],
    expected: [['foo', '', false, false]],
    what: 'Unassigned value',
    plan: 4
  },
  {
    source: ['foo=bar'],
    expected: [['foo', 'bar', false, false]],
    what: 'Assigned value',
    plan: 4
  },
  {
    source: ['foo&bar=baz'],
    expected: [['foo', '', false, false],
      ['bar', 'baz', false, false]],
    what: 'Unassigned and assigned value',
    plan: 5
  },
  {
    source: ['foo&baz=bla'],
    expected: [['foo', '', false, false]],
    what: 'Unassigned and assigned value with limit',
    limits: { fields: 1 },
    fieldsLimit: 1,
    plan: 5
  },
  {
    source: ['foo=bar&baz'],
    expected: [['foo', 'bar', false, false],
      ['baz', '', false, false]],
    what: 'Assigned and unassigned value',
    plan: 5
  },
  {
    source: ['foo=bar&baz=bla'],
    expected: [['foo', 'bar', false, false],
      ['baz', 'bla', false, false]],
    what: 'Two assigned values',
    plan: 5
  },
  {
    source: ['foo&bar'],
    expected: [['foo', '', false, false],
      ['bar', '', false, false]],
    what: 'Two unassigned values',
    plan: 5
  },
  {
    source: ['foo&bar&'],
    expected: [['foo', '', false, false],
      ['bar', '', false, false]],
    what: 'Two unassigned values and ampersand',
    plan: 5
  },
  {
    source: ['foo=bar+baz%2Bquux'],
    expected: [['foo', 'bar baz+quux', false, false]],
    what: 'Assigned value with (plus) space',
    plan: 4
  },
  {
    source: ['foo=bar%20baz%21'],
    expected: [['foo', 'bar baz!', false, false]],
    what: 'Assigned value with encoded bytes',
    plan: 4
  },
  {
    source: ['foo%20bar=baz%20bla%21'],
    expected: [['foo bar', 'baz bla!', false, false]],
    what: 'Assigned value with encoded bytes #2',
    plan: 4
  },
  {
    source: ['foo=bar%20baz%21&num=1000'],
    expected: [['foo', 'bar baz!', false, false],
      ['num', '1000', false, false]],
    what: 'Two assigned values, one with encoded bytes',
    plan: 5
  },
  {
    source: ['foo=100%&bar=5%2&baz%=bla'],
    expected: [['foo', '100%', false, false],
      ['bar', '5%2', false, false],
      ['baz%', 'bla', false, false]],
    what: 'Incomplete encoded bytes before separators',
    plan: 6
  },
  {
    source: ['foo=bar%2'],
    expected: [['foo', 'bar%2', false, false]],
    what: 'Assigned value with incomplete encoded byte at end',
    plan: 4
  },
  {
    source: ['foo%'],
    expected: [['foo%', '', false, false]],
    what: 'Unassigned value with incomplete encoded byte at end',
    plan: 4
  },
  {
    source: ['foo=bar%', '2'],
    expected: [['foo', 'bar%2', false, false]],
    what: 'Incomplete encoded byte split across writes',
    plan: 4
  },
  {
    source: ['foo=bar&baz=bla', 'foo=bar'],
    expected: [],
    what: 'Exceeded limits',
    limits: { fields: 0 },
    plan: 3
  },
  {
    source: ['foo=bar&baz=bla'],
    expected: [],
    what: 'Limits: zero fields',
    limits: { fields: 0 },
    plan: 3
  },
  {
    source: ['foo=bar&baz=bla'],
    expected: [['foo', 'bar', false, false]],
    what: 'Limits: one field',
    limits: { fields: 1 },
    fieldsLimit: 1,
    plan: 5
  },
  {
    source: ['foo=bar&', 'baz=bla'],
    expected: [['foo', 'bar', false, false]],
    what: 'Limits: one field, split after the limit',
    limits: { fields: 1 },
    fieldsLimit: 1,
    plan: 5
  },
  {
    source: ['foo=bar&baz', '=bla'],
    expected: [['foo', 'bar', false, false]],
    what: 'Limits: one field, no second event on a later write',
    limits: { fields: 1 },
    fieldsLimit: 1,
    plan: 5
  },
  {
    source: ['foo=bar&'],
    expected: [['foo', 'bar', false, false]],
    what: 'Limits: one field, nothing after the limit',
    limits: { fields: 1 },
    fieldsLimit: 0,
    plan: 5
  },
  {
    source: ['foo&'],
    expected: [['foo', '', false, false]],
    what: 'Limits: one unassigned field, nothing after the limit',
    limits: { fields: 1 },
    fieldsLimit: 0,
    plan: 5
  },
  {
    source: ['foo=bar&baz=bla'],
    expected: [['foo', 'bar', false, false],
      ['baz', 'bla', false, false]],
    what: 'Limits: field part lengths match limits',
    limits: { fieldNameSize: 3, fieldSize: 3 },
    plan: 5
  },
  {
    source: ['foo=bar&baz=bla'],
    expected: [['fo', 'bar', true, false],
      ['ba', 'bla', true, false]],
    what: 'Limits: truncated field name',
    limits: { fieldNameSize: 2 },
    plan: 5
  },
  {
    source: ['f%20=bar&baz=bla'],
    expected: [['f ', 'bar', false, false],
      ['ba', 'bla', true, false]],
    what: 'Limits: truncated field name with encoded bytes',
    limits: { fieldNameSize: 2 },
    plan: 5
  },
  {
    source: ['foo=b%20&baz=bla'],
    expected: [['foo', 'b ', false, false],
      ['baz', 'bl', false, true]],
    what: 'Limits: truncated field value with encoded bytes',
    limits: { fieldSize: 2 },
    plan: 5
  },
  {
    source: ['foo=bar&baz=bla'],
    expected: [['foo', 'ba', false, true],
      ['baz', 'bl', false, true]],
    what: 'Limits: truncated field value',
    limits: { fieldSize: 2 },
    plan: 5
  },
  {
    source: ['foo=bar&baz=bla'],
    expected: [['fo', 'ba', true, true],
      ['ba', 'bl', true, true]],
    what: 'Limits: truncated field name and value',
    limits: { fieldNameSize: 2, fieldSize: 2 },
    plan: 5
  },
  {
    source: ['foo=bar&baz=bla'],
    expected: [['fo', '', true, true],
      ['ba', '', true, true]],
    what: 'Limits: truncated field name and zero value limit',
    limits: { fieldNameSize: 2, fieldSize: 0 },
    plan: 5
  },
  {
    source: ['foo=bar&baz=bla'],
    expected: [['', '', true, true],
      ['', '', true, true]],
    what: 'Limits: truncated zero field name and zero value limit',
    limits: { fieldNameSize: 0, fieldSize: 0 },
    plan: 5
  },
  {
    source: ['fo%2=ba%2&x'],
    expected: [['fo%', 'ba%', true, true],
      ['x', '', false, false]],
    what: 'Limits: truncated incomplete encoded bytes',
    limits: { fieldNameSize: 3, fieldSize: 3 },
    plan: 5
  },
  {
    source: ['fo%2'],
    expected: [['fo%', '', true, false]],
    what: 'Limits: truncated incomplete encoded byte at end of name',
    limits: { fieldNameSize: 3 },
    plan: 4
  },
  {
    source: ['foo=ba%2'],
    expected: [['foo', 'ba%', false, true]],
    what: 'Limits: truncated incomplete encoded byte at end of value',
    limits: { fieldSize: 3 },
    plan: 4
  },
  {
    source: ['&'],
    expected: [],
    what: 'Ampersand',
    plan: 3
  },
  {
    source: ['&&&&&'],
    expected: [],
    what: 'Many ampersands',
    plan: 3
  },
  {
    source: ['&b=2'],
    expected: [['b', '2', false, false]],
    what: 'Limits: leading ampersand does not count as a field',
    limits: { fields: 1 },
    fieldsLimit: 0,
    plan: 5
  },
  {
    source: ['a=1&&b=2'],
    expected: [['a', '1', false, false],
      ['b', '2', false, false]],
    what: 'Limits: empty segment between fields does not count',
    limits: { fields: 2 },
    fieldsLimit: 0,
    plan: 6
  },
  {
    source: ['&&', 'b=2'],
    expected: [['b', '2', false, false]],
    what: 'Limits: empty segments in an earlier write do not count',
    limits: { fields: 1 },
    fieldsLimit: 0,
    plan: 5
  },
  {
    source: ['='],
    expected: [['', '', false, false]],
    what: 'Assigned value, empty name and value',
    plan: 4
  },
  {
    source: [''],
    expected: [],
    what: 'Nothing',
    plan: 3
  }
]

test('types-urlencoded', async t => {
  for (const v of tests) {
    await t.test(v.what, async t => {
      t.plan(v.plan || 20)
      const busboy = new Busboy({
        limits: v.limits,
        headers: {
          'content-type': 'application/x-www-form-urlencoded; charset=utf-8'
        }
      })
      await new Promise((resolve) => {
        let finishes = 0
        let fieldsLimitEvents = 0
        const results = []

        busboy.on('field', function (key, val, keyTrunc, valTrunc) {
          results.push([key, val, keyTrunc, valTrunc])
        })
        busboy.on('fieldsLimit', function () {
          ++fieldsLimitEvents
        })
        busboy.on('file', function () {
          throw new Error('Unexpected file')
        })
        busboy.on('finish', function () {
          t.assert.ok(finishes++ === 0, 'finish emitted multiple times')
          t.assert.strictEqual(results.length, v.expected.length)

          let i = 0
          results.forEach(function (result) {
            t.assert.deepStrictEqual(result,
              v.expected[i],
              'Result mismatch:\nParsed: ' + inspect(result) +
                        '\nExpected: ' + inspect(v.expected[i])
            )
            ++i
          })
          if (v.fieldsLimit !== undefined) {
            t.assert.strictEqual(fieldsLimitEvents, v.fieldsLimit, 'fieldsLimit events')
          }
          t.assert.ok('pass')
          resolve()
        })

        v.source.forEach(function (s) {
          busboy.write(Buffer.from(s, 'utf8'), EMPTY_FN)
        })
        busboy.end()
      })
    })
  }

  await t.test('Call parser end twice', t => {
    t.plan(1)

    let finishes = 0
    const busboy = new Busboy({
      headers: {
        'content-type': 'application/x-www-form-urlencoded; charset=utf-8'
      }
    })

    busboy.on('finish', function () {
      t.assert.ok(++finishes === 1, 'finish emitted')
    })

    busboy.write(Buffer.from('Hello world', 'utf8'), EMPTY_FN)

    busboy._parser.end()
    busboy._parser.end()
  })

  await t.test('Call emit finish twice', t => {
    t.plan(2)

    let fields = 0
    let finishes = 0

    const busboy = new Busboy({
      headers: {
        'content-type': 'application/x-www-form-urlencoded; charset=utf-8'
      }
    })
    busboy.on('field', function () {
      t.assert.ok(++fields === 1, 'field emitted')
    })

    busboy.on('finish', function () {
      t.assert.ok(++finishes === 1, 'finish emitted')
    })

    busboy.write(Buffer.from('Hello world', 'utf8'), EMPTY_FN)

    busboy.emit('finish')
    busboy.emit('finish')
  })
})
