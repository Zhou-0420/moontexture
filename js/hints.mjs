// MIT · Zhou-0420. Optional Node build step. Reads metadata only.
// Use the ETag of the actual deployed object, not its filename or mtime.
import { openSync, closeSync, fstatSync, readSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

function limit(n, lo, hi) {
  if (!Number.isSafeInteger(n) || n < lo || n > hi) throw RangeError('invalid hint options')
  return n
}

export function fileHint(decoder, filename, { preview = 128, maxBytes = 65536, maxExtra = 8192, byLevel = false } = {}) {
  if (typeof byLevel !== 'boolean') throw TypeError('invalid per-level flag')
  limit(preview, 1, 4096)
  limit(maxBytes, 80, 65536)
  limit(maxExtra, 0, 65536)
  const fd = openSync(filename, 'r')
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile()) throw TypeError('regular file required')
    const size = limit(stat.size, 80, 128 * 1024 * 1024)
    function fill(bytes, pos) {
      while (pos < bytes.length) {
        const n = readSync(fd, bytes, pos, bytes.length - pos, pos)
        if (n <= 0) throw Error('short read: ' + filename)
        pos += n
      }
      return bytes
    }
    const head = fill(new Uint8Array(80), 0)
    const count = decoder.prefixSize(head, size)
    if (!Number.isInteger(count) || count <= 80 || count > Math.min(size, 1048576))
      throw Error('bad KTX2 header: ' + filename)
    const bytes = new Uint8Array(count)
    bytes.set(head)
    const ticket = decoder.prepare(fill(bytes, 80), size)
    const info = JSON.parse(decoder.info(ticket))
    if (!info.levels?.length) throw Error('unsupported texture: ' + filename)
    const levels = info.levels, base = levels[0]
    const target = levels.find(l => Math.max(l.width, l.height) <= preview) ?? levels.at(-1)
    const readAheadBytes = decoder.prefetchSize(ticket, target.index, maxBytes, maxExtra)
    if (!readAheadBytes) throw Error('invalid prefetch layout: ' + filename)
    const details = {}
    if (byLevel) {
      details.readAheadByLevel = levels.map(l => decoder.prefetchSize(ticket, l.index, maxBytes, maxExtra))
      if (details.readAheadByLevel.includes(0)) throw Error('invalid level layout: ' + filename)
    }
    return { ...details, size, width:base.width, height:base.height, levels:levels.length, codec:info.codec,
      previewLevel:target.index, readAheadBytes }
  } finally { closeSync(fd) }
}

export function directoryHints(decoder, folder, options) {
  const names = readdirSync(folder, { withFileTypes:true })
    .filter(f => f.isFile() && /\.ktx2$/i.test(f.name)).map(f => f.name).sort()
  if (!names.length) throw Error('no KTX2 files in ' + folder)
  return Object.fromEntries(names.map(name => [name, fileHint(decoder, join(folder, name), options)]))
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!process.argv[2]) throw Error('node js/hints.mjs <folder> [preview] [maxBytes] [maxExtra] [decoder path]')
  const [, , folder, preview = '128', cap = '65536', extra = '8192', path] = process.argv
  const d = await import(path ? pathToFileURL(resolve(path)).href : '../_build/js/release/build/js/js.js')
  process.stdout.write(JSON.stringify(directoryHints(d, folder, {
    preview:Number(preview), maxBytes:Number(cap), maxExtra:Number(extra), byLevel:true
  }), null, 2) + '\n')
}
