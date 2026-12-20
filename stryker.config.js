// Mutation testing with StrykerJS, report-only (#167). StrykerJS changes the code in small ways,
// such as `<` for `<=`, and runs the tests that reach each change, a mutant. A mutant no test
// notices "survived": a test stays green while the code is wrong. `npm run mutation -- <files>` runs
// it on files of src/ (scripts/mutation.ts). .github/workflows/mutation.yml runs it weekly on all of
// src/, and on a pull request's changed files when someone adds the label "mutation".
//
// Reading the result: the terminal and the job summary list the mutants that survived, and
// reports/mutation/mutation.html shows them in the code. The first test run takes a few minutes,
// then each file adds minutes more. Not every survivor is a gap:
// - A changed message text survives by design: tests check codes and values, not wording.
// - Some mutants give the same result, such as `>=` for `>` where both sides are equal.
// - No type checker is configured (see disableTypeChecks below), so a mutant TypeScript would
//   refuse can survive.
// - Code that runs in the browser page (passed to Playwright's page.evaluate) is wrapped in
//   `// Stryker disable all` and `// Stryker restore all`: the page has no StrykerJS counters, so a
//   mutant there would fail every print, and no coverage could be read from it anyway. A comment
//   before a closing brace leads nothing, and StrykerJS does not read it. The test in
//   test/repository/mutation.test.ts accepts them only before a statement, and checks the wrapping.
// - Coverage is read in the test's own thread: code that runs only in a worker or a child process,
//   such as the template worker, reports "no coverage" even when a test reaches it. The summary
//   names such a file once.
//
// StrykerJS has no runner for node:test. The TAP runner starts each test file in its own Node.js
// process with Node's TAP reporter, so Node.js runs the TypeScript as it does in `npm test`.
// Coverage is per test file: a mutant runs only the test files that reached its line in the first
// run.
//
// The `overrides` in package.json give StrykerJS newer `minimatch` and `glob` releases, so
// `npm audit` finds no advisory; drop them once StrykerJS requires those releases itself.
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
    // StrykerJS's own reporter flag, then the tests that cannot pass on instrumented code. Each
    // still runs in `npm test`; here it is left out by name, and StrykerJS stops before the first
    // mutant when one fails.
    nodeArgs: [
      "--test-reporter=tap",
      // Time limits that StrykerJS's counters on every expression break: a test whose instrumented
      // run comes near its limit on GitHub's runner, measured. A mutant only such a test would
      // catch, such as a pattern that backtracks, survives here.
      // 5 s of CPU: 0.5 s as written, over 5 s on the runner
      "--test-skip-pattern=lists are read in one pass, however the text is built",
      // 5 s of CPU: 0.7 s as written, over 5 s on the runner
      "--test-skip-pattern=many rules for one element, and many for elements inside their own target",
      // 10 s of CPU: 1.4 s as written, 3.1 s instrumented on a fast Mac, near 10 s on the runner
      "--test-skip-pattern=class rules past the matching budget, and repeated classes, cost no matching",
      // reads the codes out of the source text of src/cli/, which StrykerJS has rewritten
      "--test-skip-pattern=the page lists every code the command line gives itself",
    ],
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
    // written by `npm run tokens` from default.ts and by `npm run fonts` from Inter's files; a test
    // compares each with what its script writes, so it fails on any change StrykerJS makes
    "!src/engine/tokens/generated/**",
    "!src/engine/fonts/generated/**",
  ],
  reporters: ["clear-text", "progress", "html", "json"],
  htmlReporter: { fileName: "reports/mutation/mutation.html" },
  jsonReporter: { fileName: "reports/mutation/mutation.json" },
  // report-only: no score fails the run
  thresholds: { high: 80, low: 60, break: null },
  // The first test run, all test files one after the other, took 4 min 51 s on GitHub's runner,
  // and as tests were added it ran past StrykerJS's default limit of 5 minutes. 15 minutes leaves
  // about three times the measured time.
  dryRunTimeoutMinutes: 15,
};

export default config;
