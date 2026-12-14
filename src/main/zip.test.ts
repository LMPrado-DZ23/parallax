import { deflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { readZip } from './zip'

interface FakeEntry {
  name: string
  data: Buffer
  deflate?: boolean
  /** Lies about the sizes in the headers, to exercise the guards. */
  declaredSize?: number
  declaredCompressed?: number
}

/** Builds a single-disk ZIP with the given entries (stored or deflated). */
function makeZip(entries: FakeEntry[]): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const payload = entry.deflate ? deflateRawSync(entry.data) : entry.data
    const method = entry.deflate ? 8 : 0

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x800, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(0, 10)
    local.writeUInt32LE(0, 14)
    local.writeUInt32LE(entry.declaredCompressed ?? payload.length, 18)
    local.writeUInt32LE(entry.declaredSize ?? entry.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    locals.push(local, name, payload)

    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(0x800, 8)
    cd.writeUInt16LE(method, 10)
    cd.writeUInt32LE(0, 12)
    cd.writeUInt32LE(0, 16)
    cd.writeUInt32LE(entry.declaredCompressed ?? payload.length, 20)
    cd.writeUInt32LE(entry.declaredSize ?? entry.data.length, 24)
    cd.writeUInt16LE(name.length, 28)
    cd.writeUInt16LE(0, 30)
    cd.writeUInt16LE(0, 32)
    cd.writeUInt16LE(0, 34)
    cd.writeUInt16LE(0, 36)
    cd.writeUInt32LE(0, 38)
    cd.writeUInt32LE(offset, 42)
    centrals.push(cd, name)

    offset += local.length + name.length + payload.length
  }

  const cdBuf = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(cdBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cdBuf, eocd])
}

describe('readZip', () => {
  it('lê entradas armazenadas e comprimidas', () => {
    const zip = makeZip([
      { name: 'README.md', data: Buffer.from('# oi\n') },
      { name: 'src/index.ts', data: Buffer.from('export const x = 1\n'), deflate: true }
    ])
    const result = readZip(zip)
    expect(result.entries.map((e) => e.path)).toEqual(['README.md', 'src/index.ts'])
    expect(result.entries[0].data?.toString()).toBe('# oi\n')
    expect(result.entries[1].data?.toString()).toBe('export const x = 1\n')
    expect(result.truncated).toBe(false)
  })

  it('ignora diretórios', () => {
    const zip = makeZip([{ name: 'src/', data: Buffer.alloc(0) }, { name: 'src/a.txt', data: Buffer.from('a') }])
    const result = readZip(zip)
    expect(result.entries.map((e) => e.path)).toEqual(['src/a.txt'])
  })

  it('lista mas não decodifica acima do limite por entrada', () => {
    const big = Buffer.alloc(2048, 0x61)
    const zip = makeZip([{ name: 'big.txt', data: big, deflate: true }])
    const result = readZip(zip, { maxEntryBytes: 1024 })
    expect(result.entries[0].path).toBe('big.txt')
    expect(result.entries[0].data).toBeUndefined()
    expect(result.truncated).toBe(true)
  })

  it('recusa arquivo que não é zip', () => {
    expect(() => readZip(Buffer.from('não sou um zip'))).toThrow(/ZIP inválido|menor que/)
  })

  it('para de decodificar quando o orçamento total de descompressão estoura', () => {
    const chunk = Buffer.alloc(64, 0x61)
    const zip = makeZip([
      { name: 'a.txt', data: chunk, deflate: true },
      { name: 'b.txt', data: chunk, deflate: true },
      { name: 'c.txt', data: chunk, deflate: true }
    ])
    const result = readZip(zip, { maxTotalBytes: 100 })
    const decodificados = result.entries.filter((entry) => entry.data)
    expect(decodificados.length).toBeGreaterThanOrEqual(1)
    expect(decodificados.length).toBeLessThan(3)
    expect(result.truncated).toBe(true)
    expect(result.entries.some((entry) => /orçamento total/.test(entry.error ?? ''))).toBe(true)
  })

  it('não copia entrada armazenada com compressed maior que o limite', () => {
    // Declara size=1 mas carrega 4 KB e diz compressed=4096: precisa ser barrado
    // antes de copiar o payload.
    const zip = makeZip([
      { name: 'tricky.bin', data: Buffer.alloc(4096, 0x62), deflate: false, declaredSize: 1, declaredCompressed: 4096 }
    ])
    const result = readZip(zip, { maxEntryBytes: 1024 })
    expect(result.entries[0]?.data).toBeUndefined()
    expect(result.truncated).toBe(true)
  })

  it('recusa entrada armazenada com compressed diferente do size (ambos no limite)', () => {
    const zip = makeZip([
      { name: 'mentira.bin', data: Buffer.alloc(64, 0x63), deflate: false, declaredSize: 32, declaredCompressed: 64 }
    ])
    const result = readZip(zip, { maxEntryBytes: 1024 })
    expect(result.entries[0]?.data).toBeUndefined()
    expect(result.entries[0]?.error).toMatch(/tamanho declarado/)
    expect(result.truncated).toBe(true)
  })

  it('recusa zip truncado', () => {
    const zip = makeZip([{ name: 'a.txt', data: Buffer.from('a') }])
    expect(() => readZip(zip.subarray(0, zip.length - 10))).toThrow(/inválido|truncado/)
  })
})
