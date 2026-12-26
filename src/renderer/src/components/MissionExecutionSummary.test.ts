import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { executionSummary, MissionExecutionSummary } from './MissionExecutionSummary'

describe('mission execution summary', () => {
  it('shows runtime counts without treating failed or uncertain tasks as done', () => {
    const value = {job:{job_id:'job-1',status:'running',dag:{nodes:4,done:1,failed:1,running:1,uncertain:1}}}
    const html = renderToStaticMarkup(createElement(MissionExecutionSummary,{value}))
    expect(html).toContain('1/4 tarefas concluídas')
    expect(html).toContain('1 incertas')
    expect(html).toContain('value="1"')
    expect(html).toContain('max="4"')
  })
  it('does not invent progress from missing or invalid counts', () => {
    expect(executionSummary({job:{job_id:'job-1',status:'queued',dag:{nodes:2,done:3}}})?.progress).toBeNull()
    expect(executionSummary({job:{job_id:'job-1',status:'queued',dag:{nodes:0,done:0}}})?.progress).toBeNull()
    expect(executionSummary({job:{status:'running'}})).toBeNull()
    expect(executionSummary(null)).toBeNull()
  })
})
