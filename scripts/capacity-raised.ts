// Images for the ceiling measurement (scripts/capacity-ceilings.ts, #237) with limits lifted or
// raised. UNBOUNDED_IMAGE lifts only the settings' ceilings (src/engine/settings/ceilings.ts), so a
// step may set a limit past its ceiling, as a measurement for a higher one must, and everything
// else stays as in the measured image. RAISED_IMAGE also raises the fixed limits of a data set and
// of a request's data sets, of a text block, of a diagram and of one SVG, its size included: they
// are no settings yet, so only a changed build can show where the engine breaks past them. Each
// image is the measured one with the text in its built modules replaced; the build fails when a
// text is not where it is expected exactly once, so a moved limit is never measured unraised. They
// are for measuring only and never published.
import { execFileSync } from "node:child_process";
import { settingsFromEnvironment } from "../src/engine/index.ts";

/** The image with the settings' ceilings lifted. */
export const UNBOUNDED_IMAGE = "pagestone-unbounded";

/** The image with the ceilings lifted and the fixed limits raised. */
export const RAISED_IMAGE = "pagestone-raised";

/**
 * UNBOUNDED_IMAGE for a container whose settings `env` (`NAME=value` each) the server would
 * refuse, such as a limit past its ceiling; undefined, the measured image, for the others.
 */
export function imageFor(env: readonly string[]): string | undefined {
  const variables: NodeJS.ProcessEnv = {};
  for (const line of env) {
    const at = line.indexOf("=");
    variables[line.slice(0, at)] = line.slice(at + 1);
  }
  return settingsFromEnvironment(variables).problems.length === 0 ? undefined : UNBOUNDED_IMAGE;
}

/** One replacement: a module of dist/, the text in it and what takes its place. */
type Replacement = readonly [string, string, string];

/**
 * Every ceiling, measured or following another, as high as the check can hold.
 * @internal exported for its test
 */
export const LIFTED: readonly Replacement[] = (["measured: true", "measured: false"] as const).map(
  (kind) => [
    "engine/settings/ceilings.js",
    `Object.freeze({ max, reason, ${kind} })`,
    `Object.freeze({ max: Number.MAX_SAFE_INTEGER, reason, ${kind} })`,
  ],
);

/** The fixed limits, raised far past any step. */
const RAISED: readonly Replacement[] = [
  ["engine/data/limits.js", "bytes: 10 * 1024 * 1024,", "bytes: 1024 * 1024 * 1024,"],
  ["engine/data/limits.js", "rows: 100_000,", "rows: 100_000_000,"],
  ["engine/data/limits.js", "cells: 1_000_000,", "cells: 100_000_000,"],
  ["engine/data/sets.js", "bytes: 32 * 1024 * 1024,", "bytes: 1024 * 1024 * 1024,"],
  ["engine/data/sets.js", "cells: 2_000_000,", "cells: 100_000_000,"],
  ["engine/text/limits.js", "sourceBytes: 256 * 1024,", "sourceBytes: 64 * 1024 * 1024,"],
  ["engine/text/limits.js", "outputBytes: 1024 * 1024,", "outputBytes: 256 * 1024 * 1024,"],
  ["engine/diagram/limits.js", "sourceBytes: 50 * 1024,", "sourceBytes: 16 * 1024 * 1024,"],
  ["engine/diagram/limits.js", "edges: 500,", "edges: 100_000,"],
  ["engine/diagram/limits.js", "outputBytes: 2 * 1024 * 1024,", "outputBytes: 256 * 1024 * 1024,"],
  ["engine/diagram/limits.js", "timeMs: 10_000,", "timeMs: 1_800_000,"],
  ["engine/svg/limits.js", "elements: 50_000,", "elements: 10_000_000,"],
  ["engine/svg/limits.js", "allAttributes: 100_000,", "allAttributes: 100_000_000,"],
  ["engine/svg/limits.js", "cost: 50_000,", "cost: 100_000_000,"],
  // a flowchart of more than about 700 edges is taller than an SVG may be
  ["engine/svg/limits.js", "size: 50_000,", "size: 10_000_000,"],
  ["engine/svg/limits.js", "area: 100_000_000,", "area: 1_000_000_000_000,"],
];

/** The replacements of each image. */
const IMAGES: Readonly<Record<string, readonly Replacement[]>> = {
  [UNBOUNDED_IMAGE]: LIFTED,
  [RAISED_IMAGE]: [...LIFTED, ...RAISED],
};

/** Whether `image` is one of these, built by buildRaisedImage. */
export const isRaisedImage = (image: string) => Object.hasOwn(IMAGES, image);

/** Runs inside the image's build: applies the replacements, given as JSON in RAISED, or fails. */
const PATCH = `
const fs = require("node:fs");
for (const [file, from, to] of JSON.parse(process.env.RAISED)) {
  const path = "/opt/pagestone/dist/" + file;
  const text = fs.readFileSync(path, "utf8");
  if (text.split(from).length !== 2) throw new Error(file + " holds " + from + " not exactly once");
  fs.writeFileSync(path, text.replace(from, to));
}`;

/** Builds the image `tag`, UNBOUNDED_IMAGE or RAISED_IMAGE, from `base` with its replacements. */
export function buildRaisedImage(base: string, tag: string): void {
  const replacements = IMAGES[tag];
  if (replacements === undefined) throw new RangeError(`${tag} is no image of this measurement`);
  const dockerfile = [
    `FROM ${base}`,
    "ARG RAISED",
    "ARG PATCH",
    "USER root",
    'RUN RAISED="$RAISED" node -e "$PATCH"',
    "USER pagestone:pagestone",
  ].join("\n");
  execFileSync(
    "docker",
    [
      ...["build", "--tag", tag, "--build-arg", `RAISED=${JSON.stringify(replacements)}`],
      ...["--build-arg", `PATCH=${PATCH}`, "-"],
    ],
    { input: dockerfile, stdio: ["pipe", "inherit", "inherit"] },
  );
}
