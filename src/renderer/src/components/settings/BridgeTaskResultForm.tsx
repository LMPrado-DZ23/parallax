import {useState,type FormEvent} from 'react'
import {Button,inputClass} from '../ui'
import {saveBridgeTaskResult} from './bridge-task-result'

export function BridgeTaskResultForm({enabled,call,onSaved}:{enabled:boolean;call:(method:'results_save',...args:unknown[])=>Promise<unknown>;onSaved:()=>void}) {
  const [jobId,setJobId]=useState('')
  const [agent,setAgent]=useState('')
  const [content,setContent]=useState('')
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState<string|null>(null)
  const [error,setError]=useState<string|null>(null)
  if(!enabled) return null
  async function submit(event:FormEvent) {
    event.preventDefault()
    if(busy) return
    setBusy(true);setNotice(null);setError(null)
    try {
      const result=await saveBridgeTaskResult(call,enabled,jobId,agent,content)
      if(result==='cancelled') setNotice('Armazenamento cancelado.')
      else {setContent('');setNotice('Resultado guardado mediante confirmação.');onSaved()}
    } catch(cause) {setError(cause instanceof Error?cause.message:'Falha ao guardar resultado.')}
    finally {setBusy(false)}
  }
  return <form onSubmit={event=>void submit(event)} className="space-y-2 border-t border-line pt-3">
    <h4 className="text-sm font-medium">Guardar resultado de tarefa</h4>
    <p className="text-xs text-muted">O conteúdo será enviado ao armazenamento local somente após confirmação do sistema.</p>
    <label className="block space-y-1 text-xs">ID da tarefa<input className={inputClass} required maxLength={120} pattern="[a-zA-Z0-9_-]+" value={jobId} onChange={event=>setJobId(event.target.value)} /></label>
    <label className="block space-y-1 text-xs">Agente<input className={inputClass} required maxLength={60} value={agent} onChange={event=>setAgent(event.target.value)} /></label>
    <label className="block space-y-1 text-xs">Resultado<textarea className={inputClass} required rows={4} maxLength={262144} value={content} onChange={event=>setContent(event.target.value)} /></label>
    <Button type="submit" variant="secondary" disabled={busy||!jobId||!agent.trim()||!content.trim()}>{busy?'Aguardando confirmação…':'Revisar e guardar resultado'}</Button>
    {notice&&<p role="status" className="text-xs text-muted">{notice}</p>}
    {error&&<p role="alert" className="text-xs text-danger">{error}</p>}
  </form>
}
