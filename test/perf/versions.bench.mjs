/**
 * Cross-version runtime bench: every published v-surfer plus the local build, each in a
 * real Chromium with its own stylesheet, driven through the same four scenarios.
 * Throwaway harness — run from the repo root so `vue` resolves.
 */
import * as esbuild from 'esbuild';
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const OUT =
  '/private/tmp/claude-501/-Users-ipesic-Projects-v-surfer/8d076795-3792-42cc-bff4-3125a7e85f97/scratchpad/perf';
mkdirSync(OUT, { recursive: true });

const ALL_VERS = [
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
// `node test/perf/versions.bench.mjs 1.8.0 HEAD` narrows the run to those builds.
const VERS = process.argv.slice(2).length ? process.argv.slice(2) : ALL_VERS;
const pkg = (v) =>
  v === 'HEAD' ? path.resolve('dist') : path.resolve(`node_modules/.perf/${v}/package`);

const DRIVER = (dist) => `
import { createApp, h, nextTick } from 'vue';
import * as S from ${JSON.stringify(dist + '/vue.mjs')};

const COUNT = 60;
const tick = () => new Promise((r) => requestAnimationFrame(() => r()));

function mount(params = {}, chrome = [], auto = false) {
  const el = document.createElement('div');
  el.style.cssText = 'width:600px;height:300px';
  document.body.appendChild(el);
  let host = null;
  const app = createApp({
    render: () => h(S.Surfer, {
      slidesPerView: 5, spaceBetween: 10, speed: 0, threshold: 0,
      style: { width: '100%', height: '100%' },
      onReady: (h2) => { host = h2; },
      ...params,
    }, { default: () => [
      ...Array.from({ length: COUNT }, (_, i) =>
        h(S.Item, { data: i, key: i }, { default: () => h('div', {
          style: auto
            ? 'width:' + (100 + (i % 4) * 30) + 'px;height:100%;background:#ccd'
            : 'width:100%;height:100%;background:#ccd',
        }, String(i)) })),
      ...chrome,
    ] }),
  });
  app.mount(el);
  return { el, app, host: () => host, kill: () => { app.unmount(); el.remove(); } };
}

// Deterministic counter: every inline-style write the kit makes, by property. Chromium
// resolves CSS properties through a named-property handler rather than accessors on
// CSSStyleDeclaration.prototype, so the only place to hook is the style getter itself.
const WRITES = {};
const bump = (k) => { WRITES[k] = (WRITES[k] || 0) + 1; };
(() => {
  const d = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'style');
  Object.defineProperty(HTMLElement.prototype, 'style', {
    ...d,
    get() {
      const s = d.get.call(this);
      return new Proxy(s, {
        set(t, k, v) { bump(String(k)); t[k] = v; return true; },
        get(t, k) {
          const val = t[k];
          if (typeof val !== 'function') return val;
          if (k === 'setProperty') return (n, ...r) => { bump('setProperty:' + n); return t.setProperty(n, ...r); };
          if (k === 'removeProperty') return (n) => { bump('removeProperty'); return t.removeProperty(n); };
          return val.bind(t);
        },
      });
    },
  });
})();
const resetWrites = () => { for (const k of Object.keys(WRITES)) delete WRITES[k]; };
const totalWrites = () => Object.values(WRITES).reduce((a, b) => a + b, 0);

const fire = (type, x, target) => target.dispatchEvent(new PointerEvent(type, {
  pointerId: 1, clientX: x, clientY: 150, bubbles: true, cancelable: true,
}));

/** Median of the timed reps, warmups discarded. */
async function bench(fn, reps = 5, warmup = 2) {
  const out = [];
  for (let i = 0; i < warmup + reps; i++) {
    const t = await fn();
    if (i >= warmup) out.push(t);
  }
  out.sort((a, b) => a - b);
  return out[Math.floor(out.length / 2)];
}

async function mountScenario(params = {}, auto = false) {
  const t0 = performance.now();
  const m = mount(params, [], auto);
  await nextTick(); await tick(); await nextTick();
  void m.el.offsetWidth;
  const t = performance.now() - t0;
  m.kill();
  return t;
}

async function dragScenario(params = {}, chrome = [], MOVES = 300, auto = false) {
  const m = mount(params, chrome, auto);
  await nextTick(); await tick(); await nextTick();
  const container = m.el.querySelector('.v-surfer');
  const t0 = performance.now();
  fire('pointerdown', 500, container);
  for (let i = 1; i <= MOVES; i++) {
    fire('pointermove', 500 - (i % 120) * 3, document);
    await nextTick();
    void m.el.offsetWidth; // force the style/layout the writes just invalidated
  }
  fire('pointerup', 200, document);
  const t = performance.now() - t0;
  m.kill();
  return t;
}

async function navScenario() {
  const m = mount({ loop: true });
  await nextTick(); await tick(); await nextTick();
  const h2 = m.host();
  const t0 = performance.now();
  for (let i = 0; i < 150; i++) {
    (h2.next ? h2.next() : h2.engine.slideNext());
    await nextTick();
    void m.el.offsetWidth;
  }
  const t = performance.now() - t0;
  m.kill();
  return t;
}

/** Style writes for a fixed 40-move drag — same input for every version. */
async function writeScenario(params = {}, chrome = [], auto = false) {
  const m = mount(params, chrome, auto);
  await nextTick(); await tick(); await nextTick();
  const container = m.el.querySelector('.v-surfer');
  resetWrites();
  fire('pointerdown', 500, container);
  for (let i = 1; i <= 40; i++) { fire('pointermove', 500 - i * 3, document); await nextTick(); }
  fire('pointerup', 380, document);
  await nextTick();
  const snap = { ...WRITES, TOTAL: totalWrites() };
  m.kill();
  return snap;
}

window.__bench = async () => {
  const r = {};
  r.mount = await bench(mountScenario, 5, 2);
  r.drag = await bench(() => dragScenario(), 5, 2);
  r.nav = await bench(navScenario, 5, 2);
  const cf = S.EffectCoverflowModule
    ? await bench(() => dragScenario({ modules: [S.EffectCoverflowModule] }, [h(S.EffectCoverflow)], 200), 5, 2)
    : null;
  r.coverflowDrag = cf;
  // slidesPerView:'auto': every slide is measured individually, and one style object is
  // shared by all of them — a different render AND a different measure path.
  r.autoMount = await bench(() => mountScenario({ slidesPerView: 'auto' }, true), 5, 2);
  r.autoDrag = await bench(() => dragScenario({ slidesPerView: 'auto' }, [], 300, true), 5, 2);
  r.writesPlain = await writeScenario();
  r.writesAuto = await writeScenario({ slidesPerView: 'auto' }, [], true);
  r.writesCoverflow = S.EffectCoverflowModule
    ? await writeScenario({ modules: [S.EffectCoverflowModule] }, [h(S.EffectCoverflow)])
    : null;
  return r;
};
window.__ready = true;
`;

const browser = await chromium.launch();
const results = {};
const PASSES = 3;
for (let pass = 0; pass < PASSES; pass++)
  for (const v of VERS) {
    const dir = pkg(v);
    const bundle = await esbuild.build({
      stdin: { contents: DRIVER(dir), resolveDir: process.cwd(), loader: 'js' },
      bundle: true,
      format: 'esm',
      platform: 'browser',
      write: false,
      logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"production"' },
    });
    const js = bundle.outputFiles[0].text;
    const css = readFileSync(path.join(dir, 'vue.css'), 'utf8');
    const html = `<!doctype html><meta charset=utf8><style>${css}</style><body><script type="module">${js}</script>`;
    const file = path.join(OUT, `bench-${v}.html`);
    writeFileSync(file, html);

    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e).split('\n')[0]));
    await page.goto('file://' + file);
    await page.waitForFunction('window.__ready === true', null, { timeout: 15000 });
    const r = await page.evaluate('window.__bench()');
    const prev = results[v] ?? {};
    for (const k of Object.keys(r)) {
      if (r[k] == null) {
        prev[k] = prev[k] ?? null;
        continue;
      }
      if (typeof r[k] === 'object') {
        prev[k] = r[k];
        continue;
      } // counts are deterministic
      prev[k] = prev[k] == null ? r[k] : Math.min(prev[k], r[k]); // min across passes
    }
    if (errs.length) prev.errors = errs.slice(0, 2);
    results[v] = prev;
    await page.close();
    console.error(`pass ${pass + 1} ${v}`);
  }
await browser.close();

const keys = ['mount', 'drag', 'nav', 'coverflowDrag', 'autoMount', 'autoDrag'];
const base = results['1.0.0'];
const pad = (s, n) => String(s).padStart(n);
console.log(`${'ver'.padEnd(6)}` + keys.map((k) => pad(k, 20)).join(''));
for (const v of VERS) {
  const r = results[v];
  console.log(
    v.padEnd(6) +
      keys
        .map((k) => {
          if (r[k] == null) return pad('—', 20);
          const d = (r[k] / base[k] - 1) * 100;
          return pad(`${r[k].toFixed(1)}ms ${d >= 0 ? '+' : ''}${d.toFixed(0)}%`, 20);
        })
        .join('') +
      (r.errors ? '  ERR: ' + r.errors.join(' | ') : ''),
  );
}
console.log();
console.log('style writes for one fixed 40-move drag (60 slides) — deterministic');
const cols = [
  'transform',
  'opacity',
  'zIndex',
  'transitionDuration',
  'transitionTimingFunction',
  'TOTAL',
];
for (const which of ['writesPlain', 'writesAuto', 'writesCoverflow']) {
  console.log('  ' + which);
  console.log('    ' + 'ver'.padEnd(6) + cols.map((c) => pad(c.slice(0, 12), 14)).join(''));
  for (const v of VERS) {
    const w = results[v][which];
    if (!w) {
      console.log('    ' + v.padEnd(6) + '  —');
      continue;
    }
    console.log('    ' + v.padEnd(6) + cols.map((c) => pad(w[c] ?? 0, 14)).join(''));
  }
}
writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
