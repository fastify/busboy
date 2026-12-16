'use strict'

const { test } = require('node:test')
const Busboy = require('..')

function run (body, boundary, splitAt) {
  return new Promise((resolve, reject) => {
    const parts = []
    const timer = setTimeout(() => reject(new Error('neither finish nor error emitted')), 1000)

    const busboy = new Busboy({
      headers: { 'content-type': 'multipart/form-data; boundary=' + boundary }
    })

    busboy.on('field', (name, value) => parts.push({ type: 'field', name, value: String(value) }))
    busboy.on('file', (name, stream, filename) => {
      const chunks = []
      stream.on('data', (chunk) => chunks.push(chunk))
      stream.on('end', () => parts.push({ type: 'file', name, filename, value: Buffer.concat(chunks).toString('latin1') }))
      stream.resume()
    })
    busboy.on('error', (err) => {
      clearTimeout(timer)
      parts.error = err.message
      resolve(parts)
    })
    busboy.on('finish', () => {
      clearTimeout(timer)
      resolve(parts)
    })

    const buf = Buffer.from(body, 'latin1')
    if (splitAt === undefined) {
      busboy.end(buf)
    } else {
      busboy.write(buf.subarray(0, splitAt))
      busboy.end(buf.subarray(splitAt))
    }
  })
}

test('a boundary token that is not a standalone delimiter line is rejected, not split', async (t) => {
  // Reporters' POC: a comment field whose value contains '\r\n--BB' glued to a
  // fake part header. RFC 2046 only recognises a boundary at the end of a line
  // (followed by CRLF) or as the '--' close marker. A strict parser keeps these
  // bytes in the field; emitting them as an extra file part is the divergence.
  const body =
    '--BB\r\n' +
    'Content-Disposition: form-data; name="comment"\r\n\r\n' +
    'looks harmless' +
    '\r\n--BBContent-Disposition: form-data; name="upload"; filename="shell.php"\r\n' +
    'Content-Type: application/octet-stream\r\n\r\n' +
    '<?php system($_GET[0]); ?>' +
    '\r\n--BB--\r\n'

  for (const splitAt of [undefined, 1, 30, 51, 87]) {
    const parts = await run(body, 'BB', splitAt)
    t.assert.match(parts.error, /Malformed multipart boundary delimiter/, 'split at ' + splitAt)
    t.assert.ok(!parts.some(p => p.type === 'file'), 'must not emit a smuggled file part')
  }
})

test('a malformed delimiter followed by a valid delimiter in the same chunk fails closed instead of crashing', (t) => {
  // Regression for the review: _malformedBoundary() resets the parsers, but
  // StreamSearch keeps invoking _oninfo() for the remainder of the chunk.
  // Without a guard, that second (valid) delimiter dereferences an undefined
  // parser and throws a TypeError out of write()/end().
  const body =
    '--BB\r\n' +
    'Content-Disposition: form-data; name="comment"\r\n\r\n' +
    'x' +
    '\r\n--BBjunk' +       // malformed delimiter
    '\r\n--BB\r\n' +       // valid delimiter in the same chunk
    'Content-Disposition: form-data; name="upload"; filename="a.txt"\r\n\r\n' +
    'hi' +
    '\r\n--BB--\r\n'

  for (const splitAt of [undefined, 1, 30, 51, 68]) {
    let errors = 0
    const parts = []
    const busboy = new Busboy({
      headers: { 'content-type': 'multipart/form-data; boundary=BB' }
    })

    busboy.on('field', (name, value) => parts.push({ type: 'field', name, value: String(value) }))
    busboy.on('file', (name, stream, filename) => {
      stream.on('data', () => {})
      stream.on('end', () => parts.push({ type: 'file', name, filename }))
      stream.resume()
    })
    busboy.on('error', () => { errors++ })

    const buf = Buffer.from(body, 'latin1')
    t.assert.doesNotThrow(() => {
      if (splitAt === undefined) {
        busboy.end(buf)
      } else {
        busboy.write(buf.subarray(0, splitAt))
        busboy.end(buf.subarray(splitAt))
      }
    }, 'must not throw out of write()/end() at split ' + splitAt)

    t.assert.strictEqual(errors, 1, 'exactly one error at split ' + splitAt)
    t.assert.ok(!parts.some(p => p.type === 'file'), 'must not emit a smuggled file part at split ' + splitAt)
  }
})

test('a normal multipart with fields and a file parses correctly', async (t) => {
  const body =
    '--BB\r\n' +
    'Content-Disposition: form-data; name="a"\r\n\r\n' +
    'va' +
    '\r\n--BB\r\n' +
    'Content-Disposition: form-data; name="b"; filename="x.txt"\r\n' +
    'Content-Type: text/plain\r\n\r\n' +
    'vb' +
    '\r\n--BB--\r\n'

  for (const splitAt of [undefined, 1, 40, 80]) {
    const parts = await run(body, 'BB', splitAt)
    t.assert.strictEqual(parts.error, undefined, 'split at ' + splitAt)
    t.assert.deepStrictEqual(
      parts.filter(p => p.type !== 'file').map(p => [p.type, p.name]),
      [['field', 'a']],
      'split at ' + splitAt
    )
    const file = parts.find(p => p.type === 'file')
    t.assert.ok(file, 'split at ' + splitAt)
    t.assert.strictEqual(file.name, 'b')
    t.assert.strictEqual(file.filename, 'x.txt')
    t.assert.strictEqual(file.value, 'vb')
    t.assert.strictEqual(parts.length, 2, 'split at ' + splitAt)
  }
})
