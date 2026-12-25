import {constants,closeSync,fstatSync,fsyncSync,linkSync,lstatSync,mkdirSync,openSync,opendirSync,readSync,renameSync,unlinkSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import type {DesktopTargetActionInput} from './dz23-mcp-desktop-target'

export type DesktopReceipt=DesktopTargetActionInput & {version:1;state:'pending'|'connected'|'disconnected'}
export interface DesktopReceiptStore {
  list():DesktopReceipt[]
  begin(input:DesktopTargetActionInput):void
  finish(input:DesktopTargetActionInput,state:'connected'|'disconnected'):void
  canReconcile(input:DesktopTargetActionInput):boolean
  reconcile(input:DesktopTargetActionInput,state:'connected'|'disconnected'):void
  release(input:DesktopTargetActionInput):void
}

const activeWrites=new Set<string>()
const MAX_RECORD_BYTES=1024
const MAX_LOCK_BYTES=256
const MAX_RECEIPTS=4096
// Up to three destinations can reserve concurrently before observing the cap.
const MAX_DIRECTORY_ENTRIES=MAX_RECEIPTS+32

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
function validate(value:unknown,id:string):DesktopReceipt {
  if (!value||typeof value!=='object'||Array.isArray(value)) throw new Error('Invalid desktop receipt journal')
  const r=value as DesktopReceipt
  if (r.version!==1||r.request_id!==id||!UUID.test(id)||!['claude_code','claude_desktop','codex'].includes(r.target_id)||
    !['connect','disconnect'].includes(r.action)||!['pending','connected','disconnected'].includes(r.state)||
    (r.state==='connected'&&r.action!=='connect')||(r.state==='disconnected'&&r.action!=='disconnect')||
    Object.keys(r).sort().join(',')!=='action,request_id,state,target_id,version') throw new Error('Invalid desktop receipt journal')
  return r
}

/** Local main-process journal. Corruption and I/O failures block dispatch. */
export function createDesktopReceiptStore(directory:string):DesktopReceiptStore {
  function ensure(){mkdirSync(directory,{recursive:true,mode:0o700})}
  function path(id:string){if(!UUID.test(id)) throw new Error('Invalid desktop receipt ID');return join(directory,`${id}.json`)}
  function lock(target:DesktopTargetActionInput['target_id']){return join(directory,`${target}.lock`)}
  function readJson(file:string,maxBytes:number):unknown {
    if(!lstatSync(file).isFile()) throw new Error('Invalid desktop journal file')
    const fd=openSync(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0))
    try {
      const stat=fstatSync(fd)
      if(!stat.isFile()||stat.size>maxBytes) throw new Error('Desktop journal file exceeds size limit')
      const buffer=Buffer.alloc(maxBytes+1)
      let offset=0
      while(offset<buffer.length) {
        const count=readSync(fd,buffer,offset,buffer.length-offset,null)
        if(!count) break
        offset+=count
      }
      if(offset>maxBytes) throw new Error('Desktop journal file exceeds size limit')
      return JSON.parse(buffer.subarray(0,offset).toString('utf8'))
    } finally {closeSync(fd)}
  }
  function namesInDirectory():string[] {
    const names:string[]=[]
    const dir=opendirSync(directory)
    try {
      let entry
      while((entry=dir.readSync())!==null) {
        if(names.length>=MAX_DIRECTORY_ENTRIES) throw new Error('Desktop journal directory exceeds entry limit')
        names.push(entry.name)
      }
    } finally {dir.closeSync()}
    return names
  }
  function lockOwner(name:string):{id:string;pid:number}{
    const owner=readJson(join(directory,name),MAX_LOCK_BYTES) as {id:string;pid:number}
    if(!owner||!UUID.test(owner.id)||!Number.isSafeInteger(owner.pid)||owner.pid<=0||Object.keys(owner).sort().join(',')!=='id,pid') throw new Error('Invalid desktop receipt lock')
    return owner
  }
  function ownerGone(pid:number):boolean {
    if(pid===process.pid) return false
    try {process.kill(pid,0);return false} catch(error) {return (error as NodeJS.ErrnoException).code==='ESRCH'}
  }
  function publish(file:string,data:unknown,exclusive:boolean){
    const temp=`${file}.${randomUUID()}.tmp`
    let created=false
    try {
      const fd=openSync(temp,'wx',0o600)
      created=true
      try {writeFileSync(fd,JSON.stringify(data),'utf8');fsyncSync(fd)} finally {closeSync(fd)}
      // A hard link publishes a complete file without replacing an existing
      // receipt or lock. Unsupported filesystems fail before dispatch.
      if(exclusive) linkSync(temp,file)
      else {renameSync(temp,file);created=false}
    } finally {
      if(created) {try {unlinkSync(temp)} catch { /* An orphan temp never authorizes dispatch. */ }}
    }
  }
  return {
    list(){ensure();const names=namesInDirectory();const files=names.filter(name=>name.endsWith('.json'))
      if(files.length>MAX_RECEIPTS+2) throw new Error('Desktop journal exceeds receipt limit')
      const records=files.map(name=>{
      const id=name.slice(0,-5)
      return validate(readJson(path(id),MAX_RECORD_BYTES),id)
    });
      for(const name of names.filter(name=>name.endsWith('.lock'))) {
        const owner=lockOwner(name)
        const record=records.find(r=>r.request_id===owner.id&&`${r.target_id}.lock`===name)
        if(record?.state==='pending') continue
        // A dead writer may have stopped before publishing the intent or
        // after publishing the terminal receipt. Neither case can dispatch.
        if(!ownerGone(owner.pid)) throw new Error('Unresolved desktop receipt lock')
        const claim=join(directory,`${name}.recovery`)
        const fd=openSync(claim,'wx',0o600)
        try {
          closeSync(fd)
          const current=lockOwner(name)
          if(current.id!==owner.id||current.pid!==owner.pid||!ownerGone(current.pid)) throw new Error('Desktop receipt lock changed')
          // The directory snapshot may predate the intent publication.
          let latest:DesktopReceipt|undefined
          try {latest=validate(readJson(path(current.id),MAX_RECORD_BYTES),current.id)} catch(error) {
            if((error as NodeJS.ErrnoException).code!=='ENOENT') throw error
          }
          if(latest?.state==='pending') continue
          if(latest&&`${latest.target_id}.lock`!==name) throw new Error('Desktop receipt lock binding mismatch')
          unlinkSync(join(directory,name))
        } finally {unlinkSync(claim)}
      }
      for(const r of records.filter(r=>r.state==='pending')) {
        if(!names.includes(`${r.target_id}.lock`)||lockOwner(`${r.target_id}.lock`).id!==r.request_id) throw new Error('Missing desktop receipt lock')
      }
      return records
    },
    begin(input){ensure();
      if(namesInDirectory().filter(name=>name.endsWith('.json')).length>=MAX_RECEIPTS) throw new Error('Desktop journal receipt capacity exhausted')
      // Exclusive target lock prevents a second process from dispatching the
      // same destination while a previous write is unresolved.
      publish(lock(input.target_id),{id:input.request_id,pid:process.pid},true)
      try {publish(path(input.request_id),{version:1,...input,state:'pending'},true)} catch(error) {
        // No dispatch has begun. Release only the lock created above.
        try {unlinkSync(lock(input.target_id))} catch { /* An orphan lock fails closed. */ }
        throw error
      }
      activeWrites.add(path(input.request_id))
    },
    canReconcile(input){
      const owner=lockOwner(`${input.target_id}.lock`)
      if(owner.id!==input.request_id||activeWrites.has(path(input.request_id))) return false
      if(owner.pid===process.pid) return true
      return ownerGone(owner.pid)
    },
    release(input){activeWrites.delete(path(input.request_id))},
    reconcile(input,state){
      const claim=join(directory,`${input.target_id}.reconcile`)
      const fd=openSync(claim,'wx',0o600)
      try {
        closeSync(fd)
        if(!this.canReconcile(input)) throw new Error('Desktop write is still active')
        this.finish(input,state)
      } finally {unlinkSync(claim)}
    },
    finish(input,state){
      const file=path(input.request_id)
      const old=validate(readJson(file,MAX_RECORD_BYTES),input.request_id)
      if(old.target_id!==input.target_id||old.action!==input.action||old.state!=='pending') throw new Error('Desktop receipt binding mismatch')
      // A leftover temporary file never authorizes a dispatch.
      publish(file,validate({...old,state},input.request_id),false)
      unlinkSync(lock(input.target_id))
    },
  }
}

export async function defaultDesktopReceiptStore():Promise<DesktopReceiptStore> {
  const {app}=await import('electron')
  return createDesktopReceiptStore(join(app.getPath('userData'),'dz23-desktop-target-receipts'))
}
