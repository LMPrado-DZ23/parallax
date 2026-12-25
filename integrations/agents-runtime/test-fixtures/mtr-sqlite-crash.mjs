import {SQLiteMemory} from '../src/sqlite-memory.js';

const [file, serializedRecord] = process.argv.slice(2);
if (!file || !serializedRecord) process.exit(72);

const memory = new SQLiteMemory(file);
// This isolated fixture tests SQLite rollback inside the transaction. Avoid leaving
// a filesystem project lock behind when the child deliberately exits.
memory.withProjectLock = (_projectId, _missionId, fn) => fn();
const transaction = memory.transaction.bind(memory);
memory.transaction = fn => transaction(() => {
  const result = fn();
  process.exit(73);
  return result;
});
await memory.reconcileMissionTask(JSON.parse(serializedRecord));
process.exit(74);
