// ECharts itself: its self-contained ESM build, which imports nothing. The package carries its own
// copy beside the modules (VENDORED in scripts/build.ts), so people need not install ECharts with
// its browser builds; the repository reads it from the devDependency, which has no copy beside
// src/. The build registers every chart type and component, so nothing needs registering here.
import { existsSync, readFileSync } from "node:fs";

/**
 * The carried copy of ECharts' build.
 * @internal exported for the test that the build copies it here
 */
export const VENDORED_ECHARTS = new URL(
  "../../../vendor/echarts/echarts.esm.min.mjs",
  import.meta.url,
);

/** Where ECharts' build is: the package's copy, or the repository's devDependency. */
function echartsFile(): string {
  if (existsSync(VENDORED_ECHARTS)) return VENDORED_ECHARTS.href;
  try {
    return import.meta.resolve("echarts/dist/echarts.esm.min");
  } catch {
    // an installed package without its copy: say so, not that a package is missing
    throw new Error("The package lacks ECharts' build, dist/vendor/echarts/echarts.esm.min.mjs.");
  }
}

/**
 * zrender's LRU cache, which ECharts uses for the width of each text it measures, keys a plain
 * object with the text. A label such as `__proto__` or `toString` then meets the names every
 * object inherits. zrender fixed this after its 6.1.0 release
 * (https://github.com/ecomfe/zrender/commit/06d2d88f): until ECharts ships that release, the
 * loader gives the cache an object without a prototype, in which every text is a plain key.
 */
const LRU_MAP = "this._map={}";
const LRU_MAPS = 2; // the constructor and clear()

/**
 * ECharts' build with the LRU cache keyed by plain names, or an error when the build changed: a
 * new ECharts then needs this checked, and dropped once zrender's fix is in it.
 * @internal exported for its test
 */
export function plainNames(source: string): string {
  const found = source.split(LRU_MAP).length - 1;
  if (found !== LRU_MAPS) {
    throw new Error(
      `ECharts' build has ${String(found)} LRU caches where ${String(LRU_MAPS)} were expected; ` +
        "check plainNames in src/engine/charts/echarts/library.ts against this version.",
    );
  }
  return source.replaceAll(LRU_MAP, "this._map=Object.create(null)");
}

// loaded once, when the renderer loads, so that drawing a chart stays one synchronous call
const source = plainNames(readFileSync(new URL(echartsFile()), "utf8"));
const echarts = (await import(
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
)) as typeof import("echarts/core");

export const { init, setPlatformAPI } = echarts;
