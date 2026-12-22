import test from 'node:test';
import assert from 'node:assert/strict';
import {createDockerAcpProfileVerifier} from '../src/docker-acp-profile-verifier.js';
import {CLI_ADAPTER_ATTESTATION} from '../src/acp-profile-registry.js';

const digest = 'a'.repeat(64);
const profile = () => ({id:'verifier-test', version:'1', verified:true, executableSha256:'b'.repeat(64), dockerSha256:'c'.repeat(64),
  command:'/trusted/docker', args:['--stdio'], env:{}, isolation:{filesystem:'read_only',network:'restricted'},
  image:`example.invalid/agent@sha256:${digest}`, executable:'/usr/bin/agent', agentWorkspace:'/workspace', dockerEndpoint:'unix:///var/run/docker.sock'});
const file = (size = 20) => ({isFile:()=>true,isSymbolicLink:()=>false,size});

function harness({fails = {}, digestOutput = JSON.stringify([`example.invalid/agent@sha256:${digest}`]), executableHash = 'b'.repeat(64), cliHash = 'd'.repeat(64), createOutput='abcdef123456', hideCreatedContainer=false} = {}) {
  const calls=[]; let removed=false; let tempRemoved=false; let containerPresent=false;
  const io={lstat:async p=>{if(p==='/trusted/docker')return file();if(/[\\/](?:executable|declared-cli)$/.test(p))return file();throw Error('not found')},
    mkdtemp:async()=>'/tmp/unit-acp',rm:async()=>{tempRemoved=true}};
  const runDocker=async (command,args,opts)=>{calls.push({command,args,opts});
    if(fails[args.includes('info')?'info':args.includes('image')?'image':args.includes('create')?'create':args.includes('cp')?'cp':args.includes('rm')?'rm':'other']) throw Error('fixture failure');
    if(args.includes('info'))return {stdout:'ok'};
    if(args.includes('image'))return {stdout:digestOutput};
    if(args.includes('create')){containerPresent=true;return {stdout:createOutput};}
    if(args.includes('cp'))return {stdout:''};
    if(args.includes('ps'))return {stdout:containerPresent&&!hideCreatedContainer?`abcdef123456\n`:''};
    if(args.includes('rm')){removed=true;containerPresent=false;return {stdout:''};}
    throw Error('unexpected Docker command');};
  const verify=createDockerAcpProfileVerifier({runDocker,io,tmpRoot:'/tmp',timeoutMs:1000,platform:'linux',env:{PATH:'/bad',HOME:'/secret',TMPDIR:'/tmp'},
    hashFile:async p=>p==='/trusted/docker'?'c'.repeat(64):p.endsWith('declared-cli')?cliHash:executableHash});
  return {verify,calls,removed:()=>removed,tempRemoved:()=>tempRemoved};
}

test('verifies local Docker, digest-pinned image and executable without starting a container',async()=>{
  const h=harness();
  assert.equal(await h.verify(profile()),true,JSON.stringify(h.calls));
  assert.equal(h.removed(),true);assert.equal(h.tempRemoved(),true);
  assert.deepEqual(h.calls.map(c=>c.args.slice(2,4)),[['info'],['image','inspect'],['create','--pull=never'],['cp',`${h.calls[3].args[3].split(':')[0]}:/usr/bin/agent`],['rm','--force'],['ps','-aq']]);
  assert.ok(h.calls.every(c=>c.opts.shell===false&&c.opts.env.HOME===undefined));
  assert.ok(h.calls[2].args.includes('--network') && h.calls[2].args[h.calls[2].args.indexOf('--network')+1] === 'none');
  assert.ok(h.calls[2].args.includes('--name'));
  assert.ok(h.calls[5].args.includes('id=abcdef123456'));
  assert.equal(h.calls.some(c=>c.args.includes('start')||c.args.includes('run')),false);
});

test('rejects mismatched executable hash and confirms container cleanup',async()=>{
  const h=harness({executableHash:'d'.repeat(64)});
  assert.equal(await h.verify(profile()),false);assert.equal(h.removed(),true);assert.equal(h.tempRemoved(),true);
});

test('rejects a failed cleanup instead of reporting verification',async()=>{
  const h=harness({fails:{rm:true}});
  await assert.rejects(h.verify(profile()),{code:'docker_acp_profile_cleanup_unconfirmed'});
});

test('uses the generated name to find and clean a container when create returns an invalid receipt',async()=>{
  const h=harness({createOutput:'unexpected output'});
  assert.equal(await h.verify(profile()),false);
  assert.equal(h.removed(),true);
  assert.equal(h.tempRemoved(),false);
  assert.ok(h.calls.some(call=>call.args.includes('ps')));
});

test('fails closed when create has an invalid receipt and Docker cannot yet see the created container',async()=>{
  const h=harness({createOutput:'unexpected output',hideCreatedContainer:true});
  assert.equal(await h.verify(profile()),false);
  assert.equal(h.removed(),true);
  assert.ok(h.calls.some(call=>call.args.includes('rm')&&call.args.includes(h.calls[2].args[h.calls[2].args.indexOf('--name')+1])));
  assert.ok(h.calls.some(call=>call.args.includes('ps')));
});

test('reports uncertain cleanup when ambiguous create cannot be removed by generated name',async()=>{
  const h=harness({createOutput:'unexpected output',hideCreatedContainer:true,fails:{rm:true}});
  await assert.rejects(h.verify(profile()),{code:'docker_acp_profile_cleanup_unconfirmed'});
  assert.equal(h.removed(),false);
});

test('removes a known container by receipt ID even when the initial listing would be delayed',async()=>{
  const h=harness({hideCreatedContainer:true});
  assert.equal(await h.verify(profile()),true);
  assert.equal(h.removed(),true);
  const removal=h.calls.find(call=>call.args.includes('rm'));
  assert.ok(removal.args.includes('abcdef123456'));
});

test('rejects nonmatching image digest before creating a container',async()=>{
  const h=harness({digestOutput:'[]'});
  assert.equal(await h.verify(profile()),false);assert.equal(h.calls.some(c=>c.args.includes('create')),false);
});

test('verifies a local immutable image ID through Docker image config identity',async()=>{
  const imageId=`sha256:${'d'.repeat(64)}`;
  const h=harness({digestOutput:imageId});
  const localProfile={...profile(),image:imageId};
  assert.equal(await h.verify(localProfile),true);
  const imageInspect=h.calls.find(call=>call.args.includes('image'));
  assert.ok(imageInspect.args.includes('{{.Id}}'));
  assert.ok(imageInspect.args.includes(imageId));
});

test('rejects a mismatching local image ID before creating a container',async()=>{
  const h=harness({digestOutput:`sha256:${'e'.repeat(64)}`});
  const localProfile={...profile(),image:`sha256:${'d'.repeat(64)}`};
  assert.equal(await h.verify(localProfile),false);
  assert.equal(h.calls.some(call=>call.args.includes('create')),false);
});

test('rejects invalid profile without invoking Docker',async()=>{
  const h=harness();const p=profile();p.dockerEndpoint='tcp://example.com:2375';
  assert.equal(await h.verify(p),false);assert.equal(h.calls.length,0);
});

test('accepts operator-declared CLI metadata only alongside the existing pinned image and executable verification',async()=>{
  const h=harness();
  const declared={...profile(),executable:'/usr/local/bin/claude',cliAdapter:{catalogId:'claude-code',version:'2.1.4',binaryPath:'/usr/local/bin/claude',binarySha256:'b'.repeat(64),attestation:CLI_ADAPTER_ATTESTATION}};
  assert.equal(await h.verify(declared),true);
  assert.ok(h.calls.some(call=>call.args.includes(declared.image)));
  assert.ok(h.calls.some(call=>call.args.some(arg=>arg.endsWith(`:${declared.executable}`))));
  assert.equal(h.calls.filter(call=>call.args.includes('cp')).length,1);
});

test('rejects a CLI binary hash mismatch and confirms cleanup',async()=>{
  const h=harness({executableHash:'e'.repeat(64)});
  const declared={...profile(),executable:'/usr/local/bin/claude',cliAdapter:{catalogId:'claude-code',version:'2.1.4',binaryPath:'/usr/local/bin/claude',binarySha256:'b'.repeat(64),attestation:CLI_ADAPTER_ATTESTATION}};
  assert.equal(await h.verify(declared),false);
  assert.equal(h.removed(),true);assert.equal(h.tempRemoved(),true);
});

test('rejects malformed or unsupported CLI metadata before invoking Docker',async()=>{
  for (const cliAdapter of [
    {catalogId:'github-cli',version:'1.0.0',binaryPath:'/usr/local/bin/claude',binarySha256:'b'.repeat(64),attestation:CLI_ADAPTER_ATTESTATION},
    {catalogId:'unknown',version:'1.0.0',binaryPath:'/usr/local/bin/claude',binarySha256:'b'.repeat(64),attestation:CLI_ADAPTER_ATTESTATION},
    {catalogId:'claude-code',version:'Bearer secret.value',binaryPath:'/usr/local/bin/claude',binarySha256:'b'.repeat(64),attestation:CLI_ADAPTER_ATTESTATION},
    {catalogId:'claude-code',version:'1.0.0',binaryPath:'/usr/local/bin/../bin/claude',binarySha256:'b'.repeat(64),attestation:CLI_ADAPTER_ATTESTATION},
    {catalogId:'claude-code',version:'1.0.0',binaryPath:'/usr/local/bin/claude',binarySha256:'not-a-hash',attestation:CLI_ADAPTER_ATTESTATION},
    {catalogId:'claude-code',version:'1.0.0',binaryPath:'/usr/local/bin/claude',binarySha256:'b'.repeat(64),attestation:'vendor-authentic'},
    {catalogId:'claude-code',version:'1.0.0',binaryPath:'/usr/local/bin/claude',binarySha256:'b'.repeat(64),attestation:CLI_ADAPTER_ATTESTATION,extra:'no'},
  ]) {
    const h=harness();
    assert.equal(await h.verify({...profile(),cliAdapter}),false);
    assert.equal(h.calls.length,0);
  }
});
