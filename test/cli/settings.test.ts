// The command line reads the operator's settings as the server does: the file of --config or
// PAGESTONE_CONFIG, then the PAGESTONE_LIMITS_ variables, which win. A wrong setting is wrong usage
// and lists every problem, as text or as JSON. render.namesInProblems reaches the problems, and
// a relative path in the file counts from its folder.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { PNG } from "../engine/blocks/helpers.ts";
import { pagestone, problem, REQUEST, scratch, SERVICES_CSV } from "./run.ts";

let work: ReturnType<typeof scratch>;
let config = "";
const stdin = JSON.stringify(REQUEST);
before(() => {
  work = scratch();
  config = join(work.dir, "config.json");
  writeFileSync(config, JSON.stringify({ limits: { requestBytes: 10 } }));
});
after(() => {
  work.remove();
});

test("the request size of --config and PAGESTONE_CONFIG bounds the request", async () => {
  for (const [args, env] of [
    [["--config", config], {}],
    [[], { PAGESTONE_CONFIG: config }],
  ] as const) {
    const result = await pagestone(["validate", "--json", ...args], { stdin, env });
    assert.equal(result.code, EXIT_CODES.file, result.stderr);
    assert.equal(problem(result.stderr).code, "file-too-large");
    assert.match(String(problem(result.stderr).hint), /limits\.requestBytes/);
  }
});

test("render prints with the settings: the time limit of the file stops it", async () => {
  const slow = join(work.dir, "slow.json");
  writeFileSync(slow, JSON.stringify({ limits: { jobTimeoutMs: 1 } }));
  writeFileSync(join(work.dir, "services.csv"), SERVICES_CSV);
  const args = ["render", "-", "--config", slow, "--data", "services=services.csv", "--json"];
  const result = await pagestone([...args, "--output", join(work.dir, "out.pdf")], {
    stdin,
    cwd: work.dir,
  });
  assert.equal(problem(result.stderr).code, "job-timeout", result.stderr);
});

test("a PAGESTONE_LIMITS_ variable wins over the file", async () => {
  const env = { PAGESTONE_LIMITS_REQUEST_BYTES: String(stdin.length) };
  writeFileSync(join(work.dir, "services.csv"), SERVICES_CSV);
  const args = ["validate", "--config", config, "--data", "services=services.csv"];
  const result = await pagestone(args, { stdin, env, cwd: work.dir });
  assert.equal(result.code, EXIT_CODES.ok, result.stderr);
});

test("the data limits of the settings bound each data file and all of them, before they are read, and the hint names the one that bound", async () => {
  writeFileSync(join(work.dir, "services.csv"), SERVICES_CSV);
  const args = ["validate", "--json", "--data", "services=services.csv"];
  const size = String(Buffer.byteLength(SERVICES_CSV));
  for (const [variable, setting] of [
    ["PAGESTONE_LIMITS_DATA_BYTES", "limits.data.bytes"],
    ["PAGESTONE_LIMITS_DATA_TOTAL_BYTES", "limits.data.totalBytes"],
  ] as const) {
    const fits = await pagestone(args, { stdin, env: { [variable]: size }, cwd: work.dir });
    assert.equal(fits.code, EXIT_CODES.ok, fits.stderr);
    const env = { [variable]: String(Number(size) - 1) };
    const result = await pagestone(args, { stdin, env, cwd: work.dir });
    assert.equal(result.code, EXIT_CODES.file, result.stderr);
    assert.equal(problem(result.stderr).code, "file-too-large");
    // the hint names the setting that bound, which the message does not, and how to set it
    assert.equal(
      problem(result.stderr).hint,
      `Send less, or raise ${setting}: set ${variable}, or the key in the configuration file.`,
    );
  }
});

test("wrong settings are wrong usage, each with where it was set", async () => {
  // a value above its ceiling is wrong too: the command line does not render with it
  const env = { PAGESTONE_LIMITS_BUDGET_PAGES: "ten", PAGESTONE_LIMITS_BUDGET_DIAGRAMS: "201" };
  const missing = join(work.dir, "missing.json");
  const text = await pagestone(["validate", "--config", missing], { stdin, env });
  assert.equal(text.code, EXIT_CODES.usage);
  assert.deepEqual(text.stderr.trim().split("\n").slice(1, 4), [
    `  ${missing}: The file does not exist.`,
    '  PAGESTONE_LIMITS_BUDGET_PAGES: "ten" is not a whole number from 0 to 2400.',
    '  PAGESTONE_LIMITS_BUDGET_DIAGRAMS: "201" is more than 200, the ceiling of limits.budget.diagrams, measured in a container of 2 CPUs and 2 GiB: 200 diagrams took 1555 MiB and 234 s; more were not measured. A higher ceiling needs a new measurement; "Ceilings" in the configuration reference says how.',
  ]);
  const json = await pagestone(["validate", "--json"], { stdin, env });
  const { code, settings } = problem(json.stderr) as { code: string; settings?: unknown[] };
  assert.equal(code, "settings-invalid");
  assert.equal(settings?.length, 2);
});

test("render.namesInProblems in the file names the column and the data set of a problem", async () => {
  const request = JSON.stringify({
    schemaVersion: 1,
    report: {
      schemaVersion: 1,
      sections: [{ blocks: [{ type: "table", data: "rows", sort: [{ column: "Nm4wQe" }] }] }],
    },
    data: [{ name: "rows", format: "csv", content: "service\nmail\n" }],
  });
  const named = join(work.dir, "named.json");
  writeFileSync(named, JSON.stringify({ render: { namesInProblems: true } }));
  const on = await pagestone(["validate", "--config", named], { stdin: request });
  assert.equal(on.code, EXIT_CODES.input);
  assert.ok(
    on.stderr.includes('Column "Nm4wQe", data set "rows". (block-column-missing)'),
    on.stderr,
  );
  const off = await pagestone(["validate"], { stdin: request });
  assert.ok(!off.stderr.includes("Nm4wQe"), off.stderr);
});

test("a relative path in the file counts from the file's folder, whatever the working folder", async () => {
  const folder = join(work.dir, "operator");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "own-logo.png"), Buffer.from(PNG, "base64"));
  writeFileSync(join(folder, "c.json"), JSON.stringify({ branding: { logo: "own-logo.png" } }));
  // a cover without a logo of its own shows the operator's
  const cover = { type: "cover", title: "Services" };
  const request = {
    schemaVersion: 1,
    report: { schemaVersion: 1, sections: [{ blocks: [cover] }] },
  };
  const args = ["validate", "-", "--config", join("operator", "c.json"), "--json"];
  const result = await pagestone(args, { stdin: JSON.stringify(request), cwd: work.dir });
  assert.equal(result.code, EXIT_CODES.ok, result.stderr);
});
