// Minimal ZIP reader (store + deflate), no dependencies.
// Supports the classic single-disk layout that `zip`, Finder, Explorer and
// `git archive` produce. ZIP64, encryption and multi-disk are rejected with an
// explicit error instead of being half-read.
import { inflateRawSync } from 'node:zlib'

const EOCD_SIG = 0x06054b50
const CD_SIG = 0x02014b50
const LOCAL_SIG = 0x04034b50
const MAX_COMMENT = 0xffff

export interface ZipEntry {
  /** Path inside the archive, with forward slashes. */
  path: string
  /** Uncompressed size in bytes. */
  size: number
  /** Decoded bytes; absent for entries skipped by size limits. */
  data?: Buffer
  /** Present when the entry could not be decoded. */
  error?: string
}

export interface ZipReadOptions {
  /** Entries above this uncompressed size are listed but not decoded. */
  maxEntryBytes?: number
  /** Stop decoding after this many entries (the rest are listed only). */
  maxEntries?: number
  /** Total decompressed bytes we are willing to hold at once. */
  maxTotalBytes?: number
}

export interface ZipReadResult {
  entries: ZipEntry[]
  /** True when at least one entry was listed but not decoded. */
  truncated: boolean
}

function findEocd(buf: Buffer): number {
  const start = Math.max(0, buf.length - (MAX_COMMENT + 22))
  for (let i = buf.length - 22; i >= start; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) return i
  }
  return -1
}

/** Reads the central directory and decodes the entries that fit the limits. */
export function readZip(buf: Buffer, options: ZipReadOptions = {}): ZipReadResult {
  if (buf.length < 22) throw new Error('Arquivo ZIP inválido: menor que o cabeçalho mínimo.')
  const eocd = findEocd(buf)
  if (eocd < 0) throw new Error('Arquivo ZIP inválido: fim do diretório central não encontrado.')

  const total = buf.readUInt16LE(eocd + 10)
  const cdSize = buf.readUInt32LE(eocd + 12)
  const cdOffset = buf.readUInt32LE(eocd + 16)
  if (cdOffset === 0xffffffff || cdSize === 0xffffffff) {
    throw new Error('ZIP64 não é suportado. Gere o zip sem ZIP64 (ex.: `zip -r` de menos de 4 GB).')
  }
  if (cdOffset + cdSize > buf.length) throw new Error('Arquivo ZIP truncado: diretório central fora do arquivo.')

  const maxEntryBytes = options.maxEntryBytes ?? 256 * 1024
  const maxEntries = options.maxEntries ?? 4000
  const maxTotalBytes = options.maxTotalBytes ?? 32 * 1024 * 1024
  let totalBytes = 0
  const entries: ZipEntry[] = []
  let truncated = false
  let cursor = cdOffset

  for (let i = 0; i < total; i++) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== CD_SIG) {
      throw new Error('Arquivo ZIP corrompido: entrada do diretório central inválida.')
    }
    const flags = buf.readUInt16LE(cursor + 8)
    const method = buf.readUInt16LE(cursor + 10)
    const compressed = buf.readUInt32LE(cursor + 20)
    const size = buf.readUInt32LE(cursor + 24)
    const nameLen = buf.readUInt16LE(cursor + 28)
    const extraLen = buf.readUInt16LE(cursor + 30)
    const commentLen = buf.readUInt16LE(cursor + 32)
    const localOffset = buf.readUInt32LE(cursor + 42)
    const nameBuf = buf.subarray(cursor + 46, cursor + 46 + nameLen)
    const utf8 = (flags & 0x800) !== 0
    const name = nameBuf.toString(utf8 ? 'utf8' : 'latin1').replace(/\\/g, '/')

    cursor += 46 + nameLen + extraLen + commentLen

    if (name.endsWith('/') || name === '') continue
    if (flags & 0x1) {
      entries.push({ path: name, size, error: 'entrada criptografada' })
      truncated = true
      continue
    }
    if (size === 0xffffffff || compressed === 0xffffffff) {
      entries.push({ path: name, size, error: 'tamanho ZIP64' })
      truncated = true
      continue
    }
    // Gate the compressed size too: a stored entry can declare a tiny size and a
    // huge payload, and copying it would burn memory before any size check.
    if (size > maxEntryBytes || compressed > maxEntryBytes || entries.length >= maxEntries) {
      entries.push({ path: name, size })
      truncated = true
      continue
    }
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== LOCAL_SIG) {
      entries.push({ path: name, size, error: 'cabeçalho local inválido' })
      truncated = true
      continue
    }
    const localNameLen = buf.readUInt16LE(localOffset + 26)
    const localExtraLen = buf.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLen + localExtraLen
    const raw = buf.subarray(dataStart, dataStart + compressed)
    if (raw.length < compressed) {
      entries.push({ path: name, size, error: 'dados truncados' })
      truncated = true
      continue
    }
    try {
      // Never inflate past the declared size: a crafted central directory could
      // otherwise expand to gigabytes inside the main process.
      const limit = Math.max(size, 1)
      if (method === 0 && compressed !== size) {
        entries.push({ path: name, size, error: 'tamanho declarado não confere' })
        truncated = true
        continue
      }
      const data =
        method === 0
          ? Buffer.from(raw.subarray(0, size))
          : method === 8
            ? inflateRawSync(raw, { maxOutputLength: limit })
            : null
      if (!data) {
        entries.push({ path: name, size, error: `método de compressão ${method} não suportado` })
        truncated = true
        continue
      }
      if (data.length !== size) {
        entries.push({ path: name, size, error: 'tamanho declarado não confere' })
        truncated = true
        continue
      }
      // Aggregate budget: many small entries can still add up to gigabytes.
      if (totalBytes + data.length > maxTotalBytes) {
        entries.push({ path: name, size, error: 'orçamento total de descompressão excedido' })
        truncated = true
        continue
      }
      totalBytes += data.length
      entries.push({ path: name, size, data })
    } catch (err) {
      entries.push({ path: name, size, error: err instanceof Error ? err.message : 'falha ao descomprimir' })
      truncated = true
    }
  }

  return { entries, truncated }
}
