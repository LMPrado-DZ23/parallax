import test from 'node:test';
import assert from 'node:assert/strict';
import {startAcpProcess} from '../src/acp-process.js';

const valid = {command: process.execPath, args: [], cwd: process.cwd(), env: {NODE_ENV: 'test'}};

test('ACP process rejects malformed executable, argument, cwd, and environment values before spawning', async () => {
  const cases = [
    [{command: 'node'}, /absolute executable path/],
    [{command: `${process.execPath}\0bad`}, /absolute executable path/],
    [{args: 'node'}, /array of strings/],
    [{args: ['bad\0arg']}, /array of strings/],
    [{cwd: '.'}, /cwd must be an absolute path/],
    [{cwd: `${process.cwd()}\0bad`}, /cwd must be an absolute path/],
    [{env: []}, /explicit environment object/],
    [{env: {'BAD-KEY': 'value'}}, /explicit environment object/],
    [{env: {NODE_ENV: 3}}, /explicit environment object/],
    [{env: {NODE_ENV: 'bad\0value'}}, /explicit environment object/],
    [{readTextFile: true}, /readTextFile must be a function/],
    [{writeTextFile: true}, /writeTextFile must be a function/]
  ];
  for (const [override, message] of cases) {
    await assert.rejects(startAcpProcess({...valid, ...override}), message);
  }
});

test('ACP process rejects resource limits outside supported bounds before spawning', async () => {
  const cases = [
    [{startTimeoutMs: 0}, /startTimeoutMs/],
    [{startTimeoutMs: 60001}, /startTimeoutMs/],
    [{closeTimeoutMs: 0}, /closeTimeoutMs/],
    [{closeTimeoutMs: 60001}, /closeTimeoutMs/],
    [{maxStdoutBytes: 127}, /maxStdoutBytes/],
    [{maxStdoutBytes: 256 * 1024 * 1024 + 1}, /maxStdoutBytes/],
    [{maxStderrBytes: -1}, /maxStderrBytes/],
    [{maxStderrBytes: 64 * 1024 * 1024 + 1}, /maxStderrBytes/]
  ];
  for (const [override, message] of cases) {
    await assert.rejects(startAcpProcess({...valid, ...override}), message);
  }
});
