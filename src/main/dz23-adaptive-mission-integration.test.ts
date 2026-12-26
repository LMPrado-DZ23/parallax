import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Dz23MissionRuntimeSession } from './dz23-mission-runtime-session'
import type { Dz23MissionRuntimeSessionOptions } from './dz23-mission-runtime-session'
import { verifyParallaxModel } from './dz23-mcp'
import { startProviderGatewayForModel, startProviderGatewayForMissionTargets } from './dz23-provider-gateway'

describe('adaptive mission through the local MCP runtime', () => {
  it('dispatches work and independent review through a fake upstream', async () => {
    const root = await mkdtemp(join(tmpdir(), 'parallax-adaptive-mcp-'))
    const stateDir = join(root, 'state')
    const projectId = `parallax-${'1'.repeat(32)}`
    const missionId = 'adaptive-integration'
    const runtimeRoot = resolve(process.cwd(), 'integrations/agents-runtime')
    const env = { PARALLAX_DZ23_NODE: process.execPath, PATH: dirname(process.execPath) }
    const models = ['fixture-worker', 'fixture-reviewer']
    const keys = { list: () => [{providerId:'openai', origin:'https://api.openai.com', encrypted:true}],
      keyFor: () => 'local-fixture-key' } as never
    const dispatched: string[] = []
    const fetcher: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as {model:string}
      dispatched.push(body.model)
      return new Response(JSON.stringify({choices:[{message:{role:'assistant',content:'OK'},finish_reason:'stop'}],
        usage:{prompt_tokens:10,completion_tokens:2}}), {status:200,headers:{'content-type':'application/json'}})
    }
    let session: Dz23MissionRuntimeSession | undefined
    let gateway: Awaited<ReturnType<typeof startProviderGatewayForMissionTargets>> | undefined
    try {
      for (const model of models) {
        const verification = await startProviderGatewayForModel({keys, chatgpt:{} as never, providerId:'openai',
          model, baseURL:'https://api.openai.com/v1', fetcher})
        try {
          const result = await verifyParallaxModel({stateDir, providerId:'openai', model, gateway:verification,
            prices:{providerId:'openai',model,inputPricePerMillionUsd:1,outputPricePerMillionUsd:2,dailyLimitUsd:0.1},
            runtimeRoot, env, timeoutMs:60_000})
          expect(result.expectedReply).toBe(true)
        } finally { await verification.close() }
      }
      dispatched.length = 0
      gateway = await startProviderGatewayForMissionTargets({keys,chatgpt:{} as never,projectId,missionId,maxCalls:6,fetcher,
        targets:models.map(model=>({providerId:'openai',model,baseURL:'https://api.openai.com/v1',authSource:'key'}))})
      const missionBudget: Dz23MissionRuntimeSessionOptions['missionBudget'] = {routingMode:'adaptive',dailyLimitUsd:0.1,callLimitUsd:0.05,
          targets:models.map(model=>({providerId:'openai',model,inputPricePerMillionUsd:1,outputPricePerMillionUsd:2,
            complexityByTaskType:model===models[0]?{code:[1,2,3,4],general:[1,2,3,4],review:[1,2,3,4]}:{review:[1,2,3,4]}}))}
      session = new Dz23MissionRuntimeSession({projectId,stateDir,runtimeRoot,env,providerGateway:gateway,
        missionBudget,missionMaxCalls:6,timeoutMs:60_000})
      const started = await session.startMission({project_id:projectId,mission_id:missionId,goal:'Produce a short answer',
        plan:{nodes:[{id:'work',role:'worker',task_type:'code',executor:'delegate',target:'auto',prompt:'Produce a short answer'},
          {id:'review',role:'reviewer',task_type:'review',executor:'delegate',target:'auto',prompt:'Review the answer',depends_on:['work']}]}}, () => true)
      let status: Record<string,unknown> = started
      const deadline = Date.now()+90_000
      while (['queued','running','retry_wait','iteration_completed'].includes(String(status.status)) && Date.now()<deadline) {
        await new Promise(resolve=>setTimeout(resolve,250))
        status = await session.status(started.job_id)
      }
      // The runtime requires separately recorded passing tests to mark a mission completed.
      expect(status.status).toBe('awaiting_acceptance')
      expect(dispatched).toEqual(models)
    } finally {
      await session?.close()
      await gateway?.close()
      await rm(root,{recursive:true,force:true})
    }
  }, 240_000)
})
