import { describe, expect, it } from 'vitest'
import { formatConsensus } from './consensus-display'

const result = () => ({schema:'ai_bridge.consensus/v1',decision:'divergent',reason:'vereditos divididos',
  auto_merge:false,requires_human_approval:true,reviewers:[{reviewer:'A'},{reviewer:'B'}],
  counts:{approve:1,reject:1,abstain:0},consensus_confidence:0.7,
  divergences:[{between:['A','B'],verdicts:['approve','reject'],confidences:[0.9,0.7]}],
  findings:[{severity:'high',file:'src/example.ts',line:12,evidence:'Missing check',origin:'B',
    remediation:'Add check',line_status:'unchecked'}]})

describe('consensus presentation',()=>{
  it('shows dissent, evidence, origin and the human decision requirement',()=>{
    const text=formatConsensus(result())!
    expect(text).toContain('Consenso — divergent')
    expect(text).toContain('A (approve) × B (reject)')
    expect(text).toContain('[high] src/example.ts:12 — Missing check')
    expect(text).toContain('Origem: B')
    expect(text).toContain('Correção: Add check')
    expect(text).toContain('Verificação da linha: unchecked')
    expect(text).toContain('Merge automático: não. Decisão humana obrigatória.')
  })
  it('handles insufficient opinions without inventing findings or approval',()=>{
    const text=formatConsensus({...result(),decision:'insufficient',reviewers:[],
      counts:{approve:0,reject:0,abstain:0},divergences:[],findings:[]})!
    expect(text).toContain('Revisores: 0')
    expect(text).not.toContain('Divergências')
    expect(text).not.toContain('Achados agregados')
  })
  it('falls back to the full JSON for unknown or malformed responses',()=>{
    for(const value of [null,{}, {...result(),schema:'other'}, {...result(),auto_merge:true},
      {...result(),requires_human_approval:false}, {...result(),divergences:[{}]},
      {...result(),findings:[{file:'x',line:0}]}, {...result(),counts:{approve:-1}}]) {
      expect(formatConsensus(value)).toBeNull()
    }
  })
})
