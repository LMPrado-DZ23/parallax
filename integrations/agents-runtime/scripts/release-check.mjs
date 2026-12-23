#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {readNativeHeader,validateNativeArtifactHeader} from './package-native-addon.mjs';
export const root = fileURLToPath(new URL('../', import.meta.url));
const MAX_PUBLIC_FILE_BYTES = 5_000_000;
const MAX_NATIVE_PREBUILD_BYTES = 32 * 1024 * 1024;

export function forbiddenPath(name) {
  const parts = name.replaceAll('\\','/').split('/');
  return parts.some(part => ['.git','node_modules','secrets','state','.dz23-state','.dz23-subagents','generated'].includes(part)) ||
    parts.some(part => /^\.env(?:\..*)?$/.test(part) && part !== '.env.example') ||
    parts.some(part => /^(?:credentials?|secrets?|service[-_]?account)(?:[._-].*)?\.(?:json|ya?ml)$/i.test(part) ||
      /(?:^|[._-])(?:tokens?|keys?|api[-_]?keys?|auth)\.(?:json|txt|ya?ml)$/i.test(part) ||
      /^(?:id_(?:rsa|dsa|ecdsa|ed25519)|\.npmrc|\.netrc|\.pypirc|\.pgpass|\.htpasswd|\.git-credentials|kubeconfig)$/i.test(part)) ||
    /\.(?:pem|key|p12|pfx|jks|keystore|log|tmp|bak|zip|mcpb)$/i.test(name);
}
// Heuristic release guard shared with runtime log redaction; not a complete DLP test.
import {secretDetected} from '../src/redact.js';
export {secretDetected};
// Hash logical text content so the release manifest is stable across Git's
// CRLF checkout conversion on Windows and LF checkouts elsewhere.
export function canonicalReleaseBytes(bytes) {
  const parts = [];
  let start = 0;
  for (let i = 0; i + 1 < bytes.length; i++) {
    if (bytes[i] === 13 && bytes[i + 1] === 10) {
      parts.push(bytes.subarray(start, i), Buffer.from([10]));
      i++;
      start = i + 1;
    }
  }
  parts.push(bytes.subarray(start));
  return Buffer.concat(parts);
}
function nativePrebuildTarget(name, artifacts) {
  const match = /^native\/prebuilds\/([a-z0-9]+-[a-z0-9]+)\/dz23_workspace_napi\.node$/.exec(name);
  if (!match) return null;
  const artifact = artifacts?.[match[1]];
  if (!artifact || !['pe','elf'].includes(artifact.format)) return null;
  return {target: match[1], format: artifact.format};
}
export function validateReleaseFileSize(name, size, header, nativeArtifacts = {}) {
  if (!Number.isSafeInteger(size) || size < 0) throw new Error('Invalid release file size');
  if (name.startsWith('native/prebuilds/')) {
    const target = nativePrebuildTarget(name, nativeArtifacts);
    if (!target) throw new Error(`Unexpected native prebuild path: ${name}`);
    if (size > MAX_NATIVE_PREBUILD_BYTES) throw new Error(`Native prebuild exceeds ${MAX_NATIVE_PREBUILD_BYTES} bytes: ${name}`);
    if (!validateNativeArtifactHeader(target.format, header)) throw new Error(`Native prebuild has an invalid ${target.format.toUpperCase()} x64 header: ${name}`);
    return true;
  }
  if (size > MAX_PUBLIC_FILE_BYTES) throw new Error(`Unexpected large file: ${name}`);
  return false;
}
export function releaseDataContainsSecret(data, nativeBinary = false) {
  if (!Buffer.isBuffer(data)) throw new TypeError('release data must be a Buffer');
  if (!nativeBinary) return secretDetected(data.toString('utf8'));
  // Scan printable runs so binary control bytes cannot join unrelated text.
  // Check both UTF-16LE byte alignments because embedded strings can start at
  // either offset in a native image.
  for (const bytes of [data, data.subarray(1)]) {
    const latin1 = bytes.toString('latin1');
    const utf16le = bytes.toString('utf16le');
    for (const text of [latin1, utf16le]) {
      for (const match of text.matchAll(/[\x20-\x7e]+/g)) {
        if (secretDetected(match[0])) return true;
      }
    }
  }
  return false;
}
export function checkRelease(base = root) {
  const manifest = JSON.parse(fs.readFileSync(path.join(base,'PUBLIC_FILES.json'),'utf8'));
  const version = JSON.parse(fs.readFileSync(path.join(base,'package.json'),'utf8')).version;
  if (manifest.version !== version) throw new Error('Manifest/package version mismatch');
  const hasNativePrebuild = manifest.files.some(entry => typeof entry?.path === 'string' && entry.path.startsWith('native/prebuilds/'));
  const nativeArtifacts = hasNativePrebuild
    ? JSON.parse(fs.readFileSync(path.join(base,'native/workspace-napi/package-targets.json'),'utf8')).artifacts
    : {};
  const seen = new Set();
  for (const entry of manifest.files) {
    const name = entry.path;
    if (typeof name !== 'string' || path.isAbsolute(name) || name.includes('\\') || name.split('/').some(p=>p==='..'||p==='.'||!p) || forbiddenPath(name) || seen.has(name)) throw new Error('Unsafe or duplicate manifest path');
    seen.add(name);
    const file = path.resolve(base,name);
    if (!file.startsWith(path.resolve(base)+path.sep)) throw new Error('Path outside project');
    let parent = file;
    while (parent !== path.resolve(base)) {if(fs.lstatSync(parent).isSymbolicLink())throw new Error(`Symbolic link is not publishable: ${name}`);parent=path.dirname(parent);}
    const stat = fs.statSync(file);
    if (!stat.isFile()) throw new Error(`Release input is not a regular file: ${name}`);
    const isNativeBinary = name.startsWith('native/prebuilds/');
    const target = isNativeBinary ? nativePrebuildTarget(name,nativeArtifacts) : null;
    if (isNativeBinary && !target) validateReleaseFileSize(name,stat.size,undefined,nativeArtifacts);
    if (!isNativeBinary) validateReleaseFileSize(name,stat.size,undefined,nativeArtifacts);
    const header = target ? readNativeHeader(file,stat.size,target.format) : undefined;
    if (target) validateReleaseFileSize(name,stat.size,header,nativeArtifacts);
    const data = fs.readFileSync(file);
    if (createHash('sha256').update(canonicalReleaseBytes(data)).digest('hex') !== entry.sha256) throw new Error(`Integrity mismatch: ${name}`);
    if (releaseDataContainsSecret(data,isNativeBinary)) throw new Error(`Possible secret in ${name} (value not printed)`);
    if (name === '.env.example') for (const line of data.toString('utf8').split(/\r?\n/)) {
      const m = line.match(/^([A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD))\s*=\s*(.*)$/);
      if (m && m[2].trim() && !(m[1]==='CUSTOM_API_KEY'&&m[2].trim()==='local')) throw new Error('Nonempty credential in .env.example');
    }
  }
  for(const needed of ['LICENSE','README.md','.gitignore','.env.example','package.json','src/index.js','scripts/publish-github.mjs'])if(!seen.has(needed))throw new Error(`Missing required file: ${needed}`);
  return {version,files:[...seen,'PUBLIC_FILES.json'],checked:seen.size};
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { const report=checkRelease();console.log(`RELEASE_CHECK=PASS version=${report.version} files=${report.checked}; no matched secret patterns.`); }
  catch(error) { console.error(error.message); process.exitCode=1; }
}
