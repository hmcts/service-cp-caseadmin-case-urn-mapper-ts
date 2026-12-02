// Writes the createdAt values for InstantCompare.java: the 87 recorded cases, the boundary cases
// added on 2 December 2026, and 600 generated ISO-8601 strings and numbers (fixed seed) that mix
// valid and invalid fields around the calendar, offset, 24:00, leap-second and Instant-range edges.
import { writeFileSync } from 'node:fs';
import { boundaryCreatedAtCases, recordedCreatedAtCases } from '../created-at-cases.js';

let seed = 20261202;
function random(): number {
  // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
const int = (lo: number, hi: number) => lo + Math.floor(random() * (hi - lo + 1));
const pad = (n: number, width = 2) => String(n).padStart(width, '0');

function year(): string {
  return pick([
    () => pad(int(0, 9999), 4),
    () => `-${pad(int(0, 9999), 4)}`,
    () => `+${int(10000, 99999)}`,
    () => `+${pad(int(0, 2025), 4)}`,
    () => pick(['0000', '-0000', '+00000', '-00000', '-0001', '-0004', '-0100', '-0400', '2000', '1900', '2024']),
    () => pick(['+', '-']) + pick(['999999999', '1000000000', '1000000001', '0999999999', '9999999999']),
    () => String(int(10000, 99999)),
  ])();
}
function zone(): string {
  return pick([
    () => pick(['Z', 'z', '+00', '+0000', '+00:00', '-00:00', '-0000', '+00:00:00']),
    () => `${pick(['+', '-'])}${pad(int(0, 19))}:${pad(pick([0, 0, 30, 59, 60]))}`,
    () => `${pick(['+', '-'])}${pad(int(0, 18))}:${pad(int(0, 59))}:${pad(pick([0, 1, 30, 59, 60]))}`,
    () => `${pick(['+', '-'])}${pad(int(0, 18))}${pad(int(0, 59))}`,
    () => `${pick(['+', '-'])}${pad(int(0, 18))}`,
    () => '',
  ])();
}
function isoString(): string {
  const month = pick([1, 2, 2, 12, 12, int(0, 13)]);
  const day = pick([1, 28, 29, 30, 31, int(0, 32)]);
  const hour = pick([0, 23, 24, int(0, 25)]);
  const minute = pick([0, 59, int(0, 60)]);
  const second = pick([0, 59, 60, int(0, 60)]);
  const fraction = pick(['', '', '.', '.0', '.5', '.000000000', '.999999999', '.1234567891']);
  return `${year()}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(second)}${fraction}${zone()}`;
}
function numeric(): string {
  const n = pick(['31556889864403199', '31556889864403200', '-31557014167219200', '-31557014167219201']);
  return pick([
    () => n,
    () => `${n}.5`,
    () => `${n.slice(0, -1)}.${int(0, 9)}e1`,
    () => JSON.stringify(pick([n, ` ${n} `, `${n}.`, `+${n}`])),
    () => String(int(-1e9, 1e9)),
  ])();
}

const generated: [string, string][] = [];
for (let i = 0; i < 500; i++) generated.push([`generated iso ${i}`, JSON.stringify(isoString())]);
for (let i = 0; i < 100; i++) generated.push([`generated number ${i}`, numeric()]);

const lines = [
  '# name\tJSON source of the createdAt value',
  ...[...recordedCreatedAtCases, ...boundaryCreatedAtCases].map(([name, value]) => `${name}\t${value}`),
  ...generated.map(([name, value]) => `${name}\t${value}`),
];
writeFileSync(process.argv[2]!, `${lines.join('\n')}\n`);
