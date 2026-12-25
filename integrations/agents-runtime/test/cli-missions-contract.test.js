import test from 'node:test';
import assert from 'node:assert/strict';
import {missionLifecycle} from '../src/cli-missions.js';

class UsageError extends Error {}
const dependencies = () => ({UsageError, EXIT:{OK:0, PROBLEMS:1}, validId:()=>{}, config:()=>({}),
  exactIds:async()=>{}, print:()=>{}, services:async()=>({memory:{close(){}}, router:{}})});

test('mission CLI rejects missing arguments and unconfirmed execution before opening services', async () => {
  const deps = dependencies();
  deps.services = async () => { throw Error('services must not open'); };
  for (const [args, opts] of [[['start'], {}], [['start','p','m'], {goal:'g'}],
    [['start','p','m'], {goal:'g',yes:true,'max-iterations':'21'}], [['status'], {}], [['unknown'], {}]]) {
    await assert.rejects(missionLifecycle(args, opts, {env:{}}, deps), UsageError);
  }
});

test('mission CLI status closes memory on validation failure', async () => {
  let closed = false;
  const deps = dependencies();
  deps.services = async()=>({memory:{close(){closed=true}}});
  deps.exactIds = async()=>{throw Error('unknown project')};
  await assert.rejects(missionLifecycle(['status','job','p','m'], {}, {env:{}}, deps), /unknown project/);
  assert.equal(closed, true);
});
