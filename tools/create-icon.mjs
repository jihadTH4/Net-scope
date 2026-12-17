import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const outDir = path.resolve('src-tauri/icons')
fs.mkdirSync(outDir, { recursive: true })

function png(size) {
  const rows = []
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(size * 4 + 1)
    row[0] = 0
    for (let x = 0; x < size; x++) {
      const px = x * 4 + 1
      const nx = (x + 0.5) / size
      const ny = (y + 0.5) / size
      const radius = 0.19
      const cx = Math.max(radius, Math.min(1 - radius, nx))
      const cy = Math.max(radius, Math.min(1 - radius, ny))
      const rounded = (nx - cx) ** 2 + (ny - cy) ** 2 <= radius ** 2
      let color = [0, 0, 0, 0]
      if (rounded) {
        const blend = (nx + 1 - ny) / 2
        color = [Math.round(49 + blend * 49), Math.round(106 - blend * 18), Math.round(220 - blend * 12), 255]
        const pointSegmentDistance = (ax, ay, bx, by) => {
          const dx = bx - ax, dy = by - ay
          const k = Math.max(0, Math.min(1, ((nx - ax) * dx + (ny - ay) * dy) / (dx * dx + dy * dy)))
          return Math.hypot(nx - (ax + dx * k), ny - (ay + dy * k))
        }
        const stroke = 0.087
        const onN = pointSegmentDistance(.30, .70, .30, .30) < stroke || pointSegmentDistance(.30, .30, .70, .70) < stroke || pointSegmentDistance(.70, .70, .70, .30) < stroke
        const dot = [[.30,.30],[.30,.70],[.70,.70],[.70,.30]].some(([px,py]) => Math.hypot(nx-px,ny-py) < .026)
        if (onN) color = [240, 247, 255, 255]
        if (dot) color = [179, 218, 255, 255]
      }
      row.set(color, px)
    }
    rows.push(row)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4)
  header[8] = 8; header[9] = 6
  const chunk = (name, data) => {
    const result = Buffer.alloc(data.length + 12)
    result.writeUInt32BE(data.length, 0); result.write(name, 4, 4, 'ascii'); data.copy(result, 8)
    let crc = 0xffffffff
    for (const byte of result.subarray(4, result.length - 4)) {
      crc ^= byte
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
    result.writeUInt32BE((crc ^ 0xffffffff) >>> 0, result.length - 4)
    return result
  }
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows), { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

const sizes = [16, 24, 32, 48, 64, 128, 256]
const images = sizes.map((size) => ({ size, data: png(size) }))
fs.writeFileSync(path.join(outDir, 'icon.png'), images.at(-1).data)
const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4)
let offset = 6 + images.length * 16
const directory = images.map(({ size, data }) => {
  const entry = Buffer.alloc(16)
  entry[0] = size === 256 ? 0 : size; entry[1] = size === 256 ? 0 : size
  entry.writeUInt16LE(1, 4); entry.writeUInt16LE(32, 6); entry.writeUInt32LE(data.length, 8); entry.writeUInt32LE(offset, 12)
  offset += data.length
  return entry
})
fs.writeFileSync(path.join(outDir, 'icon.ico'), Buffer.concat([header, ...directory, ...images.map((image) => image.data)]))
console.log(`Created Windows icon with ${sizes.join(', ')} pixel variants.`)
