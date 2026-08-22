/**
 * `overflow: clip` (what <Surfer> writes) vs `overflow: hidden` (what it wrote before
 * v1.5.0), on the same build, same page, same input.
 *
 * `hidden` makes the container a scroll container — a scrollable area, and in Blink
 * possibly a compositor scrolling node; `clip` is a pure clip with no scrollport. The
 * counter-argument is that composited scrollers get cull-rect treatment, which could make
 * paint cheaper. So: measure, and measure the main thread rather than only JS — the CDP
 * metrics carry style and layout time, which is where a clipping difference would land.
 *
 * The forced variant uses a stylesheet `!important` rule, which beats the inline style the
 * render writes on every commit.
 *
 *   node test/perf/overflow.bench.mjs [count] [rounds]
 */
import * as esbuild from 'esbuild';
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const COUNT = Number(process.argv[2] ?? 120);
const ROUNDS = Number(process.argv[3] ?? 6);
const MOVES = 200;
const OUT =
  '/private/tmp/claude-501/-Users-ipesic-Projects-v-surfer/8d076795-3792-42cc-bff4-3125a7e85f97/scratchpad/perf';
mkdirSync(OUT, { recursive: true });

const dist = path.resolve('dist');

const DRIVER = `
import { createApp, h, nextTick } from 'vue';
import * as S from ${JSON.stringify(dist + '/vue.mjs')};

const COUNT = ${COUNT};
const MOVES = ${MOVES};
const tick = () => new Promise((r) => requestAnimationFrame(() => r()));

// Paint-bearing content, so a clipping difference has something to clip: a gradient and a
// shadow per slide mean real paint work rather than flat colour.
const box = (i) => h('div', {
  style: 'width:100%;height:100%;border-radius:8px;box-shadow:0 4px 12px rgba(0,0,0,.35);'
    + 'background:linear-gradient(135deg,#' + (3 + (i % 7)) + '4a' + (6 + (i % 3)) + 'f0,#1b1b28);'
    + 'display:grid;place-items:center;color:#fff;font:600 18px system-ui',
}, String(i));

function mount(params = {}, chrome = []) {
  const el = document.createElement('div');
  el.style.cssText = 'width:700px;height:320px';
  document.body.appendChild(el);
  const app = createApp({
    render: () => h(S.Surfer, {
      slidesPerView: 4, spaceBetween: 12, speed: 0, threshold: 0,
      style: { width: '100%', height: '100%' },
      ...params,
    }, { default: () => [
      ...Array.from({ length: COUNT }, (_, i) => h(S.Item, { data: i, key: i }, { default: () => box(i) })),
      ...chrome,
    ] }),
  });
  app.mount(el);
  return { el, kill: () => { app.unmount(); el.remove(); } };
}

const fire = (type, x, target) => target.dispatchEvent(new PointerEvent(type, {
  pointerId: 1, clientX: x, clientY: 160, bubbles: true, cancelable: true,
}));

/** A drag storm that yields to the compositor every move, so paint actually happens. */
async function dragStorm(params = {}, chrome = []) {
  const m = mount(params, chrome);
  await nextTick(); await tick(); await nextTick();
  const container = m.el.querySelector('.v-surfer');
  window.__overflowSeen = getComputedStyle(container).overflow;
  const t0 = performance.now();
  fire('pointerdown', 600, container);
  for (let i = 1; i <= MOVES; i++) {
    fire('pointermove', 600 - (i % 150) * 3, document);
    await tick(); // one frame per move: style, layout, paint, composite
  }
  fire('pointerup', 200, document);
  const t = performance.now() - t0;
  m.kill();
  return t;
}

window.__bench = async (which) => {
  const chrome = which === 'coverflow' ? [h(S.EffectCoverflow)] : [];
  const params = which === 'coverflow' ? { modules: [S.EffectCoverflowModule] } : {};
  // warm, then three storms — the page is reloaded per round, so this is the whole sample
  await dragStorm(params, chrome);
  const runs = [];
  for (let i = 0; i < 3; i++) runs.push(await dragStorm(params, chrome));
  runs.sort((a, b) => a - b);
  return { wall: runs[0], overflow: window.__overflowSeen };
};
window.__ready = true;
`;

const bundle = await esbuild.build({
  stdin: { contents: DRIVER, resolveDir: process.cwd(), loader: 'js' },
  bundle: true,
  format: 'esm',
  platform: 'browser',
  write: false,
  logLevel: 'silent',
  define: { 'process.env.NODE_ENV': '"production"' },
});
const js = bundle.outputFiles[0].text;
const css = readFileSync(path.join(dist, 'vue.css'), 'utf8');

const page = (force) => {
  const override = force ? `.v-surfer { overflow: ${force} !important }` : '';
  const html = `<!doctype html><meta charset=utf8><style>${css}\n${override}</style><body style="margin:0;background:#0d0d12"><script type="module">${js}</script>`;
  const file = path.join(OUT, `overflow-${force || 'default'}.html`);
  writeFileSync(file, html);
  return 'file://' + file;
};

const VARIANTS = [
  ['clip (as shipped)', page(null)],
  ['hidden (pre-1.5)', page('hidden')],
];

const METRICS = ['RecalcStyleDuration', 'LayoutDuration', 'ScriptDuration', 'TaskDuration'];

const browser = await chromium.launch();
async function once(url, which) {
  const p = await browser.newPage({ viewport: { width: 900, height: 500 } });
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Performance.enable');
  await p.goto(url);
  await p.waitForFunction('window.__ready === true', null, { timeout: 20000 });
  const before = Object.fromEntries(
    (await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]),
  );
  const r = await p.evaluate((w) => window.__bench(w), which);
  const after = Object.fromEntries(
    (await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]),
  );
  await p.close();
  return {
    wall: r.wall,
    overflow: r.overflow,
    ...Object.fromEntries(METRICS.map((k) => [k, (after[k] - before[k]) * 1000])),
  };
}

for (const which of ['slide', 'coverflow']) {
  const acc = VARIANTS.map(() => ({
    wall: [],
    RecalcStyleDuration: [],
    LayoutDuration: [],
    ScriptDuration: [],
    TaskDuration: [],
  }));
  let seen = [];
  for (let r = 0; r < ROUNDS; r++) {
    const order = r % 2 === 0 ? [0, 1] : [1, 0];
    for (const i of order) {
      const out = await once(VARIANTS[i][1], which);
      for (const k of Object.keys(acc[i])) acc[i][k].push(out[k]);
      seen[i] = out.overflow;
    }
    process.stderr.write(`${which} round ${r + 1}/${ROUNDS}\n`);
  }
  const min = (xs) => Math.min(...xs);
  const mid = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  console.log(
    `\n${which}: ${MOVES} rAF-paced moves, ${COUNT} slides, ${ROUNDS} rounds (min | median, ms)`,
  );
  console.log(
    'metric'.padEnd(22) +
      VARIANTS.map(([n]) => `${n}`.padStart(24)).join('') +
      'Δ min'.padStart(10),
  );
  for (const k of ['wall', ...METRICS]) {
    const cells = acc.map((a) => `${min(a[k]).toFixed(1)} | ${mid(a[k]).toFixed(1)}`.padStart(24));
    const d = ((min(acc[1][k]) / min(acc[0][k]) - 1) * 100).toFixed(1);
    console.log(k.padEnd(22) + cells.join('') + `${d >= 0 ? '+' : ''}${d}%`.padStart(10));
  }
  console.log(`computed overflow actually applied: ${seen.join('  vs  ')}`);
}
await browser.close();
