// ECharts itself: its self-contained ESM build, which imports nothing. The package carries its own
// copy beside the modules (VENDORED in scripts/build.ts), so people need not install ECharts with
// its browser builds; the repository reads it from the devDependency, which has no copy beside
// src/. Both get plainNames (plain-names.ts): the package's copy when the build writes it, the
// devDependency here. The build registers every chart type and component, so nothing needs
// registering here.
import { existsSync, readFileSync } from "node:fs";
import { plainNames } from "./plain-names.ts";

/**
 * The carried copy of ECharts' build.
 * @internal exported for the test that the build copies it here
 */
export const VENDORED_ECHARTS = new URL(
  "../../../vendor/echarts/echarts.esm.min.mjs",
  import.meta.url,
);

/**
 * ECharts' build: the package's copy, written with plainNames by scripts/build.ts, or the
 * repository's devDependency, to which plainNames is applied here.
 */
async function loadECharts(): Promise<typeof import("echarts/core")> {
  if (existsSync(VENDORED_ECHARTS)) {
    return (await import(VENDORED_ECHARTS.href)) as typeof import("echarts/core");
  }
  let devDependency: string;
  try {
    devDependency = import.meta.resolve("echarts/dist/echarts.esm.min");
  } catch {
    // an installed package without its copy: say so, not that a package is missing
    throw new Error("The package lacks ECharts' build, dist/vendor/echarts/echarts.esm.min.mjs.");
  }
  const source = plainNames(readFileSync(new URL(devDependency), "utf8"));
  return (await import(
    `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
  )) as typeof import("echarts/core");
}

// loaded once, when the renderer loads, so that drawing a chart stays one synchronous call
const echarts = await loadECharts();

export const { init, setPlatformAPI } = echarts;
