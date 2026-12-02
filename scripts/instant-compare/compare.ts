// Compares InstantCompare.java's results with the TypeScript client's readMapping for each value,
// and prints the comparison: accepted (including an empty value read as null) or rejected.
import { readFileSync } from 'node:fs';
import { readMapping } from '../../src/client/case-urn-mapper-client.js';
import { boundaryCreatedAtCases, recordedCreatedAtCases } from '../created-at-cases.js';

const recorded = new Set(recordedCreatedAtCases.map(([name]) => name));
const boundary = new Set(boundaryCreatedAtCases.map(([name]) => name));
const text = readFileSync(process.argv[2]!, 'utf8').trimEnd().split('\n');
const header = text.filter((line) => line.startsWith('#'));
const rows = text.filter((line) => !line.startsWith('#')).map((line) => line.split('\t'));

const verdict = (result: string) => (result.startsWith('ok:') ? 'accept' : 'reject');
function ts(json: string): string {
  try {
    readMapping(`{"sourceId":"X","targetId":"6c198796-08bb-4803-b456-fa0c29ca6021","createdAt":${json}}`);
    return 'accept';
  } catch {
    return 'reject';
  }
}

type Group = 'recorded' | 'boundary' | 'generated';
const groups: Record<Group, { total: number; matched: number }> = {
  recorded: { total: 0, matched: 0 },
  boundary: { total: 0, matched: 0 },
  generated: { total: 0, matched: 0 },
};
let bootPlainDiffer = 0;
const lines: string[] = [];
for (const [name, json, boot, plain, parse] of rows as [string, string, string, string, string][]) {
  const group: Group = recorded.has(name) ? 'recorded' : boundary.has(name) ? 'boundary' : 'generated';
  const java = verdict(boot);
  const mine = ts(json);
  const same = java === mine;
  groups[group].total++;
  if (same) groups[group].matched++;
  if (verdict(plain) !== java) bootPlainDiffer++;
  lines.push(
    `${same ? 'MATCH ' : 'DIFFER'}  ${group.padEnd(9)}  java ${java.padEnd(6)}  ts ${mine.padEnd(6)}  ${json}` +
      `   [${name}; boot ${boot}; plain ${plain}; Instant.parse ${parse}]`,
  );
}

console.log(header.join('\n'));
for (const [group, { total, matched }] of Object.entries(groups)) {
  console.log(`# ${group}: ${matched}/${total} match`);
}
console.log(`# Boot-configured and default JsonMapper disagree on ${bootPlainDiffer} values`);
console.log(lines.join('\n'));
const differ = Object.values(groups).reduce((n, { total, matched }) => n + total - matched, 0);
process.exit(differ ? 1 : 0);
