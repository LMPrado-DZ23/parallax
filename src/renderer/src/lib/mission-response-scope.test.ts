import { describe, expect, it } from 'vitest'
import { isCurrentMissionResponse } from './mission-response-scope'

describe('mission response scope', () => {
  it('accepts only the current selection and request', () => {
    expect(isCurrentMissionResponse(3, 3, 'project-a', 'project-a')).toBe(true)
    expect(isCurrentMissionResponse(3, 4, 'project-a', 'project-a')).toBe(false)
    expect(isCurrentMissionResponse(3, 3, 'project-a', 'project-b')).toBe(false)
  })
})
