import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

// The shipped declarations as a consumer's type-checker sees them (run `pnpm build` first).
// Under `moduleResolution: nodenext` — how Nuxt checks nuxt.config.ts — a relative import in an
// ESM package resolves only with an extension; one that doesn't silently types as `any`.

const root = resolve(__dirname, '../..');
const dist = resolve(root, 'dist');
const tsc = resolve(root, 'node_modules/typescript/bin/tsc');
// Includes the bare directory forms (`import('..')`), which nodenext rejects outright.
const RELATIVE_SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(\s*)(['"])(\.\.?(?:\/[^'"]*)?)\1/g;

function listDts(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return listDts(path);
    return e.name.endsWith('.d.ts') ? [path] : [];
  });
}

// Every misuse below is an error only while its import is typed: were the import `any`,
// the directive itself fails (TS2578, unused @ts-expect-error).
const CONSUMER = `import { Surfer, Item, NavigationModule } from 'v-surfer';
import surferNuxt, { type VSurferModuleOptions } from 'v-surfer/nuxt';
import 'v-surfer/css';
import 'v-surfer/css/effect-drum';

// @ts-expect-error a component is not a number
export const surfer: number = Surfer;
// @ts-expect-error a component is not a number
export const item: number = Item;
// @ts-expect-error a module definition is not a number
export const nav: number = NavigationModule;
// @ts-expect-error the Nuxt module is not a number
export const mod: number = surferNuxt;
// @ts-expect-error prefix is a string
export const badOptions: VSurferModuleOptions = { prefix: 123 };
export const options: VSurferModuleOptions = { prefix: 'Carousel', effects: ['drum'] };
`;

describe('shipped declarations resolve for every consumer (run `pnpm build` first)', () => {
  it('every relative import in dist names a .js twin of a shipped .d.ts', () => {
    const broken: string[] = [];
    for (const file of listDts(dist)) {
      for (const [, , spec] of readFileSync(file, 'utf8').matchAll(RELATIVE_SPECIFIER)) {
        const declaration = resolve(dirname(file), spec!.replace(/\.js$/, '.d.ts'));
        if (!spec!.endsWith('.js') || !existsSync(declaration)) {
          broken.push(`${file.slice(dist.length + 1)}: '${spec}'`);
        }
      }
    }
    expect(broken).toEqual([]);
  });

  describe.each(['nodenext', 'bundler'] as const)('a %s consumer', (resolution) => {
    let project: string;

    beforeAll(() => {
      project = mkdtempSync(join(tmpdir(), `v-surfer-${resolution}-`));
      const modules = join(project, 'node_modules');
      mkdirSync(join(modules, '@nuxt'), { recursive: true });
      symlinkSync(dist, join(modules, 'v-surfer'), 'dir');
      symlinkSync(realpathSync(join(root, 'node_modules/vue')), join(modules, 'vue'), 'dir');
      symlinkSync(
        realpathSync(join(root, 'node_modules/@nuxt/schema')),
        join(modules, '@nuxt/schema'),
        'dir',
      );
      writeFileSync(join(project, 'package.json'), '{ "private": true, "type": "module" }\n');
      writeFileSync(
        join(project, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: {
            target: 'ES2022',
            lib: ['ES2022', 'DOM'],
            module: resolution === 'nodenext' ? 'NodeNext' : 'ESNext',
            moduleResolution: resolution,
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            noUncheckedSideEffectImports: true,
            types: [],
          },
          files: ['consumer.ts'],
        }),
      );
      writeFileSync(join(project, 'consumer.ts'), CONSUMER);
    });

    afterAll(() => rmSync(project, { recursive: true, force: true }));

    it('types the kit, the Nuxt module and its options', () => {
      const run = spawnSync(process.execPath, [tsc, '-p', project], { encoding: 'utf8' });
      expect(run.stdout + run.stderr).toBe('');
      expect(run.status).toBe(0);
    }, 30_000);
  });
});
