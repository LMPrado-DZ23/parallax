import type { Message } from './types'

/** Preserve attachment context when resending an edited user message. */
export function editedUserMessage(original: Message, content: string, id: string, createdAt: number): Message {
  return {
    id,
    role: 'user',
    content,
    createdAt,
    ...(original.attachment ? { attachment: original.attachment } : {}),
    ...(original.context ? { context: original.context } : {}),
    // A changed question no longer belongs to the original comparison.
    ...(original.content.trim() === content.trim() && original.broadcastId
      ? { broadcastId: original.broadcastId } : {}),
  }
}
