import { validateDz23ProviderVerificationRequest, dz23ProviderVerificationConsent } from './dz23-provider-verification-consent'

const REQUEST_ID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const TARGET=/^([a-z0-9][a-z0-9_-]{0,39}):([^\s,\0\r\n]{1,200})$/i

export interface Dz23McpModelVerificationInput {
  request_id:string
  target:string
  confirm_billable:true
  base_url:string
  auth_source:'key'|'oauth'
  input_price_per_million_usd:number
  output_price_per_million_usd:number
  timeout_ms?:number
  max_output_tokens?:number
}

export interface ValidatedDz23McpModelVerification {
  requestId:string
  providerId:string
  model:string
  baseURL:string
  authSource:'key'|'oauth'
  inputPricePerMillionUsd:number
  outputPricePerMillionUsd:number
  timeoutMs:number
  maxOutputTokens:number
}

export function validateDz23McpModelVerification(value:unknown):ValidatedDz23McpModelVerification {
  if(!value||typeof value!=='object'||Array.isArray(value)) throw new TypeError('Model verification request is invalid')
  const input=value as Record<string,unknown>
  const allowed=new Set(['request_id','target','confirm_billable','base_url','auth_source','input_price_per_million_usd','output_price_per_million_usd','timeout_ms','max_output_tokens'])
  if(Object.keys(input).some(key=>!allowed.has(key))||typeof input.request_id!=='string'||!REQUEST_ID.test(input.request_id)
      ||input.confirm_billable!==true||typeof input.target!=='string') throw new TypeError('Model verification requires a request id, exact target and billable acknowledgement')
  const match=TARGET.exec(input.target)
  if(!match) throw new TypeError('Model verification requires an explicit provider:model target')
  if(input.auth_source!=='key'&&input.auth_source!=='oauth') throw new TypeError('Model verification requires an explicit API key or OAuth credential source')
  for(const value of [input.input_price_per_million_usd,input.output_price_per_million_usd]) {
    if(typeof value!=='number'||!Number.isFinite(value)||value<=0||value>1_000_000) throw new TypeError('Model verification requires positive, finite per-model rates')
  }
  const timeoutMs=input.timeout_ms??15_000
  const maxOutputTokens=input.max_output_tokens??128
  if(!Number.isSafeInteger(timeoutMs)||Number(timeoutMs)<1_000||Number(timeoutMs)>60_000
      ||!Number.isSafeInteger(maxOutputTokens)||Number(maxOutputTokens)<1||Number(maxOutputTokens)>512) {
    throw new TypeError('Model verification timeout or output cap is invalid')
  }
  const validated=validateDz23ProviderVerificationRequest({providerId:match[1],model:match[2],baseURL:input.base_url,
    inputPricePerMillionUsd:input.input_price_per_million_usd,outputPricePerMillionUsd:input.output_price_per_million_usd})
  return {requestId:input.request_id,providerId:validated.providerId,model:validated.model,baseURL:validated.baseURL,
    authSource:input.auth_source,inputPricePerMillionUsd:validated.inputPricePerMillionUsd,
    outputPricePerMillionUsd:validated.outputPricePerMillionUsd,timeoutMs:Number(timeoutMs),maxOutputTokens:Number(maxOutputTokens)}
}

export async function runDz23McpModelVerification<T extends object>(value:unknown,
  showConsent:(disclosure:{message:string;detail:string})=>Promise<boolean>,
  execute:(request:ValidatedDz23McpModelVerification,signal?:AbortSignal)=>Promise<T>,signal?:AbortSignal):Promise<{status:'cancelled'}|{status:'verified';result:T}> {
  const request=validateDz23McpModelVerification(value)
  signal?.throwIfAborted()
  const base=validateDz23ProviderVerificationRequest({providerId:request.providerId,model:request.model,baseURL:request.baseURL,
    inputPricePerMillionUsd:request.inputPricePerMillionUsd,outputPricePerMillionUsd:request.outputPricePerMillionUsd})
  const disclosure=dz23ProviderVerificationConsent(base,request.maxOutputTokens)
  disclosure.detail += `\nFonte de credencial solicitada: ${request.authSource === 'oauth' ? 'OAuth conectado' : 'chave de API'}.\nTimeout: ${request.timeoutMs} ms.\nID da solicitação: ${request.requestId}.`
  if(!await showConsent(disclosure)) return {status:'cancelled'}
  signal?.throwIfAborted()
  return {status:'verified',result:await execute(request,signal)}
}
