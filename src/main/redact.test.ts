import { describe, expect, it } from 'vitest'
import { createRedactingEmitter, createSecretStream, redactSecrets, sanitizeExternal } from './redact'

describe('redactSecrets', () => {
  it('esconde chaves e tokens em forma de credencial', () => {
    const cases = [
      'erro: sk-or-v1-abcdef0123456789 inválido',
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop',
      'api_key=sk-ant-abcdefghijklmnopqrst',
      'refresh_token: "1//0gabcdefghijklmnop"',
      'ghp_abcdefghijklmnopqrstuvwxyz0123456789'
    ]
    for (const text of cases) {
      const redacted = redactSecrets(text)
      expect(redacted).toContain('[redacted]')
      expect(redacted).not.toMatch(/sk-or-v1-|eyJhbGci|sk-ant-|1\/\/0g|ghp_/)
    }
  })

  it('não estraga texto normal', () => {
    expect(redactSecrets('O modelo não está logado. Rode claude auth login.')).toBe(
      'O modelo não está logado. Rode claude auth login.'
    )
  })

  it('sanitizeExternal corta e redige ao mesmo tempo', () => {
    const long = `x${'a'.repeat(400)} sk-or-v1-abcdef0123456789`
    const out = sanitizeExternal(long, 50)
    expect(out.length).toBe(50)
    expect(out).not.toContain('sk-or-v1-')
  })

  it('não corrompe palavras comuns que terminam em sk-', () => {
    const text = 'task-orchestration risk-management-system disk-formatting-guide mask-generation-model flask-application-factory'
    expect(redactSecrets(text)).toBe(text)
  })

  it('não trata "Bearer authentication" como token', () => {
    expect(redactSecrets('Use Bearer authentication on the API.')).toBe('Use Bearer authentication on the API.')
  })

  it('segredo partido entre dois chunks é redigido inteiro', () => {
    const parts: string[] = []
    const emitter = createRedactingEmitter((text) => parts.push(text))
    emitter.push('texto antes sk-or-v1-abc')
    emitter.push('def0123456789 e depois')
    emitter.flush()
    expect(parts.join('')).toContain('[redacted]')
    expect(parts.join('')).not.toContain('def0123456789')
    expect(parts.join('')).toContain('texto antes')
  })

  it('não altera atribuições de código comuns', () => {
    const lines = [
      'const apiKey = process.env.OPENAI_API_KEY',
      'const apiKey = getKey()',
      'api_key: process.env.API_KEY',
      'const token = refreshToken()',
      'const token = refreshToken',
      'token: RefreshTokenPayload',
      'apiKey: ApiKeyConfig;',
      'password: PasswordValidationResult'
    ]
    for (const line of lines) expect(redactSecrets(line)).toBe(line)
  })

  it('redige literal citado atribuído a nome de credencial', () => {
    expect(redactSecrets('password: "hunter2hunter2"')).toBe('password: [redacted]')
  })

  it('segredo longo (>48) num único delta não vaza sufixo', () => {
    const key = `sk-or-v1-${'A'.repeat(60)}abcdefghijklmnopqrstuvwxyz0123456789`
    const parts: string[] = []
    const emitter = createRedactingEmitter((text) => parts.push(text))
    emitter.push(`antes ${key} depois`)
    emitter.flush()
    const out = parts.join('')
    expect(out).toContain('[redacted]')
    expect(out).not.toContain('abcdefghijklmnopqrstuvwxyz')
    expect(out).not.toContain('A'.repeat(20))
  })

  it('segredo exato nunca aparece no corpo, em nenhuma posição de corte', () => {
    const secret = 'sk-or-v1-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdef'
    const text = `inicio ${secret} fim`
    for (let split = 1; split < text.length; split++) {
      const parts: string[] = []
      const stream = createSecretStream((chunk) => parts.push(chunk), secret)
      stream.push(text.slice(0, split))
      stream.push(text.slice(split))
      stream.flush()
      const out = parts.join('')
      expect(out).not.toContain(secret)
      expect(out).toContain('[redacted]')
    }
  })

  it('segredo partido em três chunks também é mascarado', () => {
    const secret = 'sk-ant-api03-abcdefghijklmnopqrstu'
    const text = `a ${secret} b`
    const a = Math.floor(text.length / 3)
    const b = Math.floor((text.length * 2) / 3)
    const parts: string[] = []
    const stream = createSecretStream((chunk) => parts.push(chunk), secret)
    stream.push(text.slice(0, a))
    stream.push(text.slice(a, b))
    stream.push(text.slice(b))
    stream.flush()
    expect(parts.join('')).not.toContain(secret)
  })

  it('redige credencial em URL e em linha SECRET=valor', () => {
    const url = 'postgres://admin:s3nhaforte@db.internal:5432/app'
    expect(redactSecrets(url)).toBe('postgres://[redacted]db.internal:5432/app')
    expect(redactSecrets('AWS_SECRET_ACCESS_KEY=abcdefghijklmnopqrstuvwxyz012345')).toBe(
      'AWS_SECRET_ACCESS_KEY=[redacted]'
    )
    // Placeholder de template não é segredo e fica intacto.
    expect(redactSecrets('export DB_PASSWORD="{{ s3nhaforte }}"')).toBe('export DB_PASSWORD="{{ s3nhaforte }}"')
  })

  it('redige chaves Stripe e SendGrid', () => {
    expect(redactSecrets('sk_live_abcdefghijklmnopqrst')).toBe('[redacted]')
    expect(redactSecrets('SG.abcdefghijklmnopqrstuv.abcdefghijklmnopqrstuv')).toBe('[redacted]')
  })

  it('redige chave JSON citada, YAML plano e tokens Google/OAuth', () => {
    expect(redactSecrets('"api_key": "0123456789abcdef0123456789abcdef"')).toContain('[redacted]')
    expect(redactSecrets('password: Sup3rS3cretValue123')).toBe('password: [redacted]')
    expect(redactSecrets('SECRET_KEY = "django-insecure-abcdef0123456789abcdef"')).toContain('[redacted]')
    expect(redactSecrets('refresh_token: 1//0gXyZabcdefghijklmnopqrstuvwxyz')).toContain('[redacted]')
    expect(redactSecrets('access_token: ya29.a0AfB_byC0d1e2f3g4h5i6j7k8l9')).toContain('[redacted]')
    // YAML/JSON plano sem dígito (frase-senha) também precisa de máscara.
    expect(redactSecrets('password: correcthorsebatterystaple')).toBe('password: [redacted]')
    expect(redactSecrets('api_key: abcdefghijklmnop')).toBe('api_key: [redacted]')
    expect(redactSecrets('token: abcdefghijklmnop')).toBe('token: [redacted]')
  })

  it('não confunde nome de credencial com prosa ou acesso a ambiente', () => {
    const lines = [
      'const apiKey = process.env.OPENAI_API_KEY',
      'api_key: process.env.API_KEY',
      'tokenizer: 12',
      'password requirements: at least 8 characters',
      '"token": ""'
    ]
    for (const line of lines) expect(redactSecrets(line)).toBe(line)
  })
})

describe('createParagraphRedactor', () => {
  it('libera cada parágrafo assim que ele fecha, já redigido', async () => {
    const { createParagraphRedactor } = await import('../shared/redact')
    const out: string[] = []
    const stream = createParagraphRedactor((text) => out.push(text))
    stream.push('Primeiro parágrafo com Bearer abcdefghijklmnop')
    expect(out).toEqual([])
    stream.push('qrstuvwxyz0123\n\nSegundo')
    expect(out).toHaveLength(1)
    expect(out[0]).toContain('Primeiro parágrafo')
    expect(out[0]).not.toContain('abcdefghijklmnopqrstuvwxyz0123')
    stream.flush()
    expect(out[1]).toBe('Segundo')
  })

  it('linha longa nunca é cortada no meio, então um token não se parte', async () => {
    const { createParagraphRedactor } = await import('../shared/redact')
    const out: string[] = []
    const stream = createParagraphRedactor((text) => out.push(text))
    stream.push(`${'x '.repeat(5_000)}Bearer abcdefghij`)
    stream.push('klmnopqrstuvwxyz0123 fim')
    expect(out).toEqual([])
    stream.flush()
    expect(out.join('')).not.toContain('abcdefghijklmnopqrstuvwxyz0123')
  })

  it('bloco de chave com linha em branco e sem quebra depois do END é redigido inteiro', async () => {
    const { createParagraphRedactor } = await import('../shared/redact')
    const out: string[] = []
    const stream = createParagraphRedactor((text) => out.push(text))
    stream.push('-----BEGIN PRIVATE KEY-----\nAAAsegredo\n\nBBBsegredo\n-----END PRIVATE KEY-----')
    stream.push('\nsegue')
    stream.flush()
    const all = out.join('')
    expect(all).not.toMatch(/AAAsegredo|BBBsegredo/)
    expect(all).toContain('segue')
  })

  it('redactSecrets é linear em texto longo sem espaços', async () => {
    const t0 = Date.now()
    redactSecrets('x'.repeat(400_000))
    expect(Date.now() - t0).toBeLessThan(2_000)
  })

  it('chave privada com linha em branco não é cortada no meio', async () => {
    const { createParagraphRedactor } = await import('../shared/redact')
    const out: string[] = []
    const stream = createParagraphRedactor((text) => out.push(text))
    stream.push('Antes.\n\n-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\n\n')
    stream.push('MIIEsegredoBASE64\n\nmaisSegredo\n')
    stream.push('-----END RSA PRIVATE KEY-----\n\nDepois.')
    stream.flush()
    const all = out.join('')
    expect(all).toContain('Antes.')
    expect(all).toContain('Depois.')
    expect(all).not.toContain('MIIEsegredoBASE64')
    expect(all).not.toContain('maisSegredo')
  })

  it('chave truncada (sem END) no fim do turno não aparece', async () => {
    const { createParagraphRedactor } = await import('../shared/redact')
    const out: string[] = []
    const stream = createParagraphRedactor((text) => out.push(text))
    stream.push('Texto.\n\n-----BEGIN PRIVATE KEY-----\nMIIEsegredoTRUNCADO0123456789\n')
    stream.flush()
    expect(out.join('')).toContain('Texto.')
    expect(out.join('')).not.toContain('MIIEsegredoTRUNCADO')
  })

  it('metade final de uma chave (END sem BEGIN) também é redigida', () => {
    const out = redactSecrets('ok\n\nQUJDREVGR0hJSktMTU5PUFFSU1RVVldY\nWVphYmNkZWZnaGlqa2xtbm9wcXJzdHV2\n-----END PRIVATE KEY-----\nfim')
    expect(out).not.toMatch(/QUJDREVGR0hJSktM|WVphYmNkZWZnaGlq/)
    expect(out).toContain('ok')
    expect(out).toContain('fim')
  })

  it('credencial em URL colada a dígito ou ponto continua redigida', () => {
    for (const text of ['1.https://user:senha123@host', 'v2.postgres://u:senhaXYZ@h/db', '-ftp://a:segredo99@b']) {
      expect(redactSecrets(text)).not.toMatch(/senha123|senhaXYZ|segredo99/)
    }
  })

  it('cauda curta de chave antes de um END sem BEGIN some com o parágrafo', () => {
    const out = redactSecrets('Antes.\n\nAAAA\n-----END PRIVATE KEY-----\n\nDepois.')
    expect(out).not.toContain('AAAA')
    expect(out).toContain('Antes.')
    expect(out).toContain('Depois.')
  })

  it('muitos pedaços pequenos sem linha em branco não ficam quadráticos', async () => {
    const { createParagraphRedactor } = await import('../shared/redact')
    const out: string[] = []
    const stream = createParagraphRedactor((text) => out.push(text))
    const t0 = Date.now()
    for (let i = 0; i < 20_000; i++) stream.push('palavra ')
    stream.flush()
    expect(Date.now() - t0).toBeLessThan(2_000)
    expect(out.join('').length).toBe(160_000)
  })

  it('credencial em URL de esquema longo também é redigida', () => {
    const out = redactSecrets(`${'a'.repeat(60)}+custom://usuario:senhaLonga42@host/x`)
    expect(out).not.toContain('senhaLonga42')
    expect(out).toContain('://[redacted]host/x')
  })

  it('frase que só menciona o cabeçalho de chave não apaga o resto da resposta', () => {
    const text = 'Um arquivo PEM começa com -----BEGIN PRIVATE KEY----- e termina com o rodapé.\n\nO resto continua aqui.'
    expect(redactSecrets(text)).toContain('O resto continua aqui.')
  })

  it('não corta entre o que anuncia uma credencial e o valor dela', async () => {
    const { createParagraphRedactor } = await import('../shared/redact')
    for (const lead of ['Bearer', 'api_key:', 'token =']) {
      const out: string[] = []
      const stream = createParagraphRedactor((text) => out.push(text))
      stream.push(`Exemplo.\n\n${lead}\n\n`)
      stream.push('abcdefghijklmnopqrst1234\n\nfim')
      stream.flush()
      expect(out.join('')).not.toContain('abcdefghijklmnopqrst1234')
    }
  })
})
