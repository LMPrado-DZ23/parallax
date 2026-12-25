import { describe, expect, it } from 'vitest'
import { startLocalProviderGateway, startProviderGatewayForMission, startProviderGatewayForMissionTargets, startProviderGatewayForModel } from './dz23-provider-gateway'

const dispatchContext = {schema_version:1,scope:'mission',provider:'demo',model:'demo-model',
  project_id:'parallax-0123456789abcdef0123456789abcdef',mission_id:'mission-demo',reservation_id:'reservation-demo',attempt_id:'attempt-demo',provider_call_id:'call-demo'}

describe('local DZ23 provider gateway', () => {
  it('aborts upstream when the local caller disconnects', async () => {
    let started!: () => void
    let cancelled!: () => void
    const start = new Promise<void>(resolve => { started = resolve })
    const cancellation = new Promise<void>(resolve => { cancelled = resolve })
    const gateway = await startLocalProviderGateway({keys:{keyFor:()=> 'fixture-key'} as never,chatgpt:{} as never,
      allowedOrigins:{demo:['https://provider.example']},allowedPaths:{demo:{GET:[],POST:['/v1/chat/completions']}},
      allowedModels:{demo:['demo-model']},allowedAuth:{demo:{providerId:'demo',header:'authorization',source:'key'}},
      maxCalls:1,authorize:()=>true,fetcher:async (_url, init)=> {
        started()
        return new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => {
          cancelled(); reject(new Error('cancelled'))
        }, {once:true}))
      }})
    const controller = new AbortController()
    const request = fetch(gateway.url,{method:'POST',signal:controller.signal,headers:{authorization:`Bearer ${gateway.token}`},
      body:JSON.stringify({providerId:'demo',url:'https://provider.example/v1/chat/completions',method:'POST',
        headers:{'content-type':'application/json'},body:'{"model":"demo-model"}',
        auth:{providerId:'demo',header:'authorization',source:'key'},dispatchContext})}).catch(() => undefined)
    try {
      await start
      controller.abort()
      await request
      await cancellation
    } finally { controller.abort(); await gateway.close() }
  })
  it('consumes each authorized provider call ID once, including after an upstream failure', async () => {
    let keyReads=0, upstreamCalls=0
    const gateway=await startLocalProviderGateway({keys:{keyFor:()=>{keyReads++;return 'fixture-key'}} as never,chatgpt:{} as never,
      allowedOrigins:{demo:['https://provider.example']},allowedPaths:{demo:{GET:[],POST:['/v1/chat/completions']}},
      allowedModels:{demo:['demo-model']},allowedAuth:{demo:{providerId:'demo',header:'authorization',source:'key'}},
      maxCalls:3,authorize:()=>true,fetcher:async()=>{upstreamCalls++;throw new Error('uncertain transport outcome')}})
    const payload={providerId:'demo',url:'https://provider.example/v1/chat/completions',method:'POST',
      headers:{'content-type':'application/json'},body:'{"model":"demo-model"}',
      auth:{providerId:'demo',header:'authorization',source:'key'},dispatchContext}
    const send=(value:unknown)=>fetch(gateway.url,{method:'POST',headers:{authorization:`Bearer ${gateway.token}`},body:JSON.stringify(value)})
    try {
      expect((await send(payload)).status).toBe(502)
      expect((await send(payload)).status).toBe(409)
      expect((await send({...payload,dispatchContext:{...dispatchContext,attempt_id:'different-attempt'}})).status).toBe(409)
      expect((await send({...payload,dispatchContext:{...dispatchContext,provider_call_id:'new-call'}})).status).toBe(409)
      expect((await send({...payload,dispatchContext:{...dispatchContext,provider_call_id:'new-call',reservation_id:'new-reservation'}})).status).toBe(409)
      expect({keyReads,upstreamCalls}).toEqual({keyReads:1,upstreamCalls:1})
      expect((await send({...payload,dispatchContext:{...dispatchContext,provider_call_id:'new-call',reservation_id:'new-reservation',attempt_id:'new-attempt'}})).status).toBe(502)
      expect({keyReads,upstreamCalls}).toEqual({keyReads:2,upstreamCalls:2})
    } finally {await gateway.close()}
  })

  it('pins OAuth credentials to a connected provider/model mission route without consulting the API-key store', async () => {
    let keyReads = 0, oauthReads = 0, upstreamCalls = 0, upstreamAuth = ''
    const providerId = 'gemini'
    const model = 'fixture-model'
    const baseURL = 'https://generativelanguage.googleapis.com/v1beta/openai'
    const keys = {list: () => [], keyFor: () => { keyReads++; throw new Error('API-key store must not be used') }}
    const oauth = {
      list: () => [{providerId, ready: true, connected: true, needsSignIn: false}],
      credentials: async (id: string, url: URL) => {
        oauthReads++
        expect(id).toBe(providerId)
        expect(url.origin).toBe('https://generativelanguage.googleapis.com')
        return {header: 'authorization', value: 'Bearer fixture-oauth-token'}
      },
    }
    const gateway = await startProviderGatewayForMission({keys: keys as never, chatgpt: {} as never, oauth: oauth as never,
      providerId, model, baseURL, authSource: 'oauth', projectId: dispatchContext.project_id,
      missionId: dispatchContext.mission_id, maxCalls: 1,
      fetcher: async (_url, init) => {
        upstreamCalls++
        upstreamAuth = new Headers(init?.headers).get('authorization') ?? ''
        return new Response('{"ok":true}', {status: 200, headers: {'content-type': 'application/json'}})
      },
    })
    const route = gateway.routes[0]
    const request = {providerId, url: `${baseURL}/chat/completions`, method: 'POST',
      headers: {'content-type': 'application/json'}, body: JSON.stringify({model}), auth: route.auth,
      dispatchContext: {...dispatchContext, provider: providerId, model}}
    try {
      expect(route.auth).toEqual({providerId, header: 'authorization', source: 'oauth'})
      const switched = await fetch(gateway.url, {method: 'POST', headers: {authorization: `Bearer ${gateway.token}`},
        body: JSON.stringify({...request, auth: {...route.auth, source: 'key'}})})
      expect(switched.status).toBe(400)
      expect({keyReads, oauthReads, upstreamCalls}).toEqual({keyReads: 0, oauthReads: 0, upstreamCalls: 0})
      const response = await fetch(gateway.url, {method: 'POST', headers: {authorization: `Bearer ${gateway.token}`},
        body: JSON.stringify(request)})
      expect(response.status).toBe(200)
      expect(upstreamAuth).toBe('Bearer fixture-oauth-token')
      expect({keyReads, oauthReads, upstreamCalls}).toEqual({keyReads: 0, oauthReads: 1, upstreamCalls: 1})
    } finally { await gateway.close() }
  })

  it('routes a Gemini Vertex mission through the ADC connector pinned to aiplatform.googleapis.com', async () => {
    let keyReads = 0, upstreamCalls = 0
    let sentAuthorization = '', sentQuotaProject = ''
    const providerId = 'gemini_vertex'
    const model = 'google/gemini-3.5-flash'
    const baseURL = 'https://aiplatform.googleapis.com/v1/projects/fixture-project-12345/locations/global/endpoints/openapi'
    const keys = {list: () => [], keyFor: () => {keyReads++; throw new Error('API-key store must not be used')}}
    const oauth = {
      list: () => [{providerId, ready: true, connected: true, needsSignIn: false}],
      credentials: async (id: string, url: URL) => {
        expect(id).toBe(providerId)
        expect(url.origin).toBe('https://aiplatform.googleapis.com')
        return {header: 'authorization', value: 'Bearer fixture-adc-access-token', extraHeaders: {'x-goog-user-project': 'fixture-project-12345'}}
      },
    }
    const gateway = await startProviderGatewayForMission({keys: keys as never, chatgpt: {} as never, oauth: oauth as never,
      providerId, model, baseURL, authSource: 'oauth', projectId: dispatchContext.project_id,
      missionId: dispatchContext.mission_id, maxCalls: 1,
      fetcher: async (_url, init) => {
        upstreamCalls++
        const headers = new Headers(init?.headers)
        sentAuthorization = headers.get('authorization') ?? ''
        sentQuotaProject = headers.get('x-goog-user-project') ?? ''
        return new Response('{"choices":[{"message":{"content":"fixture"}}]}', {status: 200, headers: {'content-type': 'application/json'}})
      },
    })
    const route = gateway.routes[0]
    try {
      expect(route.auth).toEqual({providerId, header: 'authorization', source: 'oauth'})
      const response = await fetch(gateway.url, {method: 'POST', headers: {authorization: `Bearer ${gateway.token}`},
        body: JSON.stringify({providerId, url: `${baseURL}/chat/completions`, method: 'POST',
          headers: {'content-type': 'application/json'}, body: JSON.stringify({model}), auth: route.auth,
          dispatchContext: {...dispatchContext, provider: providerId, model}})})
      expect(response.status).toBe(200)
      expect({keyReads, upstreamCalls, sentAuthorization, sentQuotaProject}).toEqual({
        keyReads: 0, upstreamCalls: 1, sentAuthorization: 'Bearer fixture-adc-access-token', sentQuotaProject: 'fixture-project-12345',
      })
    } finally { await gateway.close() }
  })

  it('pins a mission-only provider/model route, validates receipts before credential lookup, and enforces maxCalls', async () => {
    let keyReads=0, fetchCalls=0
    const keys={list:()=>[{providerId:'openai',origin:'https://api.openai.com',encrypted:true}],keyFor:()=>{keyReads++;return 'fixture-key'}}
    const gateway=await startProviderGatewayForMission({keys:keys as never,chatgpt:{} as never,providerId:'openai',model:'gpt-fixture',baseURL:'https://api.openai.com/v1',
      authSource:'key',projectId:dispatchContext.project_id,missionId:dispatchContext.mission_id,maxCalls:1,
      fetcher:async()=>{fetchCalls++;return new Response('{"ok":true}',{status:200,headers:{'content-type':'application/json'}})}})
    const auth={providerId:'openai',header:'authorization',prefix:'Bearer ',source:'key'}
    const payload={providerId:'openai',url:'https://api.openai.com/v1/chat/completions',method:'POST',headers:{'content-type':'application/json'},body:'{"model":"gpt-fixture"}',auth}
    const send=(receipt:unknown, body=payload.body)=>fetch(gateway.url,{method:'POST',headers:{authorization:`Bearer ${gateway.token}`},body:JSON.stringify({...payload,body,dispatchContext:receipt})})
    try {
      expect((await send({...dispatchContext,scope:'system',provider:'openai',model:'gpt-fixture'})).status).toBe(403)
      expect((await send({...dispatchContext,provider:'other'})).status).toBe(403)
      expect((await send({...dispatchContext,model:'other'})).status).toBe(403)
      expect((await send({...dispatchContext,mission_id:''})).status).toBe(403)
      expect((await send({...dispatchContext,project_id:'parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'})).status).toBe(403)
      expect((await send({...dispatchContext,mission_id:'another-mission'})).status).toBe(403)
      expect({keyReads,fetchCalls}).toEqual({keyReads:0,fetchCalls:0})
      expect((await send({...dispatchContext,provider:'openai',model:'gpt-fixture'})).status).toBe(200)
      expect((await send({...dispatchContext,provider:'openai',model:'gpt-fixture'})).status).toBe(403)
      expect({keyReads,fetchCalls}).toEqual({keyReads:1,fetchCalls:1})
    } finally {await gateway.close()}
  })

  it('supports multiple explicitly selected mission targets while binding every call to the same project and mission', async () => {
    let keyReads = 0, upstreamCalls = 0
    const keys = {
      list: () => [
        {providerId:'openai',origin:'https://api.openai.com',encrypted:true},
        {providerId:'anthropic',origin:'https://api.anthropic.com',encrypted:true},
      ],
      keyFor: (providerId:string, url:URL) => {
        keyReads++
        expect(url.origin).toBe(providerId === 'openai' ? 'https://api.openai.com' : 'https://api.anthropic.com')
        return `${providerId}-fixture-key`
      },
    }
    const targets = [
      {providerId:'openai',model:'gpt-executor',baseURL:'https://api.openai.com/v1',authSource:'key' as const},
      {providerId:'anthropic',model:'claude-reviewer',baseURL:'https://api.anthropic.com/v1',authSource:'key' as const},
    ]
    const gateway = await startProviderGatewayForMissionTargets({keys:keys as never,chatgpt:{} as never,
      targets,projectId:dispatchContext.project_id,missionId:dispatchContext.mission_id,maxCalls:2,
      fetcher:async()=>{upstreamCalls++;return new Response('{"ok":true}',{status:200,headers:{'content-type':'application/json'}})}})
    try {
      expect(gateway.routes.map(route => `${route.providerId}:${route.models.join(',')}`)).toEqual([
        'openai:gpt-executor','anthropic:claude-reviewer',
      ])
      const send = (providerId:string, model:string, scope = 'mission', projectId = dispatchContext.project_id, missionId = dispatchContext.mission_id) => {
        const route = gateway.routes.find(item => item.providerId === providerId)!
        const path = providerId === 'anthropic' ? '/v1/messages' : '/v1/chat/completions'
        return fetch(gateway.url,{method:'POST',headers:{authorization:`Bearer ${gateway.token}`},body:JSON.stringify({
          providerId,url:`${new URL(route.baseURL).origin}${path}`,method:'POST',headers:{'content-type':'application/json'},
          body:JSON.stringify({model}),auth:route.auth,
          dispatchContext:{...dispatchContext,scope,project_id:projectId,mission_id:missionId,provider:providerId,model,
            provider_call_id:`call-${providerId}-${model}`,attempt_id:`attempt-${providerId}-${model}`,reservation_id:`reserve-${providerId}-${model}`},
        })})
      }
      const executorResponse = await send('openai','gpt-executor')
      expect(executorResponse.status, await executorResponse.text()).toBe(200)
      expect((await send('anthropic','claude-reviewer')).status).toBe(200)
      expect((await send('anthropic','unapproved-model')).status).toBe(403)
      expect((await send('openai','gpt-executor','system')).status).toBe(403)
      expect((await send('openai','gpt-executor','mission','parallax-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')).status).toBe(403)
      expect((await send('openai','gpt-executor','mission',dispatchContext.project_id,'other-mission')).status).toBe(403)
      expect({keyReads,upstreamCalls}).toEqual({keyReads:2,upstreamCalls:2})
    } finally { await gateway.close() }
  })

  it('rejects duplicate or under-specified multi-target mission gateway configurations', async () => {
    let keyReads = 0
    const keys = {list:() => {keyReads++;return []}}
    const oauth = {list:() => [{providerId:'openai',ready:true,connected:true,needsSignIn:false}]}
    const target = {providerId:'openai',model:'gpt-fixture',baseURL:'https://api.openai.com/v1',authSource:'oauth' as const}
    const base = {keys:keys as never,chatgpt:{} as never,oauth:oauth as never,projectId:dispatchContext.project_id,missionId:dispatchContext.mission_id,maxCalls:2}
    await expect(startProviderGatewayForMissionTargets({...base,targets:[target]})).rejects.toThrow(/2-7/)
    await expect(startProviderGatewayForMissionTargets({...base,targets:[target,target]})).rejects.toThrow(/unique/)
    await expect(startProviderGatewayForMissionTargets({...base,targets:[target,{...target,model:'other',baseURL:'https://other.example/v1'}]})).rejects.toThrow(/one provider/)
    expect(keyReads).toBe(0)
  })

  it('requires trusted composition to choose the mission credential source explicitly', async () => {
    let keyReads = 0
    const keys = {list: () => { keyReads++; return [] }}
    await expect(startProviderGatewayForMission({keys: keys as never, chatgpt: {} as never,
      providerId: 'openai', model: 'gpt-fixture', baseURL: 'https://api.openai.com/v1',
      projectId: dispatchContext.project_id, missionId: dispatchContext.mission_id, maxCalls: 1,
    } as never)).rejects.toThrow('must be selected explicitly by trusted composition')
    expect(keyReads).toBe(0)
  })

  it('creates a one-call, one-model API-key route and authorizes only a correlated system verification receipt', async () => {
    let keyReads=0, upstreamCalls=0, sent=''
    const keys={list:()=>[{providerId:'openai',origin:'https://api.openai.com',encrypted:true}],keyFor:(_id:string,url:URL)=>{keyReads++;expect(url.pathname).toBe('/v1/chat/completions');return 'fixture-api-key'}}
    const gateway=await startProviderGatewayForModel({keys:keys as never,chatgpt:{} as never,providerId:'openai',model:'gpt-fixture',baseURL:'https://api.openai.com/v1',
      fetcher:async(_url,init)=>{upstreamCalls++;sent=new Headers(init?.headers).get('authorization')??'';return new Response('{"choices":[]}',{status:200,headers:{'content-type':'application/json'}})}})
    const auth={providerId:'openai',header:'authorization',prefix:'Bearer ',source:'key'}
    const context={schema_version:1,scope:'system',operation:'verify_model',provider:'openai',model:'gpt-fixture',reservation_id:'reserve-1',attempt_id:'attempt-1',provider_call_id:'call-1'}
    const request={providerId:'openai',url:'https://api.openai.com/v1/chat/completions',method:'POST',headers:{'content-type':'application/json'},body:'{"model":"gpt-fixture"}',auth}
    try {
      expect(gateway.routes).toEqual([{providerId:'openai',origin:'https://api.openai.com',baseURL:'https://api.openai.com/v1',paths:{GET:[],POST:['/v1/chat/completions']},models:['gpt-fixture'],auth}])
      const send=(dispatchContext:unknown)=>fetch(gateway.url,{method:'POST',headers:{authorization:`Bearer ${gateway.token}`},body:JSON.stringify({...request,dispatchContext})})
      expect((await send({...context,operation:'mission_start'})).status).toBe(403)
      expect({keyReads,upstreamCalls}).toEqual({keyReads:0,upstreamCalls:0})
      expect((await send(context)).status).toBe(200)
      expect({keyReads,upstreamCalls,sent}).toEqual({keyReads:1,upstreamCalls:1,sent:'Bearer fixture-api-key'})
      expect((await send(context)).status).toBe(403)
      expect(upstreamCalls).toBe(1)
    } finally {await gateway.close()}
  })

  it('pins the verification route to an explicitly selected ready OAuth account without reading API keys',async()=>{
    let keyReads=0,oauthReads=0,upstreamCalls=0,sent=''
    const oauth={list:()=>[{providerId:'openai',ready:true,connected:true,needsSignIn:false}],credentials:async(_id:string,url:URL)=>{
      oauthReads++;expect(url.origin).toBe('https://api.openai.com');return {header:'authorization',value:'Bearer oauth-fixture-token'}
    }}
    const gateway=await startProviderGatewayForModel({keys:{list:()=>{keyReads++;return []}} as never,chatgpt:{} as never,oauth:oauth as never,
      providerId:'openai',model:'gpt-fixture',baseURL:'https://api.openai.com/v1',authSource:'oauth',fetcher:async(_url,init)=>{
        upstreamCalls++;sent=new Headers(init?.headers).get('authorization')??''
        return new Response('{"choices":[]}',{status:200,headers:{'content-type':'application/json'}})
      }})
    try {
      expect(gateway.routes[0].auth.source).toBe('oauth')
      const request={providerId:'openai',url:'https://api.openai.com/v1/chat/completions',method:'POST',headers:{'content-type':'application/json'},
        body:'{"model":"gpt-fixture"}',auth:gateway.routes[0].auth,dispatchContext:{schema_version:1,scope:'system',operation:'verify_model',
          provider:'openai',model:'gpt-fixture',reservation_id:'reserve-oauth',attempt_id:'attempt-oauth',provider_call_id:'call-oauth'}}
      const response=await fetch(gateway.url,{method:'POST',headers:{authorization:`Bearer ${gateway.token}`},body:JSON.stringify(request)})
      expect(response.status).toBe(200)
      expect({keyReads,oauthReads,upstreamCalls,sent}).toEqual({keyReads:0,oauthReads:1,upstreamCalls:1,sent:'Bearer oauth-fixture-token'})
    } finally {await gateway.close()}
  })

  it.each([
    ['openai','gpt-4o','https://api.openai.com/v1/chat/completions'],
    ['anthropic','claude-sonnet','https://api.anthropic.com/v1/messages'],
  ])('rejects an endpoint URL where a provider base URL is required (%s)', async (providerId, model, baseURL) => {
    const keys={list:()=>[{providerId,origin:new URL(baseURL).origin,encrypted:true}]}
    await expect(startProviderGatewayForModel({keys:keys as never,chatgpt:{} as never,providerId,model,baseURL}))
      .rejects.toThrow(/must not include the chat completion endpoint/)
  })

  it('binds loopback and permits repeated authorized model requests until closed', async () => {
    let calls = 0
    const gateway = await startLocalProviderGateway({
      keys: { keyFor: () => 'secret-test' } as never,
      chatgpt: {} as never,
      allowedOrigins: { demo: ['https://provider.example'] },
      allowedPaths: { demo: {GET: [], POST: ['/v1/chat/completions']} },
      allowedModels: {demo:['demo-model']},
      allowedAuth: {demo:{providerId:'demo',header:'authorization',prefix:'Bearer ',source:'key'}},
      maxCalls: 20, authorize: () => true,
      fetcher: async (_url, init) => { calls++; expect(new Headers(init?.headers).get('authorization')).toBe('Bearer secret-test'); return new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }) },
    })
    try {
      expect(gateway.url).toMatch(/^http:\/\/127\.0\.0\.1:/)
      expect(gateway.routes).toEqual([{providerId:'demo',origin:'https://provider.example',baseURL:'https://provider.example',paths:{GET:[],POST:['/v1/chat/completions']},models:['demo-model'],auth:{providerId:'demo',header:'authorization',prefix:'Bearer ',source:'key'}}])
      const payload = { providerId:'demo', url:'https://provider.example/v1/chat/completions', method:'POST', headers:{'content-type':'application/json'}, body:'{"model":"demo-model"}', dispatchContext, auth:{ providerId:'demo', header:'authorization', prefix:'Bearer ', source:'key' } }
      const first = await fetch(gateway.url, { method:'POST', headers:{ authorization:`Bearer ${gateway.token}` }, body:JSON.stringify(payload) })
      expect(first.status).toBe(200)
      const second = await fetch(gateway.url, { method:'POST', headers:{ authorization:`Bearer ${gateway.token}` }, body:JSON.stringify({...payload,dispatchContext:{...dispatchContext,provider_call_id:'call-2',attempt_id:'attempt-2',reservation_id:'reserve-2'}}) })
      expect(second.status).toBe(200); expect(calls).toBe(2)
      const malformed = await fetch(gateway.url, { method:'POST', headers:{ authorization:`Bearer ${gateway.token}` }, body:JSON.stringify({...payload, headers:{authorization:'Bearer injected'}}) })
      expect(malformed.status).toBe(400); expect(calls).toBe(2)
      const wrongPath = await fetch(gateway.url, { method:'POST', headers:{ authorization:`Bearer ${gateway.token}` }, body:JSON.stringify({...payload, url:'https://provider.example/admin/chat/completions'}) })
      expect(wrongPath.status).toBe(400); expect(calls).toBe(2)
      const wrongAuthScope = await fetch(gateway.url, { method:'POST', headers:{ authorization:`Bearer ${gateway.token}` }, body:JSON.stringify({...payload, auth:{...payload.auth, providerId:'other'}}) })
      expect(wrongAuthScope.status).toBe(400); expect(calls).toBe(2)
      const switchedCredential = await fetch(gateway.url, { method:'POST', headers:{ authorization:`Bearer ${gateway.token}` }, body:JSON.stringify({...payload, auth:{...payload.auth, source:'oauth'}}) })
      expect(switchedCredential.status).toBe(400); expect(calls).toBe(2)
      const badAuthHeader = await fetch(gateway.url, { method:'POST', headers:{ authorization:`Bearer ${gateway.token}` }, body:JSON.stringify({...payload, auth:{...payload.auth, header:'x-forwarded-for'}}) })
      expect(badAuthHeader.status).toBe(400); expect(calls).toBe(2)
      const wrongModel = await fetch(gateway.url, { method:'POST', headers:{ authorization:`Bearer ${gateway.token}` }, body:JSON.stringify({...payload, body:'{"model":"other-model"}'}) })
      expect(wrongModel.status).toBe(403); expect(calls).toBe(2)
      const invalidJson = await fetch(gateway.url, { method:'POST', headers:{ authorization:`Bearer ${gateway.token}` }, body:'null' })
      expect(invalidJson.status).toBe(400); expect(calls).toBe(2)
      const noOuterAuth = await fetch(gateway.url, { method:'POST', body:JSON.stringify(payload) })
      expect(noOuterAuth.status).toBe(401); expect(calls).toBe(2)
    } finally { await gateway.close() }
  })
  it('rejects a non-allowlisted host without provider network', async () => {
    const gateway = await startLocalProviderGateway({ keys: {} as never, chatgpt: {} as never, allowedOrigins:{ demo:['https://provider.example'] }, allowedPaths:{demo:{GET:['/v1/models'],POST:[]}}, allowedModels:{demo:['demo-model']}, maxCalls:1, authorize:() => true, fetcher: async () => { throw new Error('must not fetch') } })
    try {
      const r = await fetch(gateway.url, { method:'POST', headers:{ authorization:`Bearer ${gateway.token}` }, body:JSON.stringify({ providerId:'demo',url:'https://evil.example/v1/models',method:'GET',headers:{accept:'application/json'},auth:{providerId:'demo',header:'authorization',source:'key'} }) })
      expect(r.status).toBe(400)
    } finally { await gateway.close() }
  })

  it('requires per-request authorization and enforces the approved call cap before revealing a key', async () => {
    let keyReads = 0, calls = 0, receivedContext: unknown
    const gateway = await startLocalProviderGateway({
      keys: {keyFor: () => { keyReads++; return 'secret-test' }} as never, chatgpt:{} as never,
      allowedOrigins:{demo:['https://provider.example']}, allowedPaths:{demo:{GET:[],POST:['/v1/chat/completions']}},
      allowedModels:{demo:['demo-model']}, maxCalls:1, authorize:({model,dispatchContext}) => { receivedContext=dispatchContext; return model === 'demo-model' },
      fetcher: async () => { calls++; return new Response('{"ok":true}', {status:200,headers:{'content-type':'application/json'}}) },
    })
    const payload = {providerId:'demo',url:'https://provider.example/v1/chat/completions',method:'POST',headers:{'content-type':'application/json'},body:'{"model":"demo-model"}',dispatchContext,auth:{providerId:'demo',header:'authorization',source:'key'}}
    try {
      const send = () => fetch(gateway.url,{method:'POST',headers:{authorization:`Bearer ${gateway.token}`},body:JSON.stringify(payload)})
      expect((await send()).status).toBe(200)
      expect((await send()).status).toBe(403)
      expect({keyReads,calls}).toEqual({keyReads:1,calls:1})
      expect(receivedContext).toEqual(dispatchContext)
      expect(Object.isFrozen(receivedContext)).toBe(true)
    } finally { await gateway.close() }
  })

  it('rejects absent or mismatched dispatch receipts before authorization or credential lookup', async () => {
    let keyReads=0, authorizations=0, upstreamCalls=0
    const gateway=await startLocalProviderGateway({keys:{keyFor:()=>{keyReads++;return 'secret-test'}} as never,chatgpt:{} as never,
      allowedOrigins:{demo:['https://provider.example']},allowedPaths:{demo:{GET:[],POST:['/v1/chat/completions']}},allowedModels:{demo:['demo-model']},maxCalls:10,
      authorize:()=>{authorizations++;return true},fetcher:async()=>{upstreamCalls++;return new Response('{"ok":true}',{status:200,headers:{'content-type':'application/json'}})},
    })
    const payload={providerId:'demo',url:'https://provider.example/v1/chat/completions',method:'POST',headers:{'content-type':'application/json'},body:'{"model":"demo-model"}',auth:{providerId:'demo',header:'authorization',source:'key'}}
    try {
      const send=(value:unknown)=>fetch(gateway.url,{method:'POST',headers:{authorization:`Bearer ${gateway.token}`},body:JSON.stringify(value)})
      expect((await send(payload)).status).toBe(403)
      expect((await send({...payload,dispatchContext:{...dispatchContext,model:'other-model'}})).status).toBe(403)
      expect((await send({...payload,dispatchContext:{...dispatchContext,provider:'other'}})).status).toBe(403)
      expect({keyReads,authorizations,upstreamCalls}).toEqual({keyReads:0,authorizations:0,upstreamCalls:0})
    } finally {await gateway.close()}
  })

  it('fails closed when authorization is accidentally asynchronous', async () => {
    let keyReads=0
    const asyncAuthorize=(()=>Promise.resolve(true)) as unknown as (request:{providerId:string;model:string;method:'GET'|'POST';url:string})=>boolean
    const gateway=await startLocalProviderGateway({keys:{keyFor:()=>{keyReads++;return 'secret-test'}} as never,chatgpt:{} as never,
      allowedOrigins:{demo:['https://provider.example']},allowedPaths:{demo:{GET:[],POST:['/v1/chat/completions']}},allowedModels:{demo:['demo-model']},maxCalls:1,authorize:asyncAuthorize,
    })
    try {
      const payload={providerId:'demo',url:'https://provider.example/v1/chat/completions',method:'POST',headers:{'content-type':'application/json'},body:'{"model":"demo-model"}',dispatchContext,auth:{providerId:'demo',header:'authorization',source:'key'}}
      const response=await fetch(gateway.url,{method:'POST',headers:{authorization:`Bearer ${gateway.token}`},body:JSON.stringify(payload)})
      expect(response.status).toBe(502)
      expect(keyReads).toBe(0)
    } finally {await gateway.close()}
  })

  it.each([
    ['oauth', 'Bearer oauth-test'],
    ['chatgpt', 'Bearer account-test'],
  ] as const)('uses the approved %s credential source without exposing the value to the response', async (source, expectedAuthorization) => {
    let sentAuthorization = ''
    const oauth = source === 'oauth' ? {credentials: async (providerId: string, url: URL) => {
      expect(providerId).toBe('demo'); expect(url.origin).toBe('https://provider.example')
      return {header:'authorization',value:expectedAuthorization,extraHeaders:{}}
    }} as never : undefined
    const chatgpt = source === 'chatgpt' ? {apiOrigin:'https://provider.example',accessToken:async (providerId: string) => {
      expect(providerId).toBe('demo'); return 'account-test'
    }} as never : {} as never
    const gateway=await startLocalProviderGateway({keys:{keyFor:()=>{throw new Error('API key source must not be used')}} as never,chatgpt,oauth,
      allowedOrigins:{demo:['https://provider.example']},allowedPaths:{demo:{GET:[],POST:['/v1/chat/completions']}},allowedModels:{demo:['demo-model']},maxCalls:1,authorize:()=>true,
      allowedAuth:{demo:{providerId:'demo',header:'authorization',source}},
      fetcher:async(_url,init)=>{sentAuthorization=new Headers(init?.headers).get('authorization')??'';return new Response('{"ok":true}',{status:200,headers:{'content-type':'application/json'}})},
    })
    const payload={providerId:'demo',url:'https://provider.example/v1/chat/completions',method:'POST',headers:{'content-type':'application/json'},body:'{"model":"demo-model"}',dispatchContext,auth:{providerId:'demo',header:'authorization',source}}
    try {
      const response=await fetch(gateway.url,{method:'POST',headers:{authorization:`Bearer ${gateway.token}`},body:JSON.stringify(payload)})
      expect(response.status).toBe(200)
      expect(sentAuthorization).toBe(expectedAuthorization)
      expect(JSON.stringify(await response.json())).not.toContain(expectedAuthorization)
    } finally {await gateway.close()}
  })

  it('keeps the per-session call cap under concurrent authorization', async () => {
    let calls = 0
    const gateway = await startLocalProviderGateway({
      keys:{keyFor:()=> 'secret-test'} as never, chatgpt:{} as never,
      allowedOrigins:{demo:['https://provider.example']},allowedPaths:{demo:{GET:[],POST:['/v1/chat/completions']}},
      allowedModels:{demo:['demo-model']},maxCalls:1,authorize:()=>true,
      fetcher:async()=>{calls++;return new Response('{"ok":true}',{status:200,headers:{'content-type':'application/json'}})},
    })
    const payload={providerId:'demo',url:'https://provider.example/v1/chat/completions',method:'POST',headers:{'content-type':'application/json'},body:'{"model":"demo-model"}',dispatchContext,auth:{providerId:'demo',header:'authorization',source:'key'}}
    try {
      const send=()=>fetch(gateway.url,{method:'POST',headers:{authorization:`Bearer ${gateway.token}`},body:JSON.stringify(payload)})
      const statuses=(await Promise.all([send(),send()])).map(response=>response.status).sort()
      expect(statuses).toEqual([200,403])
      expect(calls).toBe(1)
    } finally {await gateway.close()}
  })

  it('rejects invalid UTF-8 before parsing the request', async () => {
    const gateway=await startLocalProviderGateway({keys:{} as never,chatgpt:{} as never,
      allowedOrigins:{demo:['https://provider.example']},allowedPaths:{demo:{GET:['/v1/models'],POST:[]}},allowedModels:{demo:['demo-model']},maxCalls:1,authorize:()=>true})
    try {
      const response=await fetch(gateway.url,{method:'POST',headers:{authorization:`Bearer ${gateway.token}`},body:new Uint8Array([0xff,0xfe])})
      expect(response.status).toBe(400)
    } finally {await gateway.close()}
  })

  it('terminates an authenticated slow upload at the request deadline', async () => {
    let providerCalled=false
    const gateway=await startLocalProviderGateway({keys:{} as never,chatgpt:{} as never,
      allowedOrigins:{demo:['https://provider.example']},allowedPaths:{demo:{GET:['/v1/models'],POST:[]}},allowedModels:{demo:['demo-model']},maxCalls:1,authorize:()=>true,timeoutMs:30,
      fetcher:async()=>{providerCalled=true;return new Response('{}',{status:200,headers:{'content-type':'application/json'}})},
    })
    try {
      const body=new ReadableStream<Uint8Array>({start(controller){controller.enqueue(new TextEncoder().encode('{'));setTimeout(()=>{try{controller.enqueue(new TextEncoder().encode('"unfinished":true}'));controller.close()}catch{}},2000)}})
      const pending=fetch(gateway.url,{method:'POST',headers:{authorization:`Bearer ${gateway.token}`,'content-type':'application/json'},body,duplex:'half'}).catch(()=>null)
      const result=await Promise.race([pending,new Promise(resolve=>setTimeout(()=>resolve('deadline-observation-timeout'),1000))])
      expect(result).toBeNull()
      expect(providerCalled).toBe(false)
    } finally {await gateway.close()}
  })

  it('rejects an invalid route table before opening a listener', async () => {
    await expect(startLocalProviderGateway({keys:{} as never, chatgpt:{} as never, allowedOrigins:{'__proto__':['https://provider.example']}, allowedPaths:{'__proto__':{GET:['/v1/models'],POST:[]}},allowedModels:{'__proto__':['demo-model']},maxCalls:1,authorize:()=>true})).rejects.toThrow(/provider route/i)
    await expect(startLocalProviderGateway({keys:{} as never, chatgpt:{} as never, allowedOrigins:{demo:['http://127.0.0.1:8080']}, allowedPaths:{demo:{GET:['/v1/models'],POST:[]}},allowedModels:{demo:['demo-model']},maxCalls:1,authorize:()=>true})).rejects.toThrow(/route configuration/i)
  })

  it('returns a generic timeout response and aborts the upstream request', async () => {
    let aborted = false
    const gateway = await startLocalProviderGateway({
      keys: {keyFor: () => 'secret-test'} as never, chatgpt: {} as never,
      allowedOrigins: {demo:['https://provider.example']}, allowedPaths:{demo:{GET:[],POST:['/v1/chat/completions']}},allowedModels:{demo:['demo-model']},maxCalls:1,authorize:()=>true,timeoutMs:25,
      fetcher: async (_url, init) => new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal
        if (signal?.aborted) { aborted = true; reject(new Error('aborted')); return }
        signal?.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')) }, {once:true})
      }),
    })
    try {
      const payload = {providerId:'demo',url:'https://provider.example/v1/chat/completions',method:'POST',headers:{'content-type':'application/json'},body:'{"model":"demo-model"}',dispatchContext,auth:{providerId:'demo',header:'authorization',source:'key'}}
      const response = await fetch(gateway.url, {method:'POST',headers:{authorization:`Bearer ${gateway.token}`},body:JSON.stringify(payload)})
      expect(response.status).toBe(504)
      expect(await response.json()).toEqual({error:'Provider request failed'})
      expect(aborted).toBe(true)
    } finally { await gateway.close() }
  })

  it('bounds a streaming upstream response even without Content-Length', async () => {
    let cancelled = false
    const gateway=await startLocalProviderGateway({keys:{keyFor:()=> 'secret-test'} as never,chatgpt:{} as never,
      allowedOrigins:{demo:['https://provider.example']},allowedPaths:{demo:{GET:[],POST:['/v1/chat/completions']}},allowedModels:{demo:['demo-model']},maxCalls:1,authorize:()=>true,
      fetcher:async()=>new Response(new ReadableStream<Uint8Array>({start(controller){controller.enqueue(new Uint8Array(2*1024*1024+1))},cancel(){cancelled=true}}),{status:200,headers:{'content-type':'application/json'}}),
    })
    try {
      const payload={providerId:'demo',url:'https://provider.example/v1/chat/completions',method:'POST',headers:{'content-type':'application/json'},body:'{"model":"demo-model"}',dispatchContext,auth:{providerId:'demo',header:'authorization',source:'key'}}
      const response=await fetch(gateway.url,{method:'POST',headers:{authorization:`Bearer ${gateway.token}`},body:JSON.stringify(payload)})
      expect(response.status).toBe(502)
      expect(cancelled).toBe(true)
    } finally {await gateway.close()}
  })

  it('cancels a response stream when the gateway closes after upstream headers', async () => {
    let startedResolve!:()=>void
    const started=new Promise<void>(resolve=>{startedResolve=resolve})
    let cancelled=false
    const gateway=await startLocalProviderGateway({keys:{keyFor:()=> 'secret-test'} as never,chatgpt:{} as never,
      allowedOrigins:{demo:['https://provider.example']},allowedPaths:{demo:{GET:[],POST:['/v1/chat/completions']}},allowedModels:{demo:['demo-model']},maxCalls:1,authorize:()=>true,
      fetcher:async()=>new Response(new ReadableStream<Uint8Array>({start(controller){controller.enqueue(new TextEncoder().encode('{')) ;startedResolve()},cancel(){cancelled=true}}),{status:200,headers:{'content-type':'application/json'}}),
    })
    const payload={providerId:'demo',url:'https://provider.example/v1/chat/completions',method:'POST',headers:{'content-type':'application/json'},body:'{"model":"demo-model"}',dispatchContext,auth:{providerId:'demo',header:'authorization',source:'key'}}
    try {
      const pending=fetch(gateway.url,{method:'POST',headers:{authorization:`Bearer ${gateway.token}`},body:JSON.stringify(payload)}).catch(()=>null)
      await started
      await gateway.close()
      await pending
      expect(cancelled).toBe(true)
    } finally {await gateway.close()}
  })

  it('waits for upstream stream cancellation to settle before closing', async () => {
    let startedResolve!:()=>void
    const started=new Promise<void>(resolve=>{startedResolve=resolve})
    let finishCancel!:()=>void
    const cancelGate=new Promise<void>(resolve=>{finishCancel=resolve})
    let closeFinished=false
    let secondCloseFinished=false
    const gateway=await startLocalProviderGateway({keys:{keyFor:()=> 'secret-test'} as never,chatgpt:{} as never,
      allowedOrigins:{demo:['https://provider.example']},allowedPaths:{demo:{GET:[],POST:['/v1/chat/completions']}},allowedModels:{demo:['demo-model']},maxCalls:1,authorize:()=>true,
      fetcher:async()=>new Response(new ReadableStream<Uint8Array>({start(controller){controller.enqueue(new TextEncoder().encode('{'));startedResolve()},async cancel(){await cancelGate}}),{status:200,headers:{'content-type':'application/json'}}),
    })
    const payload={providerId:'demo',url:'https://provider.example/v1/chat/completions',method:'POST',headers:{'content-type':'application/json'},body:'{"model":"demo-model"}',dispatchContext,auth:{providerId:'demo',header:'authorization',source:'key'}}
    try {
      const pending=fetch(gateway.url,{method:'POST',headers:{authorization:`Bearer ${gateway.token}`},body:JSON.stringify(payload)}).catch(()=>null)
      await started
      const closing=gateway.close().then(()=>{closeFinished=true})
      const closingAgain=gateway.close().then(()=>{secondCloseFinished=true})
      await new Promise(resolve=>setTimeout(resolve,20))
      expect(closeFinished).toBe(false)
      expect(secondCloseFinished).toBe(false)
      finishCancel()
      await Promise.all([closing,closingAgain])
      await pending
      expect(closeFinished).toBe(true)
      expect(secondCloseFinished).toBe(true)
    } finally {finishCancel(); await gateway.close()}
  })

  it('bounds gateway close when an upstream stream never finishes cancellation', async () => {
    let startedResolve!:()=>void
    const started=new Promise<void>(resolve=>{startedResolve=resolve})
    let finishCancel!:()=>void
    const cancelGate=new Promise<void>(resolve=>{finishCancel=resolve})
    const gateway=await startLocalProviderGateway({keys:{keyFor:()=> 'secret-test'} as never,chatgpt:{} as never,
      allowedOrigins:{demo:['https://provider.example']},allowedPaths:{demo:{GET:[],POST:['/v1/chat/completions']}},allowedModels:{demo:['demo-model']},maxCalls:1,authorize:()=>true,
      fetcher:async()=>new Response(new ReadableStream<Uint8Array>({start(controller){controller.enqueue(new TextEncoder().encode('{'));startedResolve()},async cancel(){await cancelGate}}),{status:200,headers:{'content-type':'application/json'}}),
    })
    const payload={providerId:'demo',url:'https://provider.example/v1/chat/completions',method:'POST',headers:{'content-type':'application/json'},body:'{"model":"demo-model"}',dispatchContext,auth:{providerId:'demo',header:'authorization',source:'key'}}
    try {
      const pending=fetch(gateway.url,{method:'POST',headers:{authorization:`Bearer ${gateway.token}`},body:JSON.stringify(payload)}).catch(()=>null)
      await started
      const start=Date.now()
      await gateway.close()
      expect(Date.now()-start).toBeLessThan(2500)
      finishCancel()
      await pending
    } finally {finishCancel(); await gateway.close()}
  })

  it('aborts in-flight upstream work and closes the loopback listener', async () => {
    let startedResolve!: () => void
    const started = new Promise<void>(resolve => { startedResolve = resolve })
    let aborted = false
    const gateway = await startLocalProviderGateway({
      keys: {keyFor: () => 'secret-test'} as never, chatgpt: {} as never,
      allowedOrigins: {demo:['https://provider.example']}, allowedPaths:{demo:{GET:[],POST:['/v1/chat/completions']}},allowedModels:{demo:['demo-model']},maxCalls:1,authorize:()=>true,
      fetcher: async (_url, init) => new Promise<Response>((_resolve, reject) => {
        startedResolve()
        init?.signal?.addEventListener('abort', () => { aborted = true; reject(new Error('closed')) }, {once:true})
      }),
    })
    const payload = {providerId:'demo',url:'https://provider.example/v1/chat/completions',method:'POST',headers:{'content-type':'application/json'},body:'{"model":"demo-model"}',dispatchContext,auth:{providerId:'demo',header:'authorization',source:'key'}}
    try {
      const pending = fetch(gateway.url, {method:'POST',headers:{authorization:`Bearer ${gateway.token}`},body:JSON.stringify(payload)}).catch(() => null)
      await started
      await gateway.close()
      await pending
      expect(aborted).toBe(true)
    } finally { await gateway.close() }
  })
})
