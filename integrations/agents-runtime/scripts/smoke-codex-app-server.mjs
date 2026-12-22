#!/usr/bin/env node
import {spawn} from 'node:child_process';
import {mkdtemp, mkdir, rm, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline';

const TIMEOUT_MS = 30_000;
const runtimeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'parallax-codex-app-server-'));
const codexHome = path.join(tempRoot, 'codex-home');
const stateDir = path.join(tempRoot, 'runtime-state');
const workspace = path.join(tempRoot, 'workspace');
await Promise.all([mkdir(codexHome), mkdir(stateDir), mkdir(workspace)]);

const tomlString = value => JSON.stringify(value.replaceAll('\\', '/'));
const nodePath = process.execPath;
const runtimeEntry = path.join(runtimeRoot, 'src', 'index.js');
const config = [
  '[mcp_servers.parallax-local]',
  `command = ${tomlString(nodePath)}`,
  `args = [${tomlString(runtimeEntry)}, "--stdio"]`,
  'startup_timeout_sec = 30',
  'tool_timeout_sec = 60',
  '',
].join('\n');
await writeFile(path.join(codexHome, 'config.toml'), config, {encoding: 'utf8', flag: 'wx'});

const env = Object.fromEntries(Object.entries({
  PATH: process.env.PATH,
  APPDATA: process.env.APPDATA,
  LOCALAPPDATA: process.env.LOCALAPPDATA,
  USERPROFILE: process.env.USERPROFILE,
  HOMEDRIVE: process.env.HOMEDRIVE,
  HOMEPATH: process.env.HOMEPATH,
  ComSpec: process.env.ComSpec,
  SystemRoot: process.env.SystemRoot,
  WINDIR: process.env.WINDIR,
  TEMP: process.env.TEMP,
  TMP: process.env.TMP,
  CODEX_HOME: codexHome,
  DZ23_STATE_DIR: stateDir,
  DZ23_ALLOW_PAID: 'false',
}).filter(([, value]) => value !== undefined));

let command;
let args;
if (process.platform === 'win32') {
  const codexEntry = process.env.CODEX_CLI_ENTRY || path.join(process.env.APPDATA || '', 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  if (!existsSync(codexEntry)) throw new Error('Set CODEX_CLI_ENTRY to the installed Codex JavaScript entry point');
  command = nodePath;
  args = [codexEntry, 'app-server', '--stdio'];
} else {
  command = process.env.CODEX_CLI || 'codex';
  args = ['app-server', '--stdio'];
}

const child = spawn(command, args, {cwd: workspace, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true});
const lines = createInterface({input: child.stdout});
let stderr = '';
let protocolError;
const observedMessages = [];
let nextId = 0;
const pending = new Map();
const exitPromise = new Promise(resolve => child.once('exit', (code, signal) => resolve({code, signal})));
child.stderr.setEncoding('utf8');
child.stderr.on('data', chunk => { stderr = `${stderr}${chunk}`.slice(-4000); });
child.once('error', error => {
  protocolError = error;
  for (const waiter of pending.values()) waiter.reject(error);
  pending.clear();
});
lines.on('line', line => {
  if (!line.trim()) return;
  let message;
  try { message = JSON.parse(line); }
  catch {
    protocolError = new Error('Codex app-server wrote a non-JSON line to protocol stdout');
    for (const waiter of pending.values()) waiter.reject(protocolError);
    pending.clear();
    return;
  }
  const waiter = pending.get(message.id);
  if (!waiter) {
    observedMessages.push({id: message.id, method: message.method, error: message.error?.message});
    if (observedMessages.length > 12) observedMessages.shift();
    return;
  }
  pending.delete(message.id);
  if (message.error) waiter.reject(new Error(`Codex app-server ${waiter.method} failed: ${JSON.stringify(message.error)}`));
  else waiter.resolve(message.result);
});

function request(method, params, timeoutMs = TIMEOUT_MS) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Codex app-server ${method} timed out`));
    }, timeoutMs);
    pending.set(id, {
      method,
      resolve: value => { clearTimeout(timer); resolve(value); },
      reject: error => { clearTimeout(timer); reject(error); },
    });
    child.stdin.write(`${JSON.stringify({id, method, params})}\n`);
  });
}

function notify(method, params) {
  child.stdin.write(`${JSON.stringify({method, params})}\n`);
}

let failure;
let report;
let cleanupFailure;
try {
  await request('initialize', {
    clientInfo: {name: 'parallax-local-smoke', title: 'Parallax local smoke', version: '0.1.0'},
    capabilities: {experimentalApi: true, requestAttestation: false},
  });
  notify('initialized', {});

  const started = await request('thread/start', {cwd: workspace, ephemeral: true, sandbox: 'read-only'});
  const threadId = started?.thread?.id;
  if (typeof threadId !== 'string' || !threadId) throw new Error('Codex app-server did not return an ephemeral thread ID');

  const status = await request('mcpServerStatus/list', {threadId, serverName: 'parallax-local'});
  const server = status?.data?.find(item => item.name === 'parallax-local');
  if (!server || server.toolsError || !Object.hasOwn(server.tools || {}, 'list_models')) {
    throw new Error('Codex app-server did not discover the local Parallax list_models MCP tool');
  }

  const result = await request('mcpServer/tool/call', {
    threadId,
    server: 'parallax-local',
    tool: 'list_models',
    arguments: {},
  });
  if (result?.isError === true || !Array.isArray(result?.structuredContent?.items)) {
    throw new Error('Codex app-server list_models returned an error or invalid structured output');
  }
  report = {
    initialize: 'PASS',
    ephemeralReadOnlyThread: 'PASS',
    mcpToolInventory: 'PASS',
    readOnlyMcpToolCall: 'PASS',
    modelCount: result.structuredContent.items.length,
    modelTurnStarted: false,
    providerCallMade: false,
  };
} catch (error) {
  failure = error;
} finally {
  if (child.stdin.writable) child.stdin.end();
  const exit = await Promise.race([
    exitPromise,
    new Promise(resolve => setTimeout(() => resolve(undefined), 10_000)),
  ]);
  if (!exit) {
    child.kill();
    console.error(`Codex app-server did not exit after stdin close; temp state preserved at ${tempRoot}`);
    process.exitCode = 1;
  } else {
    let removed = false;
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        await rm(tempRoot, {recursive: true, force: true, maxRetries: 3, retryDelay: 250});
        removed = true;
        break;
      } catch (error) {
        if (!['EBUSY', 'EPERM', 'ENOTEMPTY'].includes(error?.code) || attempt === 7) {
          cleanupFailure = error;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
      }
    }
    if (!removed && !cleanupFailure) cleanupFailure = new Error('temporary Codex app-server state could not be removed');
    if (exit.code !== 0 && !failure) failure = new Error(`Codex app-server exited with code ${exit.code} (${exit.signal || 'no signal'})`);
  }
}

if (failure || protocolError || cleanupFailure) {
  console.error(`Codex app-server smoke failed: ${failure?.message || protocolError?.message || cleanupFailure?.message}`);
  if (observedMessages.length) console.error(`Observed protocol messages: ${JSON.stringify(observedMessages)}`);
  if (cleanupFailure) console.error(`Temporary state preserved at ${tempRoot}`);
  if (stderr.trim()) console.error(`Codex stderr (last 1000 chars): ${stderr.slice(-1000)}`);
  process.exitCode = 1;
} else if (report) {
  console.log(JSON.stringify(report));
}
