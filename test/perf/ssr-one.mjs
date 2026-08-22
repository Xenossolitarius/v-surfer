/**
 * One version's SSR cost, measured in its OWN process — the driver (ssr-ab.mjs) launches
 * one of these per version per round.
 *
 * Two v-surfer builds in one process share every Vue function they call, so their inline
 * caches go polymorphic and each distorts the other. At sub-millisecond renders that noise
 * is larger than the difference being measured, which is why this is a separate process.
 *
 *   node test/perf/ssr-one.mjs <version|HEAD> [count]
 */
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import path from 'node:path';

const [version, countArg] = process.argv.slice(2);
const COUNT = Number(countArg ?? 2000);
const dist =
  version === 'HEAD'
    ? path.resolve('dist/vue.mjs')
    : path.resolve(`node_modules/.perf/${version}/package/vue.mjs`);
const S = await import(dist);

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

const render = ({ props, content }) =>
  renderToString(
    createSSRApp({
      render: () =>
        h(
          S.Surfer,
          { spaceBetween: 10, ...props },
          {
            default: () =>
              Array.from({ length: COUNT }, (_, i) =>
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
    }),
  );

const out = { version, count: COUNT };
for (const [name, shape] of Object.entries(SHAPES)) {
  for (let i = 0; i < 5; i++) await render(shape); // warm this shape's call sites
  const samples = [];
  for (let b = 0; b < 12; b++) {
    const t0 = performance.now();
    for (let i = 0; i < 5; i++) await render(shape);
    samples.push((performance.now() - t0) / 5);
  }
  samples.sort((a, b) => a - b);
  out[name] = { min: samples[0], median: samples[Math.floor(samples.length / 2)] };
  out[`${name}Bytes`] = (await render(shape)).length;
}
process.stdout.write(JSON.stringify(out));
