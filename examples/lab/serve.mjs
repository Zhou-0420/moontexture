// MIT · Zhou-0420. Only the listed demo files are exposed on loopback.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import * as decoder from '../../_build/js/release/build/js/js.js'
import { fileHint } from '../../js/hints.mjs'

const asset = name => new URL(name, import.meta.url)
const refs = JSON.parse(readFileSync(asset('./rgba.json'), 'utf8'))
const samples = new Map()
for (const [key, ref] of Object.entries(refs)) {
  const file = asset('./' + key + '.ktx2')
  const bytes = readFileSync(file)
  const sha = createHash('sha256').update(bytes).digest('hex')
  if (sha !== ref.sha) throw Error('Invalid fixture ' + key)
  const etag = '"' + sha + '"'
  const manifest = JSON.stringify({
    etag, ...fileHint(decoder, fileURLToPath(file), { byLevel: true }), rgba: ref.levels
  })
  samples.set('/' + key + '.ktx2', { etag, bytes, manifest })
}
const pages = new Map([
  ['/', ['text/html', './index.html']],
  ['/lab.css', ['text/css', './lab.css']],
  ['/lab.mjs', ['text/javascript', './lab.mjs']],
  ['/read.mjs', ['text/javascript', './read.mjs']],
  ['/loader.mjs', ['text/javascript', '../../js/loader.mjs']],
  ['/decoder.mjs', ['text/javascript', '../../_build/js/release/build/js/js.js']],
  ['/credits', ['text/plain', '../../THIRD_PARTY_NOTICES.md']]
].map(([route, [mime, path]]) => [route, [mime, readFileSync(asset(path))]]))

const server = createServer((req, res) => {
  const send = (status, mime, body = '', extra = {}) => {
    res.writeHead(status, {
      'Content-Type': mime, 'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
      ...extra
    })
    res.end(req.method === 'HEAD' ? undefined : body)
  }
  if (req.headers.host !== '127.0.0.1:' + server.address().port) return send(403, 'text/plain')
  if (!['GET', 'HEAD'].includes(req.method)) return send(405, 'text/plain')
  if (req.url === '/favicon.ico') return send(204, 'image/x-icon')
  if (req.url.endsWith('.json')) {
    const sample = samples.get(req.url.slice(0, -5) + '.ktx2')
    if (sample) return send(200, 'application/json', sample.manifest)
  }
  if (samples.has(req.url)) {
    const { bytes, etag } = samples.get(req.url)
    const range = req.headers.range
    const headers = { 'Accept-Ranges': 'bytes', ETag: etag }
    if (range && req.method === 'GET' && (!req.headers['if-range'] || req.headers['if-range'] === etag)) {
      const m = /^bytes=(\d+)-(\d+)$/.exec(range)
      if (!m || +m[1] > +m[2] || +m[2] >= bytes.length)
        return send(416, 'text/plain', '', { 'Content-Range': 'bytes */' + bytes.length })
      const start = +m[1], end = +m[2]
      return send(206, 'image/ktx2', bytes.subarray(start, end + 1), {
        ...headers, 'Content-Range': 'bytes ' + start + '-' + end + '/' + bytes.length
      })
    }
    return send(200, 'image/ktx2', bytes, headers)
  }
  const f = pages.get(req.url)
  if (!f) return send(404, 'text/plain')
  send(200, f[0] + '; charset=utf-8', f[1])
})
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/'))
