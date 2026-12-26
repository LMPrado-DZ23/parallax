import { describe, expect, it } from 'vitest'
import { editedUserMessage } from './conversation-edit'
import { chatTurns } from './prompt'
import type { Message } from './types'

const original: Message = {
  id: 'old', role: 'user', content: 'Compare os arquivos', createdAt: 1, broadcastId: 'broadcast',
  attachment: { name: 'Projeto', fileCount: 2, omitted: 0 }, context: 'Conteúdo dos arquivos',
}

describe('editedUserMessage', () => {
  it('retains attachment context in the next model request after editing', () => {
    const edited = editedUserMessage(original, 'Resuma os arquivos', 'new', 2)
    expect(edited.attachment).toEqual(original.attachment)
    expect(chatTurns([edited])).toEqual([{ role: 'user', content: 'Conteúdo dos arquivos\n\n---\n\nResuma os arquivos' }])
    expect(edited.broadcastId).toBeUndefined()
  })

  it('preserves comparison identity for an unchanged question', () => {
    expect(editedUserMessage(original, 'Compare os arquivos', 'new', 2).broadcastId).toBe('broadcast')
  })
})
