import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {Router} from '../src/core.js';
import {createMcpHandler, toolDefinitions} from '../src/mcp.js';
import {makeSystemProviderAttemptEvent} from '../src/system-provider-attempts.js';
import {systemProviderAttemptDigest, systemProviderReconciliationDigest} from '../src/system-provider-reconciliations.js';

function assertSourceSchemaRemains(source, destination, {toolName, direction, schemaPath}) {
  assert.ok(destination && typeof destination === 'object', `${toolName}.${schemaPath} must remain an object`);
  if (source.type !== undefined) {
    const actualTypes = Array.isArray(destination.type) ? destination.type : [destination.type];
    const expectedTypes = Array.isArray(source.type) ? source.type : [source.type];
    assert.ok(expectedTypes.every(type => actualTypes.includes(type)), `${toolName}.${schemaPath}.type must retain source types`);
  }
  for (const property of Object.keys(source.properties || {})) {
    assert.ok(Object.hasOwn(destination.properties || {}, property), `${toolName}.${schemaPath}.${property} was removed`);
    assertSourceSchemaRemains(source.properties[property], destination.properties[property],
      {toolName, direction, schemaPath: `${schemaPath}.properties.${property}`});
  }
  if (source.items) assertSourceSchemaRemains(source.items, destination.items, {toolName, direction, schemaPath: `${schemaPath}.items`});
  // Input schemas may accept additional calls by making an argument optional.
  // Output schemas must continue to guarantee all previously required fields.
  if (direction === 'output') for (const name of source.required || []) assert.ok(destination.required?.includes(name), `${toolName}.${schemaPath} no longer requires ${name}`);
  const addedRequired = (destination.required || []).filter(name => !(source.required || []).includes(name));
  const allowedAddedRequired = toolName === 'patch_validate' && direction === 'input' && schemaPath === 'input'
    && !(source.required || []).includes('approval_token') ? ['approval_token'] : [];
  if (direction === 'output') {
    for (const name of addedRequired) assert.ok(Object.hasOwn(destination.properties || {}, name), `${toolName}.${schemaPath} requires missing output ${name}`);
  } else assert.deepEqual(addedRequired, allowedAddedRequired, `${toolName}.${schemaPath} added an undocumented requirement`);
  for (const value of source.enum || []) assert.ok(destination.enum?.includes(value), `${toolName}.${schemaPath} removed enum value ${value}`);
  if (source.enum === undefined && destination.enum !== undefined) assert.fail(`${toolName}.${schemaPath} added a restrictive enum`);
  for (const key of ['minimum', 'minLength', 'minItems']) {
    if (destination[key] !== undefined) assert.ok(source[key] !== undefined && destination[key] <= source[key], `${toolName}.${schemaPath}.${key} became more restrictive`);
  }
  for (const key of ['maximum', 'maxLength', 'maxItems']) {
    if (destination[key] !== undefined) assert.ok(source[key] !== undefined && destination[key] >= source[key], `${toolName}.${schemaPath}.${key} became more restrictive`);
  }
  if (source.pattern !== undefined) assert.equal(destination.pattern, source.pattern, `${toolName}.${schemaPath}.pattern changed`);
  else assert.equal(destination.pattern, undefined, `${toolName}.${schemaPath} added a restrictive pattern`);
  if (source.additionalProperties !== false) assert.notEqual(destination.additionalProperties, false, `${toolName}.${schemaPath} now rejects source properties`);
  for (const [key, value] of Object.entries(source)) {
    if (['properties', 'items', 'required', 'enum', 'minimum', 'minLength', 'minItems', 'maximum', 'maxLength', 'maxItems', 'pattern', 'additionalProperties', 'description'].includes(key)) continue;
    assert.deepEqual(destination[key], value, `${toolName}.${schemaPath}.${key} changed`);
  }
}

test('preserves the frozen DZ23 V4.1 MCP schemas and annotations', async () => {
  const source = JSON.parse(await fs.readFile(new URL('./fixtures/dz23-v41-mcp-tool-contracts.json', import.meta.url), 'utf8'));
  const destination = new Map(toolDefinitions().map(tool => [tool.name, tool]));
  assert.equal(source.source_commit, '57233db61b4317b9678e217c326d8f7db9fbdb5f');
  for (const legacy of source.tools) {
    const current = destination.get(legacy.name);
    assert.ok(current, `source MCP tool ${legacy.name} was removed`);
    if (legacy.inputSchema) assertSourceSchemaRemains(legacy.inputSchema, current.inputSchema,
      {toolName: legacy.name, direction: 'input', schemaPath: 'input'});
    if (legacy.outputSchema) assertSourceSchemaRemains(legacy.outputSchema, current.outputSchema,
      {toolName: legacy.name, direction: 'output', schemaPath: 'output'});
    assert.deepEqual(current.annotations, legacy.annotations, `${legacy.name} MCP annotations changed`);
  }
});

test('preserves active DZ23 worktree MCP schemas and annotations', async () => {
  const source = JSON.parse(await fs.readFile(new URL('./fixtures/dz23-active-mcp-tool-contracts.json', import.meta.url), 'utf8'));
  assert.equal(source.source_commit, '2a2c8085b7e41a52154f54d48647158780845191');
  assert.match(source.source_mcp_sha256, /^[a-f0-9]{64}$/);
  const destination = new Map(toolDefinitions().map(tool => [tool.name, tool]));
  for (const legacy of source.tools) {
    const current = destination.get(legacy.name);
    assert.ok(current, `active source MCP tool ${legacy.name} was removed`);
    for (const direction of ['input', 'output']) {
      const key = `${direction}Schema`;
      if (legacy[key]) assertSourceSchemaRemains(legacy[key], current[key],
        {toolName: legacy.name, direction, schemaPath: direction});
    }
    assert.deepEqual(current.annotations, legacy.annotations, `${legacy.name} MCP annotations changed`);
  }
});

test('MCP initialize and tools/list are compatible JSON-RPC payloads', async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'dz23-mcp-'));
  const memory=new ProjectMemory(root);
  const cfg={rotation:[],policy:'free-first',maxConcurrency:2,timeoutMs:1000,maxContextChars:10000};
  const router=new Router(cfg,memory,{registry:{}});
  const h=createMcpHandler(router,memory);
  const init=await h({method:'initialize',params:{protocolVersion:'2025-06-18'}});
  assert.equal(init.serverInfo.name,'dz23-subagents-universal');
  const list=await h({method:'tools/list'});
  const names=list.tools.map(t=>t.name);
  for(const n of ['delegate','swarm_run','mission_status','memory_checkpoint','health_check','budget_reservations_list','budget_system_reservations_list','budget_system_reconcile','budget_system_reconcile_decide']) assert.ok(names.includes(n));
  const templates=await h({method:'resources/templates/list'});
  assert.equal(templates.resourceTemplates[0].uriTemplate,'dz23://mission/{project_id}/{mission_id}');
  const prompts=await h({method:'prompts/list'});
  assert.ok(prompts.prompts.some(p=>p.name==='audit_project'));
});

test('system reconciliation rejects unauthenticated ALL_SCOPES principals', async t => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'dz23-mcp-system-reconcile-auth-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const memory=new ProjectMemory(root);
  const router=new Router({rotation:[],policy:'free-first',maxConcurrency:2,timeoutMs:1000,maxContextChars:10000},memory,{registry:{}});
  const handler=createMcpHandler(router,memory);
  const args={action_id:'action-1',attempt_id:'attempt-1',provider_call_id:'call-1',reservation_id:'reservation-1',
    expected_event_digest:'a'.repeat(64),evidence_kind:'operator_note',evidence_digest:'b'.repeat(64)};
  await assert.rejects(handler.executeTool('budget_system_reconcile', args, {scopes:new Set(['budget:reconcile']), identity:'ip:127.0.0.1', authenticated:false}),
    error => error.name === 'ForbiddenError');
  const meta={attempt_id:'auth-attempt',provider_call_id:'auth-call',reservation_id:'auth-reservation',provider:'fixture',model:'fixture-model',operation:'verify_model'};
  const day=new Date().toISOString().slice(0,10);
  await memory.reserveBudgetReservation({id:meta.reservation_id,usage_id:meta.reservation_id,day,scope:'system',calls:1,tokens:2,cost:0.1,
    input_tokens:1,status:'reserved',created_at:new Date().toISOString(),...meta},
  {dailyCostUsd:1,projectCostUsd:null,missionCostUsd:null,missionCalls:null,missionTokens:null},makeSystemProviderAttemptEvent(meta,'prepared'));
  await memory.updateBudgetReservation(meta.reservation_id,{day,status:'submitted',updated_at:new Date().toISOString(),system_provider_attempt_event:makeSystemProviderAttemptEvent(meta,'submitted')});
  const unknown=makeSystemProviderAttemptEvent(meta,'unknown');
  await memory.appendSystemProviderAttemptEvent(unknown);
  const authorizedArgs={action_id:'auth-action',attempt_id:meta.attempt_id,provider_call_id:meta.provider_call_id,reservation_id:meta.reservation_id,
    expected_event_digest:systemProviderAttemptDigest(unknown),evidence_kind:'operator_note',evidence_digest:'e'.repeat(64)};
  const result=await handler.executeTool('budget_system_reconcile',authorizedArgs,{scopes:new Set(['budget:reconcile']),identity:'token:operator',authenticated:true});
  assert.equal(result.ok,true);
  assert.equal(result.value.actor,'token:operator');
  assert.equal((await memory.listBudgetReservations(null,{scope:'system'})).total,1);
});

test('terminal reconciliation approval needs a separate scope and actor, then releases without usage', async t => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'dz23-mcp-system-terminal-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const memory=new ProjectMemory(root);
  const router=new Router({rotation:[],policy:'free-first',maxConcurrency:2,timeoutMs:1000,maxContextChars:10000},memory,{registry:{}});
  const handler=createMcpHandler(router,memory);
  const meta={attempt_id:'terminal-attempt',provider_call_id:'terminal-call',reservation_id:'terminal-reservation',provider:'fixture',model:'fixture-model',operation:'verify_model'};
  const day=new Date().toISOString().slice(0,10);
  await memory.reserveBudgetReservation({id:meta.reservation_id,usage_id:meta.reservation_id,day,scope:'system',calls:1,tokens:2,cost:0.1,
    input_tokens:1,status:'reserved',created_at:new Date().toISOString(),...meta},
  {dailyCostUsd:1,projectCostUsd:null,missionCostUsd:null,missionCalls:null,missionTokens:null},makeSystemProviderAttemptEvent(meta,'prepared'));
  await memory.updateBudgetReservation(meta.reservation_id,{day,status:'submitted',updated_at:new Date().toISOString(),system_provider_attempt_event:makeSystemProviderAttemptEvent(meta,'submitted')});
  const unknown=makeSystemProviderAttemptEvent(meta,'unknown');
  await memory.appendSystemProviderAttemptEvent(unknown);
  const openingResult=await handler.executeTool('budget_system_reconcile',{action_id:'terminal-opening',attempt_id:meta.attempt_id,
    provider_call_id:meta.provider_call_id,reservation_id:meta.reservation_id,
    expected_event_digest:systemProviderAttemptDigest(unknown),evidence_kind:'provider_console',evidence_digest:'a'.repeat(64)},
  {scopes:new Set(['budget:reconcile']),identity:'token:executor',authenticated:true});
  const opening=openingResult.value;
  const inventory=await handler.executeTool('budget_system_reservations_list',{}, {scopes:new Set(['admin:inventory']),identity:'token:auditor',authenticated:true});
  assert.equal(inventory.value.reservations[0].reconciliation_digest,systemProviderReconciliationDigest(opening));
  const args={action_id:'terminal-decision',resolves_action_id:opening.action_id,attempt_id:meta.attempt_id,provider_call_id:meta.provider_call_id,
    reservation_id:meta.reservation_id,expected_event_digest:opening.expected_event_digest,expected_open_digest:systemProviderReconciliationDigest(opening),
    decision:'confirmed_not_applied',evidence_kind:'provider_console',evidence_digest:'b'.repeat(64)};
  await assert.rejects(handler.executeTool('budget_system_reconcile_decide',args,
    {scopes:new Set(['budget:reconcile']),identity:'token:auditor',authenticated:true}),error=>error.name==='ForbiddenError');
  const sameActor=await handler.executeTool('budget_system_reconcile_decide',args,
    {scopes:new Set(['budget:reconcile','budget:reconcile:approve']),identity:'token:executor',authenticated:true});
  assert.equal(sameActor.ok,false);
  assert.equal(sameActor.error.code,'invalid_system_provider_reconciliation');
  const approved=await handler.executeTool('budget_system_reconcile_decide',args,
    {scopes:new Set(['budget:reconcile','budget:reconcile:approve']),identity:'token:auditor',authenticated:true});
  assert.equal(approved.value.decision,'confirmed_not_applied');
  assert.equal((await memory.listBudgetReservations(null,{scope:'system'})).total,0);
  assert.deepEqual((await memory.inspectIntegrity()).issues,[]);

  const appliedMeta={attempt_id:'applied-terminal-attempt',provider_call_id:'applied-terminal-call',reservation_id:'applied-terminal-reservation',
    provider:'fixture',model:'fixture-model',operation:'verify_model'};
  await memory.reserveBudgetReservation({id:appliedMeta.reservation_id,usage_id:appliedMeta.reservation_id,day,scope:'system',calls:1,tokens:8,cost:0.1,
    input_tokens:1,status:'reserved',created_at:new Date().toISOString(),...appliedMeta},
  {dailyCostUsd:1,projectCostUsd:null,missionCostUsd:null,missionCalls:null,missionTokens:null},makeSystemProviderAttemptEvent(appliedMeta,'prepared'));
  await memory.updateBudgetReservation(appliedMeta.reservation_id,{day,status:'submitted',updated_at:new Date().toISOString(),system_provider_attempt_event:makeSystemProviderAttemptEvent(appliedMeta,'submitted')});
  const appliedUnknown=makeSystemProviderAttemptEvent(appliedMeta,'unknown');
  await memory.appendSystemProviderAttemptEvent(appliedUnknown);
  const appliedOpening=(await handler.executeTool('budget_system_reconcile',{action_id:'applied-terminal-opening',attempt_id:appliedMeta.attempt_id,
    provider_call_id:appliedMeta.provider_call_id,reservation_id:appliedMeta.reservation_id,expected_event_digest:systemProviderAttemptDigest(appliedUnknown),
    evidence_kind:'provider_console',evidence_digest:'c'.repeat(64)},
  {scopes:new Set(['budget:reconcile']),identity:'token:executor2',authenticated:true})).value;
  const appliedDecision=await handler.executeTool('budget_system_reconcile_decide',{action_id:'applied-terminal-decision',
    resolves_action_id:appliedOpening.action_id,attempt_id:appliedMeta.attempt_id,provider_call_id:appliedMeta.provider_call_id,
    reservation_id:appliedMeta.reservation_id,expected_event_digest:appliedOpening.expected_event_digest,
    expected_open_digest:systemProviderReconciliationDigest(appliedOpening),decision:'confirmed_applied',evidence_kind:'provider_invoice',
    evidence_digest:'d'.repeat(64),usage:{input_tokens:6,output_tokens:2,total_tokens:8,reported_cost_usd:null,cost_source:'unknown'}},
  {scopes:new Set(['budget:reconcile','budget:reconcile:approve']),identity:'token:auditor2',authenticated:true});
  assert.equal(appliedDecision.ok,true,appliedDecision.error?.message);
  assert.equal(appliedDecision.value.decision,'confirmed_applied');
  assert.equal((await memory.getDailyUsage(day)).unknown_cost_calls,1);
  assert.equal((await memory.listBudgetReservations(null,{scope:'system'})).total,0);
  assert.deepEqual((await memory.inspectIntegrity()).issues,[]);
});

test('system reservation inspection requires inventory scope and stays read-only', async t => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'dz23-mcp-budget-system-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const memory=new ProjectMemory(root);
  const router=new Router({rotation:[],policy:'free-first',maxConcurrency:2,timeoutMs:1000,maxContextChars:10000},memory,{registry:{}});
  await memory.reserveBudgetReservation({id:'system-usage-1',usage_id:'system-usage-1',day:new Date().toISOString().slice(0,10),scope:'system',calls:1,tokens:10,cost:0.1,
    input_tokens:2,status:'submitted',created_at:new Date().toISOString(),provider:'fixture',model:'fixture-model'},
  {dailyCostUsd:1,projectCostUsd:1,missionCostUsd:1,missionCalls:2,missionTokens:100});
  const handler=createMcpHandler(router,memory);
  await assert.rejects(handler.executeTool('budget_system_reservations_list', {}, {scopes:new Set(['memory:read'])}), error => error.name === 'ForbiddenError');
  const result=await handler.executeTool('budget_system_reservations_list', {}, {scopes:new Set(['admin:inventory'])});
  assert.equal(result.ok,true);
  assert.equal(result.value.scope,'system');
  assert.equal(result.value.reservations[0].usage_id,'system-usage-1');
  assert.equal(result.value.reservations[0].provider_attempt_correlation,'not_applicable');
  assert.equal((await memory.listBudgetReservations(null,{scope:'system'})).total,1,'inspection must not mutate or release the reservation');
});

test('budget reservation inspection is project-scoped and read-only through MCP', async t => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'dz23-mcp-budget-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const memory=new ProjectMemory(root);
  const router=new Router({rotation:[],policy:'free-first',maxConcurrency:2,timeoutMs:1000,maxContextChars:10000},memory,{registry:{}});
  await memory.startMission('p','m');
  await memory.reserveBudgetReservation({id:'usage-1',usage_id:'usage-1',day:new Date().toISOString().slice(0,10),scope:'mission',calls:1,tokens:10,cost:0.1,
    input_tokens:2,status:'submitted',created_at:new Date().toISOString(),project_id:'p',mission_id:'m',attempt_id:'attempt-1',provider_call_id:'call-1',provider:'fixture',model:'fixture-model'},
  {dailyCostUsd:1,projectCostUsd:1,missionCostUsd:1,missionCalls:2,missionTokens:100});
  const handler=createMcpHandler(router,memory);
  const result=await handler({method:'tools/call',params:{name:'budget_reservations_list',arguments:{project_id:'p'}}});
  assert.equal(result.structuredContent.total,1);
  assert.equal(result.structuredContent.reservations[0].status,'submitted');
  assert.equal(result.structuredContent.reservations[0].provider_attempt_correlation,'missing');
  assert.equal((await memory.listBudgetReservations('p')).total,1,'inspection must not mutate or release the reservation');
});
