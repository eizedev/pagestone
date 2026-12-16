// Mutation testing with StrykerJS, on trial and report-only: it shows where a test stays green
// when the code is wrong, and never fails a check. `npm run mutation -- <files>` runs it on files
// of src/ (scripts/mutation.ts); CONTRIBUTING.md says how to read the result.
//
// StrykerJS has no runner for node:test. The TAP runner starts each test file in its own Node.js
// process with Node's TAP reporter, so Node.js runs the TypeScript as it does in `npm test`.
// Coverage is per test file: a mutant runs only the test files that reached its line in the first
// run. Code that runs only in another thread or process, such as the template worker or the
// command line's program, reports no coverage there, even when a test reaches it.
//
// An exclusion here hides code from the measurement, so it waits for a maintainer (AGENTS.md) and
// says why it cannot change what people get.

/** @type {import("@stryker-mutator/api/core").PartialStrykerOptions} */
const config = {
  testRunner: "tap",
  tap: {
    // the test files of `npm test` but test/repository/: those check the repository's rules on the
    // files git lists, and git lists none in StrykerJS's sandbox, a folder .gitignore names. The
    // golden tests (test/golden/) are no part of `npm test` either: their references are drawn on
    // Linux, so they fail on other systems before the first mutant runs.
    testFiles: ["test/!(repository)/**/*.test.ts"],
  },
  coverageAnalysis: "perTest",
  // StrykerJS adds no `// @ts-nocheck` line: Node.js strips the types without checking them, and
  // the line would land in every file of the sandbox, also the generated token files, which
  // test/engine/tokens.test.ts compares with what `npm run tokens` writes. So no checker
  // removes a mutant that tsc would refuse, such as a string where a number is typed: it runs, and
  // can survive although no caller could write it.
  disableTypeChecks: false,
  mutate: [
    "src/**/*.ts",
    // written by `npm run tokens` from default.ts; a test fails while they differ from it
    "!src/engine/tokens/generated/**",
  ],
  reporters: ["clear-text", "progress", "html", "json"],
  htmlReporter: { fileName: "reports/mutation/mutation.html" },
  jsonReporter: { fileName: "reports/mutation/mutation.json" },
  // report-only: no score fails the run
  thresholds: { high: 80, low: 60, break: null },
};

export default config;
