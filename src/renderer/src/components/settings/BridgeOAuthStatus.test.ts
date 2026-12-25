import {describe,expect,it,vi} from 'vitest'
import {readBridgeOAuthStatus} from './BridgeOAuthStatus'

describe('local bridge OAuth status',()=>{
  it('queries the selected profile and projects only display-safe fields',async()=>{
    const call=vi.fn(async()=>({ok:true,auth:{kind:'oauth',connected:true,expired:true,credential_mode:'cli-consented',access_token:'synthetic-secret',account_id:'private'}}))
    await expect(readBridgeOAuthStatus(call,'profile-a')).resolves.toEqual({connected:true,expired:true,mode:'cli-consented'})
    expect(call).toHaveBeenCalledExactlyOnceWith('oauth_status','profile-a')
  })
  it('accepts disconnected sessions without inventing expiry or mode',async()=>{
    await expect(readBridgeOAuthStatus(async()=>({ok:true,auth:{kind:'oauth',connected:false}}),'profile-b'))
      .resolves.toEqual({connected:false,expired:false,mode:null})
  })
  it('rejects failed, malformed and non-OAuth responses',async()=>{
    for(const response of [null,[],{ok:false},{ok:true,auth:{kind:'api_key',connected:true}},
      {ok:true,auth:{kind:'oauth',connected:'true'}},{ok:true,auth:{kind:'oauth',connected:true,expired:'false'}}]) {
      await expect(readBridgeOAuthStatus(async()=>response,'profile-a')).rejects.toThrow()
    }
  })
  it('propagates unavailable bridge errors to the UI handler',async()=>{
    await expect(readBridgeOAuthStatus(async()=>{throw new Error('unavailable')},'profile-a')).rejects.toThrow('unavailable')
  })
})
