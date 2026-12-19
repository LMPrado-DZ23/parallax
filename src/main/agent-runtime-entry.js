// Static imports keep the embedded runtime inside Electron's esbuild bundle.
export { config } from '../../integrations/agents-runtime/src/config.js'
export { createMemoryStore } from '../../integrations/agents-runtime/src/memory-store-factory.js'
export { Router } from '../../integrations/agents-runtime/src/core.js'
export { createMcpHandler } from '../../integrations/agents-runtime/src/mcp.js'
export { createDefaultProviderAdapter } from '../../integrations/agents-runtime/src/provider-adapter.js'
export { TOOL_POLICIES, toolEnabled } from '../../integrations/agents-runtime/src/tools.js'
