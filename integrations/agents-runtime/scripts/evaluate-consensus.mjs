import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {heuristicSynthesis} from '../src/consensus.js';

const raw = await readFile(new URL('../evaluation/consensus-v1.json', import.meta.url));
const dataset = JSON.parse(raw);
const results = dataset.cases.map(({id, split, responses}) => {
  const result = heuristicSynthesis(responses);
  return {id, split, agreement: result.agreement, common: result.common_claims.length,
    contradictions: result.contradictions.length, divergences: result.possible_divergences.length,
    unverified: result.unverified_claims.length};
});
process.stdout.write(JSON.stringify({datasetVersion: dataset.version,
  datasetSha256: createHash('sha256').update(raw).digest('hex'),
  method: 'local deterministic fixtures', results}, null, 2) + '\n');
