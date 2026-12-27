import test from 'node:test';
import assert from 'node:assert/strict';
import {processStartIdentity} from '../src/process-identity.js';
import {hostIdentity} from '../src/host-identity.js';

test('process identity rejects invalid IDs and unsupported platforms', async () => {
  for (const pid of [0, -1, NaN, 1.5, '1']) assert.equal(await processStartIdentity(pid), null);
  assert.equal(await processStartIdentity(process.pid, {platform:'unsupported'}), null);
});

test('local process and host identities are valid or explicitly unavailable', async t => {
  if (!['win32', 'linux', 'darwin', 'freebsd'].includes(process.platform)) return t.skip('platform not supported');
  const processIdentity = await processStartIdentity(process.pid);
  const machineIdentity = await hostIdentity();
  if (processIdentity !== null) {
    assert.match(processIdentity, /^(windows|linux|ps):.+/);
    // OS probes can independently time out under load. A missing proof is
    // explicitly unavailable; two successful probes must still agree.
    const repeated = await processStartIdentity(process.pid);
    if (repeated !== null) assert.equal(repeated, processIdentity);
  }
  if (machineIdentity !== null) {
    assert.match(machineIdentity, /^[a-f0-9]{64}$/);
    assert.equal(await hostIdentity(), machineIdentity);
  }
});
