/**
 * SSR render cost, across every published v-surfer plus the local build.
 *
 * Server rendering is DOM-free, so this runs in plain Node — no browser, far less noise
 * than the client bench. One render = one request: a fresh app, a fresh engine, one
 * renderToString. Five shapes, because they take materially different paths:
 *
 *   plain      slidesPerView: 3, content slides (the SlideRoot path — what apps write)
 *   bare       the same, with empty <Item>s (the plain-element path)
 *   auto       slidesPerView: 'auto' — one shared style object, no measured sizes
 *   virtual    only the active window is emitted, whatever the slide count
 *   autoVirtual  'auto' + virtualAutoSlidesPerView, the window sized by the estimate
 *
 * Run from the repo root: node test/perf/ssr.bench.mjs
 */
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import path from 'node:path';

const VERS = [
  '1.0.0',
  '1.1.0',
  '1.2.0',
  '1.3.0',
  '1.3.1',
  '1.4.0',
  '1.5.0',
  '1.6.0',
  '1.7.0',
  '1.8.0',
  'HEAD',
];
const distOf = (v) =>
  v === 'HEAD'
    ? path.resolve('dist/vue.mjs')
    : path.resolve(`node_modules/.perf/${v}/package/vue.mjs`);

const COUNT = 200;

const SHAPES = {
  plain: { props: { slidesPerView: 3 }, content: true },
  bare: { props: { slidesPerView: 3 }, content: false },
  auto: { props: { slidesPerView: 'auto' }, content: true },
  virtual: { props: { slidesPerView: 1, virtual: true }, content: true },
  autoVirtual: {
    props: { slidesPerView: 'auto', virtual: true, virtualAutoSlidesPerView: 3 },
    content: true,
  },
};

function render(S, shape, count) {
  const { props, content } = shape;
  const app = createSSRApp({
    render: () =>
      h(
        S.Surfer,
        { spaceBetween: 10, ...props },
        {
          default: () =>
            Array.from({ length: count }, (_, i) =>
              content
                ? h(
                    S.Item,
                    { data: i, key: i },
                    { default: () => h('div', { class: 'box' }, `${i}`) },
                  )
                : h(S.Item, { data: i, key: i }),
            ),
        },
      ),
  });
  return renderToString(app);
}

/** ms per render for one batch. */
async function batchOf(S, shape, count, batch) {
  const t0 = performance.now();
  for (let i = 0; i < batch; i++) await render(S, shape, count);
  return (performance.now() - t0) / batch;
}

const names = Object.keys(SHAPES);
const results = {};
const mods = {};
for (const v of VERS) {
  mods[v] = await import(distOf(v));
  results[v] = {};
}

// Warm every version first, then interleave the timed passes: measuring one version to
// completion before the next hands the first one all of the JIT warm-up cost.
const BATCH = 40;
const PASSES = 11;
for (const v of VERS)
  for (const n of names) {
    try {
      await batchOf(mods[v], SHAPES[n], COUNT, 5);
    } catch {
      /* reported below */
    }
  }
for (let pass = 0; pass < PASSES; pass++) {
  // Rotate the order every pass: a fixed order penalises whoever runs late in it, and
  // taking the min across passes cannot undo a bias that is present in every pass.
  const order = [...VERS.slice(pass % VERS.length), ...VERS.slice(0, pass % VERS.length)];
  for (const v of order) {
    for (const n of names) {
      try {
        const ms = await batchOf(mods[v], SHAPES[n], COUNT, BATCH);
        results[v][n] = results[v][n] == null ? ms : Math.min(results[v][n], ms);
      } catch (e) {
        results[v][n] = null;
        results[v][`${n}Err`] = String(e).split('\n')[0].slice(0, 70);
      }
    }
  }
  process.stderr.write(`pass ${pass + 1}\n`);
}
for (const v of VERS) {
  results[v].bytes = {};
  for (const n of names) {
    try {
      results[v].bytes[n] = (await render(mods[v], SHAPES[n], COUNT)).length;
    } catch {
      results[v].bytes[n] = null;
    }
  }
}

const base = results['1.0.0'];
const pad = (s, n) => String(s).padStart(n);
console.log(
  `ms per SSR render, ${COUNT} slides (min of ${PASSES} interleaved passes x ${BATCH} renders)`,
);
console.log('ver'.padEnd(7) + names.map((n) => pad(n, 20)).join(''));
for (const v of VERS) {
  console.log(
    v.padEnd(7) +
      names
        .map((n) => {
          const x = results[v][n];
          if (x == null) return pad('ERR', 20);
          const d = ((x / base[n] - 1) * 100).toFixed(0);
          return pad(`${x.toFixed(2)}ms ${d >= 0 ? '+' : ''}${d}%`, 20);
        })
        .join(''),
  );
}
console.log();
console.log(`emitted HTML, ${COUNT} slides (KB)`);
console.log('ver'.padEnd(7) + names.map((n) => pad(n, 20)).join(''));
for (const v of VERS) {
  console.log(
    v.padEnd(7) +
      names
        .map((n) => {
          const b = results[v].bytes[n];
          return pad(b == null ? 'ERR' : `${(b / 1024).toFixed(1)}K`, 20);
        })
        .join(''),
  );
}
for (const v of VERS) {
  for (const n of names) {
    if (results[v][`${n}Err`]) console.log(`  ${v} ${n}: ${results[v][`${n}Err`]}`);
  }
}

// A/B: 1.8.0 vs HEAD, alternating batches so drift cancels rather than accumulating on
// whichever ran second. This is the only comparison the perf of THIS change turns on.
console.log();
console.log('A/B 1.8.0 vs HEAD (alternating batches, min of each)');
for (const n of names) {
  let a = Infinity;
  let b = Infinity;
  for (let i = 0; i < 12; i++) {
    if (i % 2 === 0) {
      a = Math.min(a, await batchOf(mods['1.8.0'], SHAPES[n], COUNT, BATCH));
      b = Math.min(b, await batchOf(mods.HEAD, SHAPES[n], COUNT, BATCH));
    } else {
      b = Math.min(b, await batchOf(mods.HEAD, SHAPES[n], COUNT, BATCH));
      a = Math.min(a, await batchOf(mods['1.8.0'], SHAPES[n], COUNT, BATCH));
    }
  }
  const d = ((b / a - 1) * 100).toFixed(1);
  console.log(
    `  ${n.padEnd(12)} 1.8.0 ${a.toFixed(3)}ms   HEAD ${b.toFixed(3)}ms   ${d >= 0 ? '+' : ''}${d}%`,
  );
}
