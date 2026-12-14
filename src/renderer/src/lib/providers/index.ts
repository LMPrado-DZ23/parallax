import type { ProviderKind } from '../types'
import { anthropicAdapter } from './anthropic'
import { chatgptAdapter } from './chatgpt'
import { claudeCodeAdapter } from './claude-code'
import { cliAgentAdapter } from './cli-agent'
import { demoAdapter } from './demo'
import { openaiAdapter } from './openai'
import type { ProviderAdapter } from './types'

export function adapterFor(kind: ProviderKind): ProviderAdapter {
  switch (kind) {
    case 'anthropic':
      return anthropicAdapter
    case 'openai':
      return openaiAdapter
    case 'chatgpt':
      return chatgptAdapter
    case 'claude-code':
      return claudeCodeAdapter
    case 'cli-agent':
      return cliAgentAdapter
    case 'demo':
      return demoAdapter
  }
}
