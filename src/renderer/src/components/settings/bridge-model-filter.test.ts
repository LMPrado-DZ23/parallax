import {describe, expect, it} from 'vitest'
import {filterBridgeModels, selectVisibleBridgeModels} from './bridge-model-filter'

const models = [
  {id:'vendor/gemini-fast',label:'Gemini Fast',free:true},
  {id:'vendor/gemini-pro',label:'Gemini Pro',free:false},
  {id:'other/mini',label:'Small model',free:true},
]

describe('bridge model catalog filters',()=>{
  it('searches IDs and labels with multiple case-insensitive terms',()=>{
    expect(filterBridgeModels(models,'  GEMINI fast ',false)).toEqual([models[0]])
    expect(filterBridgeModels(models,'other/mini',false)).toEqual([models[2]])
    expect(filterBridgeModels(models,'missing',false)).toEqual([])
  })
  it('combines free and text filters without losing hidden selections',()=>{
    const visible=filterBridgeModels(models,'gemini',true)
    expect(visible).toEqual([models[0]])
    expect(selectVisibleBridgeModels(['vendor/gemini-pro','vendor/gemini-fast'],visible))
      .toEqual(['vendor/gemini-pro','vendor/gemini-fast'])
    expect(filterBridgeModels(models,'',false)).toEqual(models)
  })
})
