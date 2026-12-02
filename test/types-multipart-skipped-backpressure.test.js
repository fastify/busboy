'use strict'

const { getDefaultHighWaterMark } = require('node:stream')
const { test } = require('node:test')
const Busboy = require('..')

const hwm = getDefaultHighWaterMark(false)

function body (header, size) {
  return Buffer.concat([
    Buffer.from('--b\r\n' + header + '\r\n\r\n'),
    Buffer.alloc(size, 97),
    Buffer.from('\r\n--b--\r\n')
  ])
}

async function parse (header, size, limits, separateWrite = false) {
  const busboy = new Busboy({
    headers: { 'content-type': 'multipart/form-data; boundary=b' },
    limits
  })
  const events = []
  const finished = new Promise((resolve, reject) => {
    busboy.once('finish', () => {
      events.push('finish')
      resolve()
    })
    busboy.once('error', reject)
  })
  const timeout = setTimeout(() => busboy.destroy(new Error('multipart parser did not finish')), 2000)

  try {
    if (separateWrite) {
      busboy.write(body(header, size), () => events.push('write callback'))
      busboy.end()
    } else {
      busboy.end(body(header, size), () => events.push('end callback'))
    }
    await finished
    // The writable callback and finish may occur in different ticks.
    await new Promise(resolve => setImmediate(resolve))
    return events
  } finally {
    clearTimeout(timeout)
  }
}

test('a skipped last part releases backpressure at the buffer boundary', async (t) => {
  const cases = [
    ['invalid disposition', 'Content-Disposition: attachment'],
    ['missing disposition', 'Content-Type: text/plain'],
    ['files limit', 'Content-Disposition: form-data; name="f"; filename="f.txt"', { files: 0 }],
    ['fields limit', 'Content-Disposition: form-data; name="f"', { fields: 0 }],
    ['parts limit', 'Content-Disposition: form-data; name="f"', { parts: 0 }]
  ]

  for (const [name, header, limits] of cases) {
    await t.test(name, async (t) => {
      t.assert.deepStrictEqual(await parse(header, hwm - 1, limits), ['end callback', 'finish'])
      t.assert.deepStrictEqual(await parse(header, hwm, limits), ['end callback', 'finish'])
      t.assert.deepStrictEqual(await parse(header, hwm + 1, limits), ['end callback', 'finish'])
    })
  }

  await t.test('an explicit write also releases its callback', async (t) => {
    t.assert.deepStrictEqual(
      await parse('Content-Disposition: attachment', hwm, undefined, true),
      ['write callback', 'finish']
    )
  })

  await t.test('a consumed part still finishes', async (t) => {
    t.assert.deepStrictEqual(
      await parse('Content-Disposition: form-data; name="f"', hwm),
      ['end callback', 'finish']
    )
  })
})
