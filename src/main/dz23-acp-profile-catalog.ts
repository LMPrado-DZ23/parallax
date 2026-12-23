import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { CLI_DISCOVERY_CATALOG } from '../shared/cli-discovery-catalog.mjs'

const MAX_PROFILES = 64
const MAX_BYTES = 256 * 1024
const MAX_NODES = 2048
const MAX_DEPTH = 16
const MAX_CLONE_BYTES = 256 * 1024
const FORBIDDEN_KEY = /(?:auth|credential|password|secret|token|api.?key)/i
const FORBIDDEN_VALUE = /(?:--(?:api[-_]?key|auth(?:entication)?|credential|password|secret|token)(?:=|$)|\bbearer\s+[a-z0-9._~+/-]+=*)/i
const SENSITIVE_ARGUMENT = /^--?(?:api[-_]?key|auth(?:entication)?|credential|password|secret|token|key)(?:=|$)/i
const KEYS = new Set(['id','version','executableSha256','dockerSha256','command','args','env','isolation','verified','image','executable','agentWorkspace','dockerEndpoint','cliAdapter'])
const REQUIRED_KEYS = [...KEYS].filter(key => key !== 'cliAdapter')
const CLI_ADAPTER_KEYS = new Set(['catalogId','version','binaryPath','binarySha256','attestation'])
const CLI_CATALOG_IDS = new Set(CLI_DISCOVERY_CATALOG
  .filter(entry => entry.category === 'official' || entry.category === 'multi-provider' || entry.category === 'local-runtime')
  .map(entry => entry.id))
const CLI_ATTESTATION = 'operator/packager-declared'
type Profile = Record<string, any>
export type AcpProfileDto = { id: string; version: string; image: string; executable: string; cliAdapter?: { catalogId: string; version: string } }
export type AcpProfileReview = { id:string; version:string; image:string; executable:string; command:string; dockerEndpoint:string; args:string[]; cliAdapter?: {catalogId:string;version:string;binaryPath:string;binarySha256:string;attestation:string} }

function clone(value: unknown, seen = new Set<object>(), budget={nodes:0,bytes:0}, depth=0): any {
  if (++budget.nodes>MAX_NODES || depth>MAX_DEPTH) throw Error('profile complexity limit exceeded')
  if (typeof value === 'string') { budget.bytes+=Buffer.byteLength(value); if(budget.bytes>MAX_CLONE_BYTES)throw Error('profile byte limit exceeded'); if (FORBIDDEN_VALUE.test(value)) throw Error('credential-like profile data forbidden'); return value }
  if (value === null || typeof value === 'boolean') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (!value || typeof value !== 'object' || seen.has(value)) throw Error('profile must be acyclic plain JSON data')
  seen.add(value)
  let out: any
  if (Array.isArray(value)) {
    if (value.length>MAX_NODES || Reflect.ownKeys(value).some(k => typeof k !== 'string' || (k !== 'length' && !/^(0|[1-9]\d*)$/.test(k)))) throw Error('invalid profile array')
    out = []; for(let i=0;i<value.length;i++){const d=Object.getOwnPropertyDescriptor(value,String(i));if(!d||!('value'in d))throw Error('sparse or accessor array');out.push(clone(d.value,seen,budget,depth+1))}
  } else {
    const proto=Object.getPrototypeOf(value); if(proto!==Object.prototype && proto!==null) throw Error('profile must be plain object')
    out=Object.create(null); for(const k of Reflect.ownKeys(value)){ if(typeof k!=='string'||FORBIDDEN_KEY.test(k)||['__proto__','constructor','prototype'].includes(k)) throw Error('forbidden profile key'); budget.bytes+=Buffer.byteLength(k); if(budget.bytes>MAX_CLONE_BYTES)throw Error('profile byte limit exceeded'); const d=Object.getOwnPropertyDescriptor(value,k); if(!d||!('value'in d)) throw Error('profile accessors forbidden'); out[k]=clone(d.value,seen,budget,depth+1) }
  }
  seen.delete(value); return out
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (descriptor && 'value' in descriptor) freezeDeep(descriptor.value)
    }
    Object.freeze(value)
  }
  return value
}

function validate(p: Profile) {
  const argsAreSafe = Array.isArray(p?.args) && p.args.every((value:unknown,index:number) => typeof value==='string'
    && !SENSITIVE_ARGUMENT.test(value) && !/(?:authorization|x-api-key|cookie)\s*[:=]/i.test(value)
    && !FORBIDDEN_VALUE.test(value) && !(index>0 && SENSITIVE_ARGUMENT.test(p.args[index-1])))
  const cliAdapter = p?.cliAdapter
  const cliAdapterValid = cliAdapter === undefined || Boolean(cliAdapter && typeof cliAdapter === 'object' && !Array.isArray(cliAdapter)
    && (Object.getPrototypeOf(cliAdapter) === Object.prototype || Object.getPrototypeOf(cliAdapter) === null) && Object.keys(cliAdapter).length === CLI_ADAPTER_KEYS.size
    && Object.keys(cliAdapter).every(key => CLI_ADAPTER_KEYS.has(key))
    && typeof cliAdapter.catalogId === 'string' && CLI_CATALOG_IDS.has(cliAdapter.catalogId)
    && typeof cliAdapter.version === 'string' && /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,127}$/.test(cliAdapter.version)
    && typeof cliAdapter.binaryPath === 'string' && /^\/(?!.*(?:^|\/)\.\.?(?:\/|$))(?!.*\/\/)[^\0]+$/.test(cliAdapter.binaryPath) && !cliAdapter.binaryPath.endsWith('/')
    && typeof cliAdapter.binarySha256 === 'string' && /^[a-f0-9]{64}$/i.test(cliAdapter.binarySha256)
    && cliAdapter.attestation === CLI_ATTESTATION)
  if (!p || Array.isArray(p) || Object.keys(p).some(k=>!KEYS.has(k)) || REQUIRED_KEYS.some(key => !Object.hasOwn(p, key)) ||
      Object.keys(p).length !== REQUIRED_KEYS.length + (cliAdapter === undefined ? 0 : 1) || !cliAdapterValid ||
      typeof p.id!=='string' || !/^parallax-acp-[a-f0-9]{32}$/.test(p.id) || typeof p.version!=='string' || !p.version.trim() || Buffer.byteLength(p.version)>128 ||
      !/^[a-f0-9]{64}$/i.test(p.executableSha256) || !/^[a-f0-9]{64}$/i.test(p.dockerSha256) ||
      typeof p.command!=='string' || !/^(?:[A-Za-z]:\\|\/)/.test(p.command) || p.command.includes('\0') || p.command.length>4096 ||
      typeof p.dockerEndpoint!=='string' || !/^(?:unix:\/\/|npipe:\/\/)/i.test(p.dockerEndpoint) || p.dockerEndpoint.length>2048 ||
      !Array.isArray(p.args) || p.args.length>256 || !argsAreSafe || p.args.some((x:any)=>typeof x!=='string'||x.includes('\0')||Buffer.byteLength(x)>8192) ||
      !p.env || Array.isArray(p.env) || Object.keys(p.env).length!==0 || p.verified!==true ||
      !p.isolation || Object.keys(p.isolation).length!==2 || p.isolation.filesystem!=='read_only' || p.isolation.network!=='restricted' ||
      typeof p.image!=='string' || p.image.length>512 || !( /^[a-z0-9][a-z0-9._/:@-]*@sha256:[a-f0-9]{64}$/i.test(p.image) || /^sha256:[a-f0-9]{64}$/i.test(p.image)) ||
      typeof p.executable!=='string' || p.executable.length>4096 || !/^\/(?!.*(?:^|\/)\.\.?(?:\/|$))(?!.*\/\/)[^\0]+$/.test(p.executable) || p.executable.endsWith('/') || p.agentWorkspace!=='/workspace') throw Error('ACP profile violates adapter contract')
  if (cliAdapter && (cliAdapter.binaryPath!==p.executable || cliAdapter.binarySha256.toLowerCase()!==p.executableSha256.toLowerCase())) throw Error('declared CLI must be the exact verified ACP executable')
}

export class Dz23AcpProfileCatalog {
  private queue: Promise<unknown> = Promise.resolve()
  private profiles: Profile[] = []
  private loaded = false
  constructor(private readonly file: string, private readonly verifyProfile: (profile: Readonly<Profile>)=>Promise<boolean>|boolean, private readonly makeId=()=>`parallax-acp-${randomUUID().replaceAll('-','')}`) {}
  private exclusive<T>(fn:()=>Promise<T>):Promise<T>{ const next=this.queue.then(fn); this.queue=next.catch(()=>{}); return next }
  private async load(){ if(this.loaded)return; let raw:Buffer; try{raw=await readFile(this.file)}catch(e:any){if(e?.code==='ENOENT'){this.loaded=true;return}throw e}
    if(raw.byteLength>MAX_BYTES)throw Error('ACP catalog exceeds size limit'); let parsed:any; try{parsed=JSON.parse(raw.toString('utf8'))}catch{throw Error('ACP catalog is corrupt; preserved without overwrite')}
    if(!parsed||Object.getPrototypeOf(parsed)!==Object.prototype||parsed.version!==1||!Array.isArray(parsed.profiles)||parsed.profiles.length>MAX_PROFILES)throw Error('ACP catalog invalid; preserved without overwrite')
    const items=parsed.profiles.map((x:unknown)=>{const p=clone(x);p.verified=true;validate(p);p.verified=false;return p}); if(new Set(items.map((p:Profile)=>p.id)).size!==items.length)throw Error('duplicate ACP profile IDs'); this.profiles=items;this.loaded=true
  }
  private async save(items:Profile[]){ const bytes=Buffer.from(JSON.stringify({version:1,profiles:items.map(p=>({...p,verified:false}))})); if(bytes.byteLength>MAX_BYTES)throw Error('ACP catalog exceeds size limit'); await mkdir(dirname(this.file),{recursive:true}); const temp=join(dirname(this.file),`.${randomUUID()}.tmp`); try{await writeFile(temp,bytes,{flag:'wx',mode:0o600});await rename(temp,this.file)}finally{await rm(temp,{force:true})} }
  private dto(p:Profile):AcpProfileDto{return {id:p.id,version:p.version,image:p.image,executable:p.executable,
    ...(p.cliAdapter ? {cliAdapter:{catalogId:p.cliAdapter.catalogId,version:p.cliAdapter.version}} : {})}}
  async add(candidate:unknown,authorize:(review:Readonly<AcpProfileReview>)=>Promise<boolean>):Promise<AcpProfileDto>{return this.exclusive(async()=>{await this.load();if(this.profiles.length>=MAX_PROFILES)throw Error('ACP profile limit reached');if(typeof authorize!=='function')throw Error('explicit owner authorization is required');const p=clone(candidate);if(!p||typeof p!=='object'||Array.isArray(p))throw Error('invalid profile');p.id=this.makeId();p.verified=false;validate({...p,verified:true});const snapshot=freezeDeep(p);const review=freezeDeep({id:snapshot.id,version:snapshot.version,image:snapshot.image,executable:snapshot.executable,command:snapshot.command,dockerEndpoint:snapshot.dockerEndpoint,args:[...snapshot.args],...(snapshot.cliAdapter ? {cliAdapter:{catalogId:snapshot.cliAdapter.catalogId,version:snapshot.cliAdapter.version,binaryPath:snapshot.cliAdapter.binaryPath,binarySha256:snapshot.cliAdapter.binarySha256,attestation:snapshot.cliAdapter.attestation}} : {})});const snapshotJson=JSON.stringify(snapshot);if(await authorize(review)!==true)throw Error('ACP profile enrollment cancelled');if(JSON.stringify(snapshot)!==snapshotJson)throw Error('ACP profile changed after authorization');const verificationInput=clone({...snapshot,verified:true});if(await this.verifyProfile(verificationInput)!==true)throw Error('ACP profile verification failed');if(JSON.stringify(snapshot)!==snapshotJson)throw Error('ACP profile changed during verification');const stored={...snapshot,verified:false};const items=[...this.profiles,stored];await this.save(items);this.profiles=items;return this.dto(stored)})}
  async list():Promise<AcpProfileDto[]>{return this.exclusive(async()=>{await this.load();return this.profiles.map(p=>this.dto(p))})}
  async resolve(id:string):Promise<Profile>{return this.exclusive(async()=>{await this.load();const p=this.profiles.find(x=>x.id===id);if(!p)throw Error('ACP profile revoked or not found');const candidate=clone(p);candidate.verified=true;validate(candidate);if(await this.verifyProfile(candidate)!==true)throw Error('ACP profile verification failed');return Object.freeze(candidate)})}
  async remove(id:string):Promise<boolean>{return this.exclusive(async()=>{await this.load();const items=this.profiles.filter(p=>p.id!==id);if(items.length===this.profiles.length)return false;await this.save(items);this.profiles=items;return true})}
}
