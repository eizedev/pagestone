// ECharts itself: its self-contained ESM build, which imports nothing. The package carries its own
// copy beside the modules (VENDORED in scripts/build.ts), so people need not install ECharts with
// its browser builds; the repository reads it from the devDependency, which has no copy beside
// src/. The build registers every chart type and component, so nothing needs registering here.
import { existsSync } from "node:fs";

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

// loaded once, when the renderer loads, so that drawing a chart stays one synchronous call
const echarts = (await import(echartsFile())) as typeof import("echarts/core");

export const { init, setPlatformAPI } = echarts;
