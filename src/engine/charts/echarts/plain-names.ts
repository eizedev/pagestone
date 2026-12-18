// zrender's LRU cache, which ECharts uses for the width of each text it measures, keys a plain
// object with the text, so a label such as `__proto__` or `toString` meets the names every object
// inherits. zrender changed the cache after its 6.1.0 release, so not in ECharts 6.1.0
// (https://github.com/ecomfe/zrender/commit/06d2d88f). Until an ECharts release brings that
// change, ECharts' build gets an object without a prototype there, in which every text is a plain
// key: scripts/build.ts writes the package's copy with it, and library.ts applies it to the
// repository's devDependency, which has no copy beside src/.

const LRU_MAP = "this._map={}";
const LRU_MAPS = 2; // the constructor and clear()

/**
 * ECharts' build with the LRU cache keyed by plain names, or an error when the build changed: a
 * new ECharts then needs this checked, and dropped once zrender's change is in it.
 */
export function plainNames(source: string): string {
  const found = source.split(LRU_MAP).length - 1;
  if (found !== LRU_MAPS) {
    throw new Error(
      `ECharts' build has ${String(found)} LRU caches where ${String(LRU_MAPS)} were expected; ` +
        "check plainNames in src/engine/charts/echarts/plain-names.ts against this version.",
    );
  }
  return source.replaceAll(LRU_MAP, "this._map=Object.create(null)");
}
