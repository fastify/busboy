'use strict'

const { test } = require('node:test')
const Decoder = require('../lib/utils/Decoder')

test('Decoder', async t => {
  const tests =
  [
    {
      source: ['value%2', 'B+next', '+field%21'],
      expected: 'value+ next field!',
      what: 'Complete an encoded plus before skipping plain text'
    },
    {
      source: ['Hello world'],
      expected: 'Hello world',
      what: 'No encoded bytes'
    },
    {
      source: ['Hello%20world'],
      expected: 'Hello world',
      what: 'One full encoded byte'
    },
    {
      source: ['%20Hello World'],
      expected: ' Hello World',
      what: 'Start with full encoded byte'
    },
    {
      source: ['Hello%20world%21'],
      expected: 'Hello world!',
      what: 'Two full encoded bytes'
    },
    {
      source: ['Hello%', '20world'],
      expected: 'Hello world',
      what: 'One full encoded byte split #1'
    },
    {
      source: ['Hello%2', '0world'],
      expected: 'Hello world',
      what: 'One full encoded byte split #2'
    },
    {
      source: ['Hello%20', 'world'],
      expected: 'Hello world',
      what: 'One full encoded byte (concat)'
    },
    {
      source: ['Hello%2Qworld'],
      expected: 'Hello%2Qworld',
      what: 'Malformed encoded byte #1'
    },
    {
      source: ['Hello%world'],
      expected: 'Hello%world',
      what: 'Malformed encoded byte #2'
    },
    {
      source: ['Hello+world'],
      expected: 'Hello world',
      what: 'Plus to space'
    },
    {
      source: ['Hello+world%21'],
      expected: 'Hello world!',
      what: 'Plus and encoded byte'
    },
    {
      source: ['5%2B5%3D10'],
      expected: '5+5=10',
      what: 'Encoded plus'
    },
    {
      source: ['5+%2B+5+%3D+10'],
      expected: '5 + 5 = 10',
      what: 'Spaces and encoded plus'
    }
  ]
  t.plan(tests.length + 2)

  for (const v of tests) {
    await t.test(v.what, async t => {
      t.plan(1)

      const dec = new Decoder()
      let result = ''
      v.source.forEach(function (s) {
        result += dec.write(s)
      })
      const msg = 'Decoded string mismatch.\n' +
                'Saw: ' + result + '\n' +
                'Expected: ' + v.expected
      t.assert.deepStrictEqual(result, v.expected, msg)
    })
  }

  await t.test('end returns an incomplete encoded byte literally', t => {
    t.plan(4)

    const dec = new Decoder()
    t.assert.strictEqual(dec.write('100%'), '100')
    t.assert.strictEqual(dec.end(), '%')
    t.assert.strictEqual(dec.buffer, undefined)
    t.assert.strictEqual(dec.end(), '')
  })

  t.test('reset sets internal buffer to undefined', t => {
    t.plan(2)

    const dec = new Decoder()
    dec.write('Hello+world%2')

    t.assert.notStrictEqual(dec.buffer, undefined)
    dec.reset()
    t.assert.strictEqual(dec.buffer, undefined)
  })
})
