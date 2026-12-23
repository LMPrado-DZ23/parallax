import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {CLI_DISCOVERY_CATALOG, cliDiscoverySummary, discoverCliExecutables} from '../src/cli-providers.js';

test('CLI discovery catalog includes the requested names and keeps discovery distinct from task support', async t => {
  const desktopIds = CLI_DISCOVERY_CATALOG.map(entry => entry.desktop_id).filter(Boolean);
  assert.equal(new Set(desktopIds).size, desktopIds.length, 'desktop seat IDs in the shared registry must be unique');
  const isolatedHome = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-cli-discovery-home-'));
  t.after(() => fs.rm(isolatedHome, {recursive: true, force: true}));
  const aliases = new Set(CLI_DISCOVERY_CATALOG.flatMap(entry => entry.aliases));
  for (const name of ['claude', 'codex', 'agy', 'gemini', 'copilot', 'gh', 'kiro', 'kiro-cli', 'vibe', 'qwen', 'kimi', 'grok',
    'opencode', 'aider', 'goose', 'cline', 'kilo', 'cn', 'crush', 'pi', 'openhands', 'hermes', 'amp', 'deepseek', 'ollama',
    'llama-cli', 'llama-server', 'lms', 'llm', 'sgpt', 'fabric', 'mods', 'amux', 'cursor', 'cursor-agent', 'roo', 'roo-code',
    'openbot', 'quest', 'qoder', 'windsurf', 'auggie', 'droid', 'plandex', 'cody', 'qodo']) assert.ok(aliases.has(name), `${name} should be discoverable`);
  const entries = discoverCliExecutables({PATH: '', HOME: isolatedHome, USERPROFILE: isolatedHome,
    APPDATA: path.join(isolatedHome, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(isolatedHome, 'AppData', 'Local')});
  assert.ok(entries.every(entry => !entry.installed));
  assert.ok(entries.every(entry => entry.agent_task_adapter === false), 'discovery catalog entries must never imply task execution support');
  assert.ok(entries.every(entry => typeof entry.text_response_adapter === 'boolean'), 'text response support must be reported independently');
  assert.equal(entries.find(entry => entry.id === 'claude-code').text_response_adapter, true);
  assert.equal(entries.find(entry => entry.id === 'claude-code').agent_task_adapter, false);
  assert.equal(entries.find(entry => entry.id === 'antigravity').text_response_adapter, false);
  assert.equal(entries.find(entry => entry.id === 'github-cli').text_response_adapter, false);
  assert.equal(entries.find(entry => entry.id === 'cursor-agent').text_response_adapter, true);
  assert.equal(entries.find(entry => entry.id === 'cursor-agent').agent_task_adapter, false);
  assert.equal(entries.find(entry => entry.id === 'cursor-editor').text_response_adapter, false);
  assert.equal(entries.find(entry => entry.id === 'roo-code').text_response_adapter, false);
});

test('CLI discovery checks known user and global npm install locations outside PATH without launching them', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-cli-discovery-installed-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const home = path.join(root, 'home');
  const appData = path.join(root, 'roaming');
  const localAppData = path.join(root, 'local');
  const marker = path.join(root, 'was-executed');
  const files = [
    ['claude-code', path.join(home, '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude')],
    ['codex-cli', path.join(localAppData, 'OpenAI', 'Codex', 'bin', '0.1.0', process.platform === 'win32' ? 'codex.exe' : 'codex')],
    ['gemini-cli', path.join(appData, 'npm', 'node_modules', '@google', 'gemini-cli', 'bundle', 'gemini.js')],
    ['qwen-code', path.join(appData, 'npm', 'node_modules', '@qwen-code', 'qwen-code', 'cli-entry.js')],
    ['copilot-cli', path.join(appData, 'npm', 'node_modules', '@github', 'copilot', 'npm-loader.js')],
  ];
  for (const [, file] of files) {
    await fs.mkdir(path.dirname(file), {recursive: true});
    await fs.writeFile(file, `process.env.DZ23_DISCOVERY_MARKER && require('fs').writeFileSync(process.env.DZ23_DISCOVERY_MARKER, 'executed');\n`);
    if (process.platform !== 'win32' && !/\.(?:m?js|cjs)$/i.test(file)) await fs.chmod(file, 0o755);
  }
  const env = {PATH: '', HOME: home, USERPROFILE: home, APPDATA: appData, LOCALAPPDATA: localAppData,
    DZ23_DISCOVERY_MARKER: marker};
  const entries = discoverCliExecutables(env);
  for (const [id, file] of files) {
    const entry = entries.find(candidate => candidate.id === id);
    assert.equal(entry.installed, true, `${id} should be found outside PATH`);
    assert.ok(entry.matches.some(match => match.path === file));
    assert.equal(entry.agent_task_adapter, false);
  }
  assert.ok(entries.find(candidate => candidate.id === 'gemini-cli').matches[0].path.endsWith('gemini.js'));
  await assert.rejects(fs.access(marker));
});

test('CLI discovery finds PATH executables without running them', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-cli-discovery-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const executable = process.platform === 'win32' ? 'goose.cmd' : 'goose';
  const marker = path.join(dir, 'was-executed');
  await fs.writeFile(path.join(dir, executable), process.platform === 'win32'
    ? `@echo off\necho executed>${marker}\n`
    : `#!/bin/sh\ntouch '${marker}'\n`);
  if (process.platform !== 'win32') await fs.chmod(path.join(dir, executable), 0o755);
  await fs.writeFile(path.join(dir, process.platform === 'win32' ? 'qodo.cmd' : 'qodo'), 'not an executable CLI');
  await fs.writeFile(path.join(dir, process.platform === 'win32' ? 'cursor.cmd' : 'cursor'), 'editor launcher fixture');
  await fs.writeFile(path.join(dir, process.platform === 'win32' ? 'claude.cmd' : 'claude'), 'text response CLI fixture');
  if (process.platform !== 'win32') await fs.chmod(path.join(dir, 'cursor'), 0o755);
  if (process.platform !== 'win32') await fs.chmod(path.join(dir, 'claude'), 0o755);
  if (process.platform !== 'win32') await fs.chmod(path.join(dir, 'qodo'), 0o644);
  const entries = discoverCliExecutables({PATH: dir, PATHEXT: '.EXE;.CMD;.BAT'});
  const goose = entries.find(entry => entry.id === 'goose');
  assert.equal(goose.installed, true);
  assert.equal(goose.matches[0].alias, 'goose');
  assert.equal(goose.agent_task_adapter, false);
  assert.equal(entries.find(entry => entry.id === 'qodo').installed, process.platform === 'win32');
  assert.equal(entries.find(entry => entry.id === 'cursor-editor').installed, true);
  assert.equal(entries.find(entry => entry.id === 'cursor-agent').installed, false);
  const summary = cliDiscoverySummary({PATH: dir, PATHEXT: '.EXE;.CMD;.BAT'});
  assert.ok(summary.every(entry => entry.agent_task_adapter === false), 'installed executables must not be marked task-executable without an agent task adapter');
  assert.ok(summary.every(entry => entry.authentication_state === 'not_checked'), 'discovery must not infer authentication');
  assert.ok(summary.every(entry => entry.verification_state === 'not_run'), 'discovery must not infer successful task execution');
  assert.ok(summary.every(entry => entry.capability === (entry.text_response_adapter ? 'text_response_only' : 'discovery_only')),
    'text response capability must not imply task execution capability');
  const safeStatus = summary.find(entry => entry.id === 'goose');
  assert.equal(safeStatus.capability, 'discovery_only');
  assert.equal(safeStatus.status, 'cli_detected_task_execution_unavailable');
  assert.equal(safeStatus.authentication_state, 'not_checked');
  assert.equal(safeStatus.task_adapter_state, 'unavailable');
  assert.equal(safeStatus.verification_state, 'not_run');
  assert.equal(safeStatus.version, null);
  assert.equal(safeStatus.version_state, 'not_checked');
  assert.equal(safeStatus.next_check, 'desktop_cli_version_scan_required');
  const claudeStatus = summary.find(entry => entry.id === 'claude-code');
  assert.equal(claudeStatus.text_response_adapter, true);
  assert.equal(claudeStatus.agent_task_adapter, false);
  assert.equal(claudeStatus.capability, 'text_response_only');
  assert.equal(claudeStatus.status, 'text_response_adapter_only');
  assert.equal(claudeStatus.authentication_state, 'not_checked');
  assert.equal(claudeStatus.task_adapter_state, 'unavailable');
  assert.equal(claudeStatus.verification_state, 'not_run');
  assert.equal(claudeStatus.version_state, 'not_applicable');
  assert.equal(claudeStatus.next_check, 'text_response_only_task_adapter_unavailable');
  const missingStatus = summary.find(entry => entry.id === 'kiro');
  assert.equal(missingStatus.status, 'cli_not_detected');
  assert.equal(missingStatus.next_check, 'install_cli_then_refresh');
  assert.equal(missingStatus.version_state, 'not_detected');
  const withVersion = cliDiscoverySummary({PATH: dir, PATHEXT: '.EXE;.CMD;.BAT'}, [{id: 'goose', installed: true, version: '1.4.2'}]);
  const reportedStatus = withVersion.find(entry => entry.id === 'goose');
  assert.equal(reportedStatus.desktop_id, 'goose');
  assert.equal(reportedStatus.version, '1.4.2');
  assert.equal(reportedStatus.version_state, 'reported');
  const withoutVersion = cliDiscoverySummary({PATH: dir, PATHEXT: '.EXE;.CMD;.BAT'}, [{id: 'goose', installed: true}]);
  assert.equal(withoutVersion.find(entry => entry.id === 'goose').version_state, 'not_reported');
  assert.equal(withoutVersion.find(entry => entry.id === 'goose').next_check, 'check_cli_version_output');
  assert.equal(withoutVersion.find(entry => entry.id === 'cursor-editor').version_state, 'not_applicable');
  const claudeCode = withoutVersion.find(entry => entry.id === 'claude-code');
  assert.equal(claudeCode.version_state, 'not_applicable');
  assert.equal(claudeCode.next_check, 'text_response_only_task_adapter_unavailable');
  assert.equal(safeStatus.matches[0].executable, executable);
  assert.equal(JSON.stringify(summary).includes(dir), false);
  if (process.platform === 'win32') {
    await fs.writeFile(path.join(dir, 'gemini.ps1'), `Set-Content '${marker}' executed\n`);
    const powershellScript = discoverCliExecutables({PATH: dir, PATHEXT: '.EXE;.CMD;.BAT'}).find(entry => entry.id === 'gemini-cli');
    assert.equal(powershellScript.installed, true);
    assert.equal(powershellScript.matches[0].path.toLowerCase().endsWith('.ps1'), true);
  }
  await assert.rejects(fs.access(marker));
});

test('CLI discovery preserves same-alias executables in PATH order without running them', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dz23-cli-discovery-duplicate-path-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const first = path.join(root, 'first');
  const second = path.join(root, 'second');
  const fileName = process.platform === 'win32' ? 'goose.cmd' : 'goose';
  const marker = path.join(root, 'was-executed');
  for (const dir of [first, second]) {
    await fs.mkdir(dir, {recursive: true});
    await fs.writeFile(path.join(dir, fileName), process.platform === 'win32'
      ? `@echo off\necho executed>${marker}\n`
      : `#!/bin/sh\ntouch '${marker}'\n`);
    if (process.platform !== 'win32') await fs.chmod(path.join(dir, fileName), 0o755);
  }
  const entry = discoverCliExecutables({PATH: [first, second].join(path.delimiter), PATHEXT: '.EXE;.CMD;.BAT'})
    .find(candidate => candidate.id === 'goose');
  assert.deepEqual(entry.matches.map(match => match.path), [path.join(first, fileName), path.join(second, fileName)]);
  assert.equal(entry.matches[0].path, path.join(first, fileName), 'the first PATH match remains preferred');
  await assert.rejects(fs.access(marker));
});
