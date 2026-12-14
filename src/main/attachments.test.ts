import { deflateRawSync } from 'node:zlib'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildDigest, ingestFile, ingestZipBuffer } from './attachments'

function makeZip(files: Array<{ name: string; text: string }>): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8')
    const payload = deflateRawSync(Buffer.from(file.text, 'utf8'))
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x800, 6)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(payload.length, 18)
    local.writeUInt32LE(Buffer.byteLength(file.text), 22)
    local.writeUInt16LE(name.length, 26)
    locals.push(local, name, payload)
    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(0x800, 8)
    cd.writeUInt16LE(8, 10)
    cd.writeUInt32LE(payload.length, 20)
    cd.writeUInt32LE(Buffer.byteLength(file.text), 24)
    cd.writeUInt16LE(name.length, 28)
    cd.writeUInt32LE(offset, 42)
    centrals.push(cd, name)
    offset += 30 + name.length + payload.length
  }
  const cdBuf = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(cdBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cdBuf, eocd])
}

describe('ingestZipBuffer', () => {
  it('monta digest com estrutura e conteúdo', () => {
    const zip = makeZip([
      { name: 'src/index.ts', text: 'export const soma = (a: number, b: number) => a + b\n' },
      { name: 'README.md', text: '# Projeto\n' }
    ])
    const result = ingestZipBuffer(zip, 'projeto.zip')
    expect(result.kind).toBe('zip')
    expect(result.fileCount).toBe(2)
    expect(result.digest).toContain('Anexo: projeto.zip')
    expect(result.digest).toContain('src/index.ts')
    expect(result.digest).toContain('export const soma')
    expect(result.digest).toContain('```ts')
  })

  it('ignora node_modules, lockfiles e binários', () => {
    const zip = makeZip([
      { name: 'src/app.tsx', text: 'export default function App() { return null }\n' },
      { name: 'node_modules/react/index.js', text: 'module.exports = {}\n' },
      { name: 'pnpm-lock.yaml', text: 'lockfileVersion: 9\n' },
      { name: 'logo.png', text: '\u0000\u0001binary' }
    ])
    const result = ingestZipBuffer(zip, 'app.zip')
    expect(result.digest).toContain('src/app.tsx')
    expect(result.digest).not.toContain('node_modules')
    expect(result.digest).not.toContain('pnpm-lock')
    expect(result.digest).not.toContain('logo.png')
    expect(result.omitted).toBeGreaterThanOrEqual(3)
  })

  it('nunca inclui arquivos de credencial no digest', () => {
    const zip = makeZip([
      { name: 'src/index.ts', text: 'export const x = 1\n' },
      { name: '.env', text: 'API_KEY=segredo\n' },
      { name: '.env.local', text: 'TOKEN=segredo\n' },
      { name: 'id_rsa', text: '-----BEGIN OPENSSH PRIVATE KEY-----\n' },
      { name: 'cert.pem', text: '-----BEGIN CERTIFICATE-----\n' },
      { name: 'credentials.json', text: '{"key":"x"}\n' },
      { name: 'prod.tfvars', text: 'secret = "x"\n' },
      { name: 'application_default_credentials.json', text: '{"refresh_token":"x"}\n' },
      { name: 'vault.kdbx', text: 'not-a-real-vault\n' },
      { name: 'secrets.toml', text: 'token = "x"\n' },
      { name: 'credentials.yaml', text: 'password: x\n' },
      { name: '.htpasswd', text: 'user:$apr1$x\n' }
    ])
    const result = ingestZipBuffer(zip, 'app.zip')
    expect(result.digest).toContain('src/index.ts')
    for (const secret of [
      '.env',
      'TOKEN=',
      'PRIVATE KEY',
      'CERTIFICATE',
      'credentials.json',
      'prod.tfvars',
      'application_default_credentials.json',
      'vault.kdbx',
      'secrets.toml',
      'credentials.yaml',
      '.htpasswd'
    ]) {
      expect(result.digest).not.toContain(secret)
    }
  })

  it('mascara credenciais dentro de arquivos comuns do projeto', () => {
    const zip = makeZip([
      {
        name: 'config.json',
        text: JSON.stringify({
          oauthClient: '1234.apps.googleusercontent.com',
          clientSecret: 'GOCSPX-abcdefghijklmnopqrstuvwx',
          aws: 'AKIAABCDEFGHIJKLMNOP',
          token: 'sk-or-v1-abcdef0123456789abcdef'
        }) + '\n'
      },
      { name: 'src/key.ts', text: 'const k = "sk-ant-api03-abcdefghijklmnopqrst"\n' }
    ])
    const result = ingestZipBuffer(zip, 'app.zip')
    expect(result.digest).toContain('config.json')
    expect(result.digest).toContain('[redacted]')
    for (const raw of ['GOCSPX-abc', 'AKIAABCDEFGHIJKLMNOP', 'sk-or-v1-abcdef', 'sk-ant-api03']) {
      expect(result.digest).not.toContain(raw)
    }
  })

  it('mascara chave JSON citada e YAML plano dentro de arquivos comuns', () => {
    const zip = makeZip([
      { name: 'config.json', text: '{\n  "api_key": "0123456789abcdef0123456789abcdef",\n  "token": ""\n}\n' },
      { name: 'config/settings.yaml', text: 'password: Sup3rS3cretValue123\npath: /srv/app\n' },
      { name: 'app/settings.py', text: 'SECRET_KEY = "django-insecure-abcdef0123456789abcdef"\nDEBUG = True\n' }
    ])
    const result = ingestZipBuffer(zip, 'app.zip')
    for (const raw of ['0123456789abcdef', 'Sup3rS3cretValue123', 'django-insecure']) {
      expect(result.digest).not.toContain(raw)
    }
    expect(result.digest).toContain('path: /srv/app')
    expect(result.digest).toContain('DEBUG = True')
  })

  it('respeita o limite total e marca truncado', () => {
    const zip = makeZip([
      { name: 'a.txt', text: 'a'.repeat(500) },
      { name: 'b.txt', text: 'b'.repeat(500) }
    ])
    const result = ingestZipBuffer(zip, 'x.zip', { maxDigestChars: 600, maxPerFileChars: 500 })
    expect(result.truncated).toBe(true)
    expect(result.digest.length).toBeLessThan(1200)
  })
})

describe('buildDigest', () => {
  it('lê um .zip do disco pelo caminho', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'parallax-attach-'))
    try {
      const file = join(dir, 'projeto.zip')
      await writeFile(file, makeZip([{ name: 'src/main.ts', text: 'console.log("oi")\n' }]))
      const result = await ingestFile(file)
      expect(result.name).toBe('projeto.zip')
      expect(result.kind).toBe('zip')
      expect(result.digest).toContain('src/main.ts')
      expect(result.digest).toContain('console.log("oi")')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('aceita arquivo de texto solto', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'parallax-attach-'))
    try {
      const file = join(dir, 'notas.md')
      await writeFile(file, '# Notas\nconteúdo\n')
      const result = await ingestFile(file)
      expect(result.kind).toBe('text')
      expect(result.digest).toContain('conteúdo')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('não repete diretórios ignorados e mantém caminho relativo', () => {
    const result = buildDigest('x', [
      { path: 'src/a.ts', text: 'a' },
      { path: 'dist/a.js', text: 'a' }
    ], 10)
    expect(result.digest).toContain('src/a.ts')
    expect(result.digest).not.toContain('dist/a.js')
  })

  it('corta arquivo grande e sinaliza', () => {
    const result = buildDigest('x', [{ path: 'long.txt', text: 'z'.repeat(5000) }], 5000, { maxPerFileChars: 100 })
    expect(result.truncated).toBe(true)
    expect(result.digest.length).toBeLessThan(1000)
  })
})
