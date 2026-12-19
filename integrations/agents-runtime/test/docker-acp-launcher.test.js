import test from 'node:test';
import assert from 'node:assert/strict';
import {dockerAcpLauncherArgs, dockerAcpLauncherLifecycle} from '../src/docker-acp-launcher.js';

const base = {image: `registry.invalid/reviewer@sha256:${'a'.repeat(64)}`, executable: '/usr/bin/reviewer',
  argv: ['--prompt', 'review $(touch /host)', '; rm -rf /'], workspace: '/tmp/project', name: 'dz23-review-1'};

test('builds immutable offline bounded Docker argv with no host workspace mount', () => {
  const args = dockerAcpLauncherArgs(base, {hostPlatform: 'linux'});
  assert.deepEqual(args.slice(0, 7), ['run', '-i', '--rm', '--init', '--pull=never', '--name', base.name]);
  for (const flag of ['--network', 'none', '--cap-drop=ALL', '--security-opt=no-new-privileges:true', '--read-only',
    '--cpus', '2', '--memory', '2g', '--pids-limit', '256', '--workdir', '/workspace', '--user', '65532:65532', '--entrypoint', base.executable]) assert.ok(args.includes(flag));
  assert.ok(args.includes(`/tmp:rw,nosuid,nodev,noexec,size=64m,uid=65532,gid=65532,mode=700`));
  assert.ok(args.includes(`/workspace:rw,nosuid,nodev,noexec,size=64m,uid=65532,gid=65532,mode=700`));
  assert.equal(args.some(value => value.includes(base.workspace)), false);
  assert.equal(args.includes('--mount'), false);
  assert.deepEqual(args.slice(-1 * base.argv.length), base.argv);
  assert.equal(args[args.indexOf('--entrypoint') + 1], base.executable);
  assert.equal(args[args.indexOf('--entrypoint') + 2], base.image);
  const envIndexes = args.map((value, index) => value === '--env' ? index : -1).filter(index => index >= 0);
  assert.deepEqual(envIndexes.map(index => args[index + 1]), ['HOME=/tmp', 'TMPDIR=/tmp']);
  assert.equal(args.includes('--network=host'), false);
  assert.equal(dockerAcpLauncherLifecycle.implemented, false);
});

test('joins only a generated isolated network and exposes only its ephemeral proxy credential', () => {
  const network = `dz23-egress-${'a'.repeat(8)}-${'b'.repeat(4)}-${'c'.repeat(4)}-${'d'.repeat(4)}-${'e'.repeat(12)}`;
  const proxyUrl = `http://dz23_${'u'.repeat(24)}:${'p'.repeat(48)}@dz23-egress-proxy:3128`;
  const args = dockerAcpLauncherArgs({...base, network, proxyUrl}, {hostPlatform:'linux'});
  assert.equal(args[args.indexOf('--network') + 1], network);
  const env = args.flatMap((value,index) => value === '--env' ? [args[index + 1]] : []);
  assert.deepEqual(env, ['HOME=/tmp','TMPDIR=/tmp',`HTTP_PROXY=${proxyUrl}`,`HTTPS_PROXY=${proxyUrl}`,`ALL_PROXY=${proxyUrl}`]);
  assert.equal(args.includes('--network=host'),false);
  assert.throws(() => dockerAcpLauncherArgs({...base,network:'bridge',proxyUrl},{hostPlatform:'linux'}));
  assert.throws(() => dockerAcpLauncherArgs({...base,network,proxyUrl:'http://proxy:3128'},{hostPlatform:'linux'}));
  assert.throws(() => dockerAcpLauncherArgs({...base,proxyUrl},{hostPlatform:'linux'}));
});

test('accepts a human-readable image tag only when an immutable digest is also pinned', () => {
  const image = `registry.invalid:5443/reviewer/agent:v1.2.3@sha256:${'b'.repeat(64)}`;
  const args = dockerAcpLauncherArgs({...base, image}, {hostPlatform: 'linux'});
  assert.equal(args[args.indexOf('--entrypoint') + 2], image);
  assert.throws(() => dockerAcpLauncherArgs({...base, image: 'registry.invalid:5443/reviewer/agent:v1.2.3'}, {hostPlatform: 'linux'}));
});

test('accepts a content-addressed local image ID for offline images built on this machine', () => {
  const image = `sha256:${'c'.repeat(64)}`;
  const args = dockerAcpLauncherArgs({...base, image}, {hostPlatform: 'linux'});
  assert.equal(args[args.indexOf('--entrypoint') + 2], image);
  assert.ok(args.includes('--pull=never'));
  assert.throws(() => dockerAcpLauncherArgs({...base, image: `sha256:${'C'.repeat(64)}`}, {hostPlatform: 'linux'}));
});

test('keeps hostile argv as literal separate arguments', () => {
  const args = dockerAcpLauncherArgs(base, {hostPlatform: 'linux'});
  for (const value of base.argv) assert.equal(args.includes(value), true);
  assert.equal(args.some(value => value.includes('source=/tmp/project:rw')), false);
});

test('rejects invalid image, paths, argv, name, and resource bounds', () => {
  for (const patch of [{image:'repo:latest'}, {image:`repo@sha256:${'z'.repeat(64)}`}, {executable:'relative'},
    {executable:'/bin/../sh'}, {executable:'/bin/./reviewer'}, {executable:'/bin//reviewer'},
    {argv:['bad\0arg']}, {argv:[1]}, {workspace:'relative'},
    {workspace:'/tmp/../host'}, {workspace:'/tmp/x,readonly'}, {workspace:'/tmp/./project'}, {workspace:'/tmp//project'}, {workspace:'/tmp/project/'},
    {name:'bad name'}, {cpus:0}, {cpus:0.25}, {cpus:9}, {memory:'0g'}, {memory:'999999999g'},
    {pids:0}, {tmpfsSize:'-1m'}, {tmpfsSize:'2g'}]) {
    assert.throws(() => dockerAcpLauncherArgs({...base, ...patch}));
  }
});

test('does not permit host bind mounts, host env forwarding, or extra network configuration', () => {
  const args = dockerAcpLauncherArgs(base, {hostPlatform: 'linux'});
  assert.equal(args.filter(value => value.startsWith('--network')).length, 1);
  assert.equal(args.includes('--mount'), false);
  assert.equal(args.some(value => value === '-v' || value === '--volume' || value === '--device' || value === '--privileged'), false);
  const envIndexes = args.map((value, index) => value === '--env' ? index : -1).filter(index => index >= 0);
  assert.deepEqual(envIndexes.map(index => args[index + 1]), ['HOME=/tmp', 'TMPDIR=/tmp']);
  assert.equal(args.some(value => value.includes('DOCKER_HOST') || value.includes('API_KEY')), false);
});

test('validates host workspace paths without exposing them as container mounts', () => {
  const windows = dockerAcpLauncherArgs({...base, workspace: 'C:\\Users\\review\\project'}, {hostPlatform: 'win32'});
  assert.equal(windows.some(value => value.includes('C:/Users/review/project')), false);
  const mac = dockerAcpLauncherArgs({...base, workspace: '/Users/review/project'}, {hostPlatform: 'darwin'});
  assert.equal(mac.some(value => value.includes('/Users/review/project')), false);
  for (const workspace of ['\\\\server\\share\\project', 'C:\\Users\\review\\..\\private', 'C:\\Users\\review,readonly', 'C:\\Users\\review\\project\\']) {
    assert.throws(() => dockerAcpLauncherArgs({...base, workspace}, {hostPlatform: 'win32'}));
  }
});
