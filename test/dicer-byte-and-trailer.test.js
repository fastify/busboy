'use strict'

const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const Dicer = require('../deps/dicer/lib/Dicer')

const FIXTURES_ROOT = path.join(__dirname, 'fixtures/')

function parseInChunks (opts, buffer, chunkSize, setBoundary) {
  return new Promise((resolve, reject) => {
    const dicer = new Dicer(opts)
    const parts = []
    const trailers = []
    let preamble = null
    let finishes = 0
    let error = null
    let finished = false
    let ended = false

    function maybeResolve () {
      if (!finished || !ended) { return }
      if (error && opts.expectError !== true) {
        reject(error)
        return
      }
      resolve({ parts, preamble, trailers, finishes, error })
    }

    dicer.on('preamble', function (p) {
      const pre = { header: undefined, chunks: [], error: undefined }
      p.on('header', function (h) {
        pre.header = h
        if (setBoundary) { dicer.setBoundary(setBoundary) }
      }).on('data', function (data) {
        pre.chunks.push(Buffer.from(data))
      }).on('error', function (err) {
        pre.error = err
      }).on('end', function () {
        preamble = {
          header: pre.header,
          body: pre.chunks.length ? Buffer.concat(pre.chunks) : undefined,
          error: pre.error
        }
      })
    }).on('part', function (p) {
      const part = { header: undefined, chunks: [], error: undefined }
      p.on('header', function (h) {
        part.header = h
      }).on('data', function (data) {
        part.chunks.push(Buffer.from(data))
      }).on('error', function (err) {
        part.error = err
      }).on('end', function () {
        parts.push({
          header: part.header,
          body: part.chunks.length ? Buffer.concat(part.chunks) : undefined,
          error: part.error
        })
      })
    }).on('trailer', function (data) {
      trailers.push(Buffer.from(data))
    }).on('error', function (err) {
      error = err
    }).on('finish', function () {
      finishes++
      finished = true
      maybeResolve()
    })

    for (let i = 0; i < buffer.length; i += chunkSize) {
      dicer.write(buffer.subarray(i, i + chunkSize))
    }
    dicer.end(() => {
      ended = true
      maybeResolve()
    })
  })
}

test('dicer byte-at-a-time and trailer handling', async t => {
  await t.test('parses nested-full one byte at a time with headerFirst and setBoundary', async t => {
    const raw = fs.readFileSync(path.join(FIXTURES_ROOT, 'nested-full/original'))
    const result = await parseInChunks({ headerFirst: true }, raw, 1, 'AaB03x')

    t.assert.strictEqual(result.finishes, 1)
    t.assert.strictEqual(result.error, null)
    t.assert.strictEqual(result.parts.length, 2)
    t.assert.deepEqual(result.preamble.header, JSON.parse(fs.readFileSync(path.join(FIXTURES_ROOT, 'nested-full/preamble.header'), 'utf8')))
    t.assert.deepStrictEqual(result.parts[0].body, fs.readFileSync(path.join(FIXTURES_ROOT, 'nested-full/part1')))
    t.assert.deepStrictEqual(result.parts[1].body, fs.readFileSync(path.join(FIXTURES_ROOT, 'nested-full/part2')))
  })

  await t.test('preserves full trailer across 1-byte and 2-byte chunks', async t => {
    const raw = fs.readFileSync(path.join(FIXTURES_ROOT, 'many/original'))
    for (const chunkSize of [1, 2, 16, raw.length]) {
      const result = await parseInChunks({ boundary: '----WebKitFormBoundaryWLHCs9qmcJJoyjKR' }, raw, chunkSize)
      t.assert.strictEqual(result.finishes, 1)
      t.assert.strictEqual(result.parts.length, 7)
      t.assert.deepStrictEqual(result.trailers.map(b => b.toString()), ['Extra'])
    }
  })

  await t.test('handles CRLF, split CR/LF, lone CR, and empty trailers cleanly', async t => {
    const boundary = 'bnd'
    const base = `--${boundary}\r\nContent-Disposition: form-data; name="a"\r\n\r\nhi\r\n--${boundary}--`

    // Trailing CRLF + epilogue in the same chunk: only trailer before CRLF is emitted
    const sameChunk = await parseInChunks({ boundary }, Buffer.from(base + 'Trail\r\nepilogue'), 1024)
    t.assert.deepStrictEqual(sameChunk.trailers.map(b => b.toString()), ['Trail'])
    t.assert.strictEqual(sameChunk.finishes, 1)

    // Empty trailer terminated by CRLF
    const emptyTrail = await parseInChunks({ boundary }, Buffer.from(base + '\r\nepilogue'), 1)
    t.assert.deepStrictEqual(emptyTrail.trailers, [])
    t.assert.strictEqual(emptyTrail.finishes, 1)

    // Split CR followed by non-LF byte, lone CR before CRLF, and trailing CR at EOF
    const crSplit = await parseInChunks({ boundary }, Buffer.from(base + 'A\rB\r\nignored'), 1)
    t.assert.deepStrictEqual(crSplit.trailers.map(b => b.toString()), ['A\rB'])

    const crSameChunkNonLf = await parseInChunks({ boundary }, Buffer.from(base + 'A\rB\r\n'), 1024)
    t.assert.deepStrictEqual(crSameChunkNonLf.trailers.map(b => b.toString()), ['A\rB'])

    const trailingCrAtEof = await parseInChunks({ boundary }, Buffer.from(base + 'A\r'), 1)
    t.assert.deepStrictEqual(trailingCrAtEof.trailers.map(b => b.toString()), ['A\r'])

    // Split CR at end of non-empty trailer chunk followed by LF in next chunk
    const splitCrBeforeLf = await new Promise((resolve) => {
      const dicer = new Dicer({ boundary })
      const trailers = []
      let finishes = 0
      dicer.on('part', (p) => p.resume())
      dicer.on('trailer', (data) => trailers.push(data.toString()))
      dicer.on('finish', () => {
        finishes++
        resolve({ trailers, finishes })
      })
      dicer.write(base + 'Head')
      dicer.write('More\r')
      dicer.end('\nepilogue')
    })
    t.assert.deepStrictEqual(splitCrBeforeLf, { trailers: ['HeadMore'], finishes: 1 })

    // Reused caller buffers for split trailer chunks do not corrupt buffered trailer bytes
    const reusedTrailerBuf = await new Promise((resolve) => {
      const dicer = new Dicer({ boundary })
      const trailers = []
      dicer.on('part', (p) => p.resume())
      dicer.on('trailer', (data) => trailers.push(data.toString()))
      dicer.on('finish', () => resolve(trailers))
      const scratch = Buffer.alloc(4)
      dicer.write(base)
      for (const piece of ['Ex', 'tr', 'a']) {
        scratch.write(piece, 0)
        dicer.write(scratch.subarray(0, piece.length))
        scratch.fill(0)
      }
      dicer.end()
    })
    t.assert.deepStrictEqual(reusedTrailerBuf, ['Extra'])

    // Trailing CR trapped in boundary lookbehind followed by LF in next chunk
    const lookbehindCrBeforeLf = await new Promise((resolve) => {
      const dicer = new Dicer({ boundary })
      const trailers = []
      let finishes = 0
      dicer.on('part', (p) => p.resume())
      dicer.on('trailer', (data) => trailers.push(data.toString()))
      dicer.on('finish', () => {
        finishes++
        resolve({ trailers, finishes })
      })
      dicer.write(base + 'Head\r')
      dicer.end('\nepilogue')
    })
    t.assert.deepStrictEqual(lookbehindCrBeforeLf, { trailers: ['Head'], finishes: 1 })
  })

  await t.test('waits for paused part end even when closing boundary starts at chunk offset 0 and finishes after _parts drains', async t => {
    const boundary = 'bnd'
    const payload = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="a"\r\n\r\nhello\r\n--${boundary}--Trail`)
    const splitAt = payload.indexOf(`\r\n--${boundary}--`)

    const events = await new Promise((resolve) => {
      const dicer = new Dicer({ boundary })
      const log = []
      dicer.on('part', (p) => {
        log.push('part')
        p.pause()
        setTimeout(() => {
          p.on('data', (c) => log.push('data:' + c.toString()))
          p.on('end', () => log.push('part-end'))
          p.resume()
        }, 15)
      })
      dicer.on('trailer', (t) => log.push('trailer:' + t.toString()))
      dicer.on('finish', () => {
        log.push('finish')
        resolve(log)
      })
      dicer.write(payload.subarray(0, splitAt))
      dicer.write(payload.subarray(splitAt))
      dicer.end()
    })

    t.assert.ok(events.indexOf('data:hello') !== -1)
    t.assert.ok(events.indexOf('data:hello') < events.indexOf('finish'))
    t.assert.ok(events.indexOf('trailer:Trail') < events.indexOf('finish'))
  })
})
