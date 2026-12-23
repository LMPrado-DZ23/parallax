import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {describe,it,expect,vi} from 'vitest'
import {Dz23AcpProfileCatalog} from './dz23-acp-profile-catalog'

const approve=async()=>true
const valid=():Record<string,any>=>({version:'1',executableSha256:'a'.repeat(64),dockerSha256:'b'.repeat(64),command:'C:\\docker.exe',args:[],env:{},isolation:{filesystem:'read_only',network:'restricted'},verified:true,image:'sha256:'+'c'.repeat(64),executable:'/agent',agentWorkspace:'/workspace',dockerEndpoint:'npipe://./pipe/docker_engine'})

describe('Dz23AcpProfileCatalog',()=>{
  it('requires owner consent, persists no trusted flag and re-verifies on resolve',async()=>{
    const d=await mkdtemp(join(tmpdir(),'acp-cat-'))
    try {
      let verified=0
      const catalog=new Dz23AcpProfileCatalog(join(d,'catalog.json'),()=>{verified++;return true},()=>`parallax-acp-${'1'.repeat(32)}`)
      await expect(catalog.add(valid(),async()=>false)).rejects.toThrow(/cancelled/i)
      expect(verified).toBe(0)
      const dto=await catalog.add(valid(),approve)
      expect(dto).toEqual({id:`parallax-acp-${'1'.repeat(32)}`,version:'1',image:valid().image,executable:'/agent'})
      expect(dto).not.toHaveProperty('args')
      expect((await catalog.list())[0]).not.toHaveProperty('command')
      const stored=JSON.parse(await readFile(join(d,'catalog.json'),'utf8')).profiles[0]
      expect(stored.verified).toBe(false)
      const resolved=await catalog.resolve(dto.id)
      expect(resolved.verified).toBe(true)
      expect(verified).toBe(2)
    } finally { await rm(d,{recursive:true,force:true}) }
  })

  it('preserves a verified CLI declaration across enrollment, persistence and resolution without exposing its binary path in consent',async()=>{
    const d=await mkdtemp(join(tmpdir(),'acp-cat-cli-'))
    try {
      const candidate={...valid(),executable:'/usr/local/bin/claude',cliAdapter:{catalogId:'claude-code',version:'2.1.4',binaryPath:'/usr/local/bin/claude',binarySha256:'a'.repeat(64),attestation:'operator/packager-declared'}}
      let consent:Readonly<Record<string,unknown>>|undefined
      const catalog=new Dz23AcpProfileCatalog(join(d,'catalog.json'),profile=>(profile as Record<string,any>).cliAdapter?.catalogId==='claude-code',()=>`parallax-acp-${'4'.repeat(32)}`)
      const dto=await catalog.add(candidate,async review=>{consent=review;return true})
      expect(consent?.cliAdapter).toEqual(candidate.cliAdapter)
      expect(dto.cliAdapter).toEqual({catalogId:'claude-code',version:'2.1.4'})
      expect(dto.cliAdapter).not.toHaveProperty('binaryPath')
      expect(dto.cliAdapter).not.toHaveProperty('binarySha256')
      expect((await catalog.resolve(dto.id)).cliAdapter).toEqual(candidate.cliAdapter)
      const stored=JSON.parse(await readFile(join(d,'catalog.json'),'utf8')).profiles[0]
      expect(stored.cliAdapter).toEqual(candidate.cliAdapter)
    } finally { await rm(d,{recursive:true,force:true}) }
  })

  it('rejects unsupported, malformed or credential-like CLI declarations before verification',async()=>{
    const d=await mkdtemp(join(tmpdir(),'acp-cat-cli-invalid-'))
    try {
      const verify=vi.fn(()=>true)
      const catalog=new Dz23AcpProfileCatalog(join(d,'catalog.json'),verify)
      const adapter={catalogId:'claude-code',version:'2.1.4',binaryPath:'/usr/local/bin/claude',binarySha256:'a'.repeat(64),attestation:'operator/packager-declared'}
      for(const cliAdapter of [{...adapter,catalogId:'github-cli'},{...adapter,binaryPath:'/usr/local/bin/../claude'},{...adapter,binarySha256:'bad'}, {...adapter,attestation:'vendor-verified'}, {...adapter,token:'secret'}]) {
        await expect(catalog.add({...valid(),cliAdapter},approve)).rejects.toThrow()
      }
      await expect(catalog.add({...valid(),cliAdapter:adapter},approve)).rejects.toThrow(/exact verified ACP executable/)
      expect(verify).not.toHaveBeenCalled()
      await expect(readFile(join(d,'catalog.json'))).rejects.toThrow()
    } finally { await rm(d,{recursive:true,force:true}) }
  })

  it('binds owner consent and image verification to the same immutable snapshot',async()=>{
    const d=await mkdtemp(join(tmpdir(),'acp-cat-'))
    try {
      const candidate=valid();candidate.args=['--mode','stdio']
      let consented:Readonly<Record<string,unknown>>|undefined
      let verified:Record<string,unknown>|undefined
      const catalog=new Dz23AcpProfileCatalog(join(d,'catalog.json'),profile=>{verified=profile as Record<string,unknown>;return true},()=>`parallax-acp-${'3'.repeat(32)}`)
      await catalog.add(candidate,async review=>{
        consented=review
        expect(Object.isFrozen(review)).toBe(true)
        expect(Object.isFrozen(review.args)).toBe(true)
        expect(()=>{(review.args as string[]).push('--network=host')}).toThrow()
        return true
      })
      expect(verified?.image).toBe(consented?.image)
      expect(verified?.command).toBe(consented?.command)
      expect(verified?.args).toEqual(consented?.args)
      expect(candidate.args).toEqual(['--mode','stdio'])
    } finally { await rm(d,{recursive:true,force:true}) }
  })

  it('rejects credentials, extra fields and non-plain values without persisting',async()=>{
    const d=await mkdtemp(join(tmpdir(),'acp-cat-'))
    try {
      const catalog=new Dz23AcpProfileCatalog(join(d,'catalog.json'),approve)
      await expect(catalog.add({...valid(),args:['--api-key=x']},approve)).rejects.toThrow()
      await expect(catalog.add({...valid(),extra:1},approve)).rejects.toThrow()
      const getter=valid()
      Object.defineProperty(getter,'args',{get(){throw new Error('must not execute')}})
      await expect(catalog.add(getter,approve)).rejects.toThrow(/accessors/i)
      await expect(readFile(join(d,'catalog.json'))).rejects.toThrow()
    } finally { await rm(d,{recursive:true,force:true}) }
  })

  it('bounds huge arrays, nesting, node count and bytes before verification',async()=>{
    const d=await mkdtemp(join(tmpdir(),'acp-cat-'))
    try {
      const verifier=vi.fn(()=>true)
      const catalog=new Dz23AcpProfileCatalog(join(d,'catalog.json'),verifier)
      const huge=valid();huge.args=[];huge.args.length=1_000_000
      await expect(catalog.add(huge,approve)).rejects.toThrow(/limit|invalid/i)
      const deep=valid();let cursor:any=deep
      for(let i=0;i<20;i++){cursor.nested={};cursor=cursor.nested}
      await expect(catalog.add(deep,approve)).rejects.toThrow(/limit/i)
      const many=valid();many.args=Array.from({length:3_000},()=> 'x')
      await expect(catalog.add(many,approve)).rejects.toThrow(/limit|invalid/i)
      const large=valid();large.version='v'.repeat(300_000)
      await expect(catalog.add(large,approve)).rejects.toThrow(/limit/i)
      expect(verifier).not.toHaveBeenCalled()
    } finally { await rm(d,{recursive:true,force:true}) }
  })

  it('rejects prototype-mutating keys parsed from JSON',async()=>{
    const d=await mkdtemp(join(tmpdir(),'acp-cat-'))
    try {
      const catalog=new Dz23AcpProfileCatalog(join(d,'catalog.json'),approve)
      for(const key of ['__proto__','constructor','prototype']) {
        const input=Object.assign(JSON.parse(`{"${key}":{}}`),valid())
        await expect(catalog.add(input,approve)).rejects.toThrow(/forbidden/i)
      }
      await expect(readFile(join(d,'catalog.json'))).rejects.toThrow()
    } finally { await rm(d,{recursive:true,force:true}) }
  })

  it('fails closed on corruption and preserves original contents',async()=>{
    const d=await mkdtemp(join(tmpdir(),'acp-cat-'))
    try {
      const file=join(d,'catalog.json')
      await import('node:fs/promises').then(fs=>fs.writeFile(file,'broken'))
      const catalog=new Dz23AcpProfileCatalog(file,approve)
      await expect(catalog.list()).rejects.toThrow()
      expect(await readFile(file,'utf8')).toBe('broken')
    } finally { await rm(d,{recursive:true,force:true}) }
  })

  it('serializes concurrent adds and revokes on-disk and in-memory access',async()=>{
    const d=await mkdtemp(join(tmpdir(),'acp-cat-'))
    try {
      let nextId=0
      const catalog=new Dz23AcpProfileCatalog(join(d,'catalog.json'),approve,()=>`parallax-acp-${(++nextId).toString(16).padStart(32,'0')}`)
      const profiles=await Promise.all([catalog.add(valid(),approve),catalog.add(valid(),approve),catalog.add(valid(),approve)])
      expect(new Set(profiles.map(profile=>profile.id)).size).toBe(3)
      expect(await catalog.list()).toHaveLength(3)
      await expect(catalog.remove(profiles[0].id)).resolves.toBe(true)
      await expect(catalog.resolve(profiles[0].id)).rejects.toThrow(/revoked/i)
    } finally { await rm(d,{recursive:true,force:true}) }
  })

  it('rejects a profile when verification fails at enrollment or execution time',async()=>{
    const d=await mkdtemp(join(tmpdir(),'acp-cat-'))
    try {
      let trusted=true
      const catalog=new Dz23AcpProfileCatalog(join(d,'catalog.json'),()=>trusted,()=>`parallax-acp-${'2'.repeat(32)}`)
      const profile=await catalog.add(valid(),approve)
      trusted=false
      await expect(catalog.resolve(profile.id)).rejects.toThrow(/verification failed/i)
    } finally { await rm(d,{recursive:true,force:true}) }
  })
})
