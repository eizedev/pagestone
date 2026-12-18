// What the tests of the server's settings share.
import assert from "node:assert/strict";
import { resolveSettings, type SettingsLayer } from "../../../src/engine/settings/check.ts";

/** The settings of the layers, or a failed assertion with their problems. */
export function settingsOf(...layers: SettingsLayer[]) {
  const resolved = resolveSettings(layers);
  assert.ok("settings" in resolved, JSON.stringify(resolved));
  return resolved.settings;
}

/** The problem lines of one layer, as the server writes them. */
export const linesOf = (layer: SettingsLayer) =>
  layer.problems.map(({ source, message }) => `${source}: ${message}`);
