import test from 'node:test';
import assert from 'node:assert/strict';
import {missionTaskComplexitySignals} from '../src/mission-dag.js';
import {classifyComplexity} from '../src/routing-complexity.js';

test('DAG routing signals use bounded task text and preserve conservative complexity for ordinary tasks', () => {
  const signals = missionTaskComplexitySignals({title: 'Fix two files',
    prompt: 'Update src/a.ts and src/b.ts. Must preserve behavior. Run tests.', depends_on: []}, 1);
  assert.deepEqual(signals, {steps: 1, toolCalls: 1, filesTouched: 2, constraints: 2, dependencies: 0, ambiguity: 0,
    priorFailures: 0, highRiskSignals: []});
  assert.equal(classifyComplexity(signals).level, 3);
  assert.equal(signals.permissionEffect, undefined, 'routing signals do not grant any execution permission');
});

test('DAG routing marks explicit high-impact task language for strict capability filtering', () => {
  const signals = missionTaskComplexitySignals({title: 'Production data migration',
    prompt: 'Migrate production database records, preserve PII, update permissions, then deploy and publish the release.',
    depends_on: ['prepare', 'audit']}, 2);
  assert.deepEqual(signals.highRiskSignals,
    ['production_change', 'destructive_data_change', 'security_boundary_change', 'sensitive_data', 'external_side_effect']);
  assert.equal(classifyComplexity(signals).level, 4);
  assert.equal(signals.priorFailures, 1);
});

test('DAG routing recognizes high-impact requirements written in Portuguese', () => {
  const signals = missionTaskComplexitySignals({title: 'Migrar dados de produção',
    prompt: 'Excluir registros do banco de dados, preservar dados pessoais e alterar permissões antes de publicar.',
    depends_on: []}, 1);
  assert.deepEqual(signals.highRiskSignals,
    ['production_change', 'destructive_data_change', 'security_boundary_change', 'sensitive_data', 'external_side_effect']);
});

test('DAG routing includes the mission goal so task nodes cannot hide its declared risk', () => {
  const signals = missionTaskComplexitySignals({title: 'Review proposal', prompt: 'Check the proposal.', depends_on: []}, 1,
    'Não alterar os dados; esta missão trata de produção e permissões.');
  assert.ok(signals.highRiskSignals.includes('production_change'));
  assert.ok(signals.highRiskSignals.includes('security_boundary_change'));
});

test('DAG routing caps inspected task text and keeps the original plan input unchanged', () => {
  const prompt = 'ordinary work '.repeat(100_000);
  const node = {title: 'Bounded', prompt, depends_on: []};
  const before = {...node};
  const signals = missionTaskComplexitySignals(node, 1);
  assert.ok(signals.toolCalls <= 40_000);
  assert.ok(signals.highRiskSignals.includes('unclassified_task_text'));
  assert.equal(classifyComplexity(signals).level, 4, 'truncated text must not be routed as ordinary low-complexity work');
  assert.deepEqual(node, before);
});
