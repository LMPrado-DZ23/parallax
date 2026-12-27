import { GetPromptRequestSchema, ListPromptsRequestSchema, McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'

export const PROMPTS = Object.freeze([
  {name: 'audit_project', title: 'Audit project', description: 'Audit a project with evidence, severity and explicit unknowns.',
    arguments: [{name: 'goal', description: 'What to audit and why.', required: true}, {name: 'workspace', description: 'Configured workspace root (optional).', required: false}],
    template: (a: Record<string, string>) => `Audit this project: ${a.goal}.\nUse dz23-subagents: mission_status first, then swarm_run with roles architect, security and qa${a.workspace ? ` and context from workspace ${a.workspace}` : ''}. `
      + 'Report findings with file:line evidence and severity, separate verified facts from hypotheses, and record decisions with memory_checkpoint.'},
  {name: 'fix_bug', title: 'Fix bug', description: 'Diagnose a bug and propose a bounded fix without claiming it was executed.',
    arguments: [{name: 'bug', description: 'Symptom, error message or failing test.', required: true}],
    template: (a: Record<string, string>) => `Diagnose and fix: ${a.bug}.\nReproduce first, find the root cause, propose the smallest fix and the test that proves it. `
      + 'The harness applies and runs it; subagent answers are proposals. Record the failing and passing test in memory_checkpoint.'},
  {name: 'review_pull_request', title: 'Review change', description: 'Review a change adversarially for bugs, security and regressions.',
    arguments: [{name: 'change', description: 'Pull request, branch or diff description.', required: true}],
    template: (a: Record<string, string>) => `Review this change: ${a.change}.\nUse consensus with 2-3 distinct models or swarm_run with security, qa and reviewer. `
      + 'Flag correctness bugs, security issues and missing tests with evidence; possible_divergences means disagreement to resolve.'}
]);


/** Register the existing static DZ23 prompt contracts on the public MCP server. */
export function registerDz23Prompts(server: McpServer): void {
  server.server.registerCapabilities({ prompts: {} })
  server.server.setRequestHandler(ListPromptsRequestSchema, async () => ({
    prompts: PROMPTS.map(({ template: _template, ...prompt }) => prompt),
  }))
  server.server.setRequestHandler(GetPromptRequestSchema, async ({ params }) => {
    const prompt = PROMPTS.find(item => item.name === params.name)
    if (!prompt) throw new McpError(ErrorCode.InvalidParams, 'Unknown prompt')
    const args = params.arguments ?? {}
    const known = new Set(prompt.arguments.map(arg => arg.name))
    for (const [name, value] of Object.entries(args)) {
      if (!known.has(name) || typeof value !== 'string' || value.length > 8000) {
        throw new McpError(ErrorCode.InvalidParams, 'Invalid prompt argument')
      }
    }
    for (const arg of prompt.arguments) {
      if (arg.required && !args[arg.name]?.trim()) throw new McpError(ErrorCode.InvalidParams, 'Missing required prompt argument')
    }
    return { description: prompt.description, messages: [{ role: 'user', content: { type: 'text', text: prompt.template(args) } }] }
  })
}
