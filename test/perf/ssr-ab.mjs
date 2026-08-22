/**
 * SSR A/B driver: runs ssr-one.mjs in a fresh process per version per round, alternating
 * the order each round so machine drift cannot settle on one side. Reports the min across
 * rounds (the robust estimate for CPU-bound work) and the median of medians beside it.
 *
 *   node test/perf/ssr-ab.mjs [count] [rounds] [versions...]
 */
import { execFileSync } from 'node:child_process';

const count = Number(process.argv[2] ?? 2000);
const rounds = Number(process.argv[3] ?? 5);
const versions = process.argv.slice(4).length ? process.argv.slice(4) : ['1.8.0', 'HEAD'];

const run = (v) =>
  JSON.parse(
    execFileSync(process.execPath, ['test/perf/ssr-one.mjs', v, String(count)], {
      encoding: 'utf8',
      env: { ...process.env, NODE_ENV: 'production' },
    }),
  );

const shapes = ['plain', 'bare', 'auto', 'virtual', 'autoVirtual'];
const acc = Object.fromEntries(
  versions.map((v) => [
    v,
    Object.fromEntries(shapes.map((s) => [s, { min: Infinity, medians: [] }])),
  ]),
);
const bytes = {};

for (let r = 0; r < rounds; r++) {
  const order = r % 2 === 0 ? versions : [...versions].reverse();
  for (const v of order) {
    const out = run(v);
    for (const s of shapes) {
      acc[v][s].min = Math.min(acc[v][s].min, out[s].min);
      acc[v][s].medians.push(out[s].median);
    }
    bytes[v] = Object.fromEntries(shapes.map((s) => [s, out[`${s}Bytes`]]));
  }
  process.stderr.write(`round ${r + 1}/${rounds}\n`);
}

const mid = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const pad = (s, n) => String(s).padStart(n);
console.log(`SSR, ${count} slides, ${rounds} rounds, one process per measurement (production Vue)`);
console.log(
  'shape'.padEnd(13) + versions.map((v) => pad(`${v} min / med`, 26)).join('') + pad('Δ min', 10),
);
for (const s of shapes) {
  const cells = versions.map((v) =>
    pad(`${acc[v][s].min.toFixed(3)} / ${mid(acc[v][s].medians).toFixed(3)}ms`, 26),
  );
  const a = acc[versions[0]][s].min;
  const b = acc[versions[versions.length - 1]][s].min;
  const d = ((b / a - 1) * 100).toFixed(1);
  console.log(s.padEnd(13) + cells.join('') + pad(`${d >= 0 ? '+' : ''}${d}%`, 10));
}
console.log();
for (const v of versions) {
  console.log(
    `${v.padEnd(7)} emitted HTML: ` +
      shapes.map((s) => `${s} ${(bytes[v][s] / 1024).toFixed(1)}K`).join('  '),
  );
}
