import { describe, it, expectTypeOf } from 'vitest';
import type { ShallowRef } from 'vue';
import type { SurferRouter } from '../../src/vue/use-surfer-route';

// vue-router's Router, reduced to the members useSurferRoute touches but typed exactly as
// vue-router 4/5 declares them (vue-router is not a dependency here). Nuxt apps pass
// `useRouter()`; it has to fit `SurferRouter` without a cast.
type LocationQueryValue = string | null;
type LocationQueryValueRaw = LocationQueryValue | number | undefined;
interface RouteLocationNormalizedLoaded {
  path: string;
  fullPath: string;
  query: Record<string, LocationQueryValue | LocationQueryValue[]>;
  hash: string;
  params: Record<string, string | string[]>;
}
interface RouteLocationAsRelativeGeneric {
  name?: string | symbol;
  params?: Record<string, unknown>;
  path?: undefined;
  query?: Record<string | number, LocationQueryValueRaw | LocationQueryValueRaw[]>;
  hash?: string;
  replace?: boolean;
  force?: boolean;
}
interface RouteLocationAsPathGeneric {
  path: string;
  query?: Record<string | number, LocationQueryValueRaw | LocationQueryValueRaw[]>;
  hash?: string;
}
type RouteLocationRaw = string | RouteLocationAsRelativeGeneric | RouteLocationAsPathGeneric;
interface VueRouterLike {
  readonly currentRoute: Readonly<ShallowRef<RouteLocationNormalizedLoaded>>;
  push(to: RouteLocationRaw): Promise<void | Error | undefined>;
  replace(to: RouteLocationRaw): Promise<void | Error | undefined>;
}

describe('SurferRouter', () => {
  it("accepts vue-router's Router as is", () => {
    expectTypeOf<VueRouterLike>().toExtend<SurferRouter>();
  });
});
