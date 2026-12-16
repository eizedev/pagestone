# Contributing

Thanks for helping.

- Bug reports and concrete feature requests go into [issues](https://github.com/eizedev/pagestone/issues).
- Questions and ideas go into [discussions](https://github.com/eizedev/pagestone/discussions).
- Security reports go privately, see [SECURITY.md](SECURITY.md).
- Everyone follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Before you start

- Read [PRODUCT.md](PRODUCT.md). It says what Pagestone is and what a pull request delivers.
- A new feature answers PRODUCT.md's five questions in its issue.
- [AGENTS.md](AGENTS.md) holds the layout, the rules and where each fact lives. AI assistants read
  it on their own.
- Check the [decision records](docs/decisions/index.md). An accepted one is binding.

## Set up

You need Node.js in the major version that [`.node-version`](.node-version) names, or later, and at
least the release that `engines` in [`package.json`](package.json) names. CI takes the newest release
of that major version, so a Node.js patch reaches CI without a commit. Then, in the repository:

```bash
npm ci
npx playwright-core install chromium-headless-shell
```

The second line downloads Chromium once: the tests print PDFs in it
([printing](https://pagestone.dev/concepts/printing/)). On Ubuntu 23.10 or later, Chromium's
sandbox may need an AppArmor profile; that page says which.

Node.js runs the TypeScript files as they are, so working on Pagestone needs no build step; only the
npm package is built, by `npm run build` ([RELEASING.md](RELEASING.md)). [`.npmrc`](.npmrc) runs no
install scripts and saves exact versions. For the docs you need [Vale](https://vale.sh/docs/install),
and [`uv`](https://docs.astral.sh/uv/) to build the site.

## Make a change

1. Fork the repository.
2. Create a branch named after the change's Conventional Commits type: `feat/...`, `fix/...`,
   `docs/...` and so on.
3. Write the test first for a fix. Watch it fail, then fix the code.
4. Run the checks below.
5. Update the docs. A changelog entry is welcome (see below).
6. Open a pull request.

## Check your change

Every change to code or its configuration:

```bash
npm run lint     # ESLint, then Prettier; npm run format fixes the layout
npm run types    # tsc, with the strict settings of tsconfig.json
npm test         # node --test on test/**/*.test.ts
npm run growth   # the growth guards, below
```

- [`eslint.config.js`](eslint.config.js) uses typescript-eslint's strict, type-checked rules and
  checks the import boundaries between `engine`, `cli`, `server` and `mcp`
  ([AGENTS.md](AGENTS.md#layout)). An import across them fails: move the shared code into `engine`.
  The rule reads the import's text, so a folder inside one part is never named after another part.
  It guards against mistakes, not against intent: its comment names what it cannot see.
- The same file holds the locale rule in `src/`: every `Intl` call, `toLocale*` call and
  `localeCompare` names its locale, and every `Intl.DateTimeFormat`, `toLocaleDateString`,
  `toLocaleTimeString` and a date's `toLocaleString` writes `timeZone` in its options. Otherwise the
  machine's locale or time zone decides, which [locale](https://pagestone.dev/concepts/locale/)
  rules out. Use the formatters in `src/engine/locale/`. The rule reads the call's text, and the
  type of the value `toLocaleString` is called on; its comments name what it cannot see.
- Prettier formats code and configuration, not Markdown: Vale checks the prose.
- A change to the design tokens goes into `src/engine/tokens/default.ts`. Then run `npm run tokens`:
  it writes the stylesheet and the constants in `generated/`, and a test fails while they are stale.
- A change to the schemas goes into `src/engine/schema/`, a limit into its `limits.ts`. Then run
  `npm run schemas`: it writes the published files in `docs/schemas/`, and a test fails while they
  are stale. Another test checks the examples and the table of limits on the
  [schemas page](docs/reference/schemas.md) against the schemas.
- `test/repository/literals.test.ts` fails on a colour (hex or a colour function, in CSS also a
  colour name) or an absolute length (`px`, `pt`, `mm` and the like) outside the token source. In
  code it also fails on a number given to a style property, such as `fontSize: 12`. Use a token: a
  CSS custom property in CSS, the generated constants in code. It reads the TypeScript, JavaScript
  and CSS files of the git checkout; its header names the style properties and what it cannot see.
- An exception to that check is an entry in `EXCEPTIONS` in the same file: a file, how many
  literals it holds, and why. The list may only shrink: a new literal waits for a maintainer, and a
  test fails until the count and the limit beside the list are raised.

Every change to Markdown:

```bash
vale $(git ls-files '*.md')
```

[`.vale.ini`](.vale.ini) sets the rules:

- Vale's spelling check, with the project's vocabulary in `styles/config/vocabularies/Pagestone/`.
  Accept a correctly spelt project term there; never add a typo to clear an alert.
- The project's own style in `styles/Pagestone/`: British spelling (-ise by pattern, and a list of
  common words such as colour, centre and labelled), no emojis, and a warning for a sentence over 35 words.

The British rules are a net, not a full British dictionary. Add a word when a review finds one. Put
CSS properties, token names and other code in backticks: Vale does not check code.

Heavy checks, such as the container image, will run in CI only.

### When a growth guard fails

`npm run growth` runs the guards of [`scripts/growth.ts`](scripts/growth.ts); its header says what each
one measures, and the limits there say why they are where they are. `node scripts/growth.ts docs`
runs one guard. When one fails:

- **Something grew** (`grew`): a file, a function or a docs page over its limit, an unused export,
  copied code or a package over its budget. Read the whole file or page, then reshape it: split the
  function, move the copy into one place both import, move detail to a page of its own. Write what
  you found in the pull request's whole-change check. Never squeeze lines or cut words only to pass
  the number.
- **Reshaping makes it worse:** say why in the whole-change check, and accept the growth with
  `node scripts/growth.ts --update --accept-growth`; for the package, raise `PACKAGE_BUDGET_KIB`
  instead. Copied code cannot be accepted: if `jscpd` is wrong, a maintainer decides on an `ignore`
  in [`.jscpd.json`](.jscpd.json). [AGENTS.md](AGENTS.md#commands) says what a pull request may
  raise on its own; the rest waits for a maintainer's decision.
- **Something shrank** (`smaller than the baseline`): run `node scripts/growth.ts --update` and
  commit `scripts/growth-baseline.json`, so the room cannot be filled again unseen.
- **An export of `src/` only a test or a script uses** is reported too: in production mode, `knip`
  reads only the entries marked `!` in [`knip.json`](knip.json). Delete it, or, for a test seam,
  write `@internal` in its JSDoc. `@internal` marks a test seam, or an export that the design
  tokens' generator needs; a pull request that adds one says why.
- **`knip` is wrong** about an unused export: say so in [`knip.json`](knip.json), with the reason.

### Docs site

The [documentation site](https://pagestone.dev) is built with [Zensical](https://zensical.org/)
and the shared design of [eizedev/brand](https://github.com/eizedev/brand) (`docs-site/`). CI builds
it on every pull request, and [`docs.yml`](.github/workflows/docs.yml) publishes it from main. For a
change to the docs, build it strictly as CI does and look at it locally, from the repository root:

```bash
./scripts/docs-assets.sh
curl -fsSo docs/assets/site.css https://raw.githubusercontent.com/eizedev/brand/<commit>/docs-site/site.css
uvx zensical@<version> build --strict --clean
uvx zensical@<version> serve
```

Take `<commit>` from the `eizedev/brand/docs-site@` line in
[`docs-build.yml`](.github/workflows/docs-build.yml), and `<version>` from
`docs-site/requirements.txt` at that commit. A page that is not in the `nav` of
[`zensical.toml`](zensical.toml) is not reachable from the menu: add each new page there.
A link from a page to a file outside `docs/`, such as `PRODUCT.md`, is a full GitHub address: the
site only has the pages in `docs/`, and the strict build fails on such a relative link.

### Images

The images of the README and the docs site, such as the flow diagram, are SVG files drawn by
[`scripts/doc-images.ts`](scripts/doc-images.ts): each in one fixed size, light and dark, in the
colours of [`palette.ts`](scripts/doc-images/palette.ts). Change the drawing in
`scripts/doc-images/`, then draw the files again and commit `docs/images/`:

```bash
npm run images
```

`npm test` fails while a committed image differs from its drawing, and while a page's alt text
differs from the image's title. The script needs no network.

### Golden tests

CI prints each example request in [`examples/`](examples/) and compares every page, drawn as an
image, with its reference in `test/golden/references/`. A line that moves by a point, a changed
digit or a changed colour fails. The edges of glyphs that anti-aliasing smooths do not count.
`npm test` leaves these tests out, so the local checks stay fast; `npm run golden` runs them.

The references are drawn on Linux, as CI runs. macOS draws the edges of glyphs differently, so the
comparison fails there. When a change moves a page on purpose, such as a change to a template, a
token, a font or Chromium:

1. Push it. The `golden` job fails and uploads the artifact `golden-pages` to the run: each
   differing page as printed (`-actual.png`), and with the differing pixels in red (`-diff.png`).
2. Look at every diff. If each change is intended, copy each `-actual.png` over the reference of
   the same name without `-actual`. Delete the references of pages an example no longer prints,
   and of a removed or renamed example; the job names them.
3. Commit the references and link the failed run in the pull request, so its review sees the diffs.

On Linux, `PAGESTONE_UPDATE_GOLDEN=1 npm run golden` does steps 1 and 2 at once: it writes every
reference and deletes those of removed examples. A new example fails until its references exist.
Dependabot updates `playwright-core`, and with it Chromium, in a pull request of its own: its
`golden` job shows what the new Chromium moves. When every page differs after a change that
touches none of them, look at what changed on the runner, such as its Ubuntu image.

### What CI runs

[`ci.yml`](.github/workflows/ci.yml) runs on every pull request and every push to `main`:

- `lint`, `types`, `test` and `growth`, with the commands above, after `npm ci --ignore-scripts`,
  on the Node.js version of `.node-version`. `test` includes the checks of the [images](#images)
  and the [decision records](#record-a-decision). It installs Chromium first, cached per Chromium
  build, with the AppArmor profile its sandbox needs on the runner.
- `golden`: the [golden tests](#golden-tests), in the same Chromium as `test`. A failed page is
  uploaded with its diff.
- `package`: [`scripts/stage-package.ts`](scripts/stage-package.ts) builds the npm package, packs
  it and installs it in a clean folder, as a release does. Its log lists every file the package
  would hold. It fails when a file of `src/` that is not TypeScript is missing from the package.
  It also fails when the installed commands do not run, or the installed engine cannot render a
  small report's HTML with its bundled fonts. Its header names what else it checks.
- `audit`: `npm audit` fails on a known vulnerability of high severity or worse, and
  `npm audit signatures` on a package without a valid registry signature. A new advisory fails
  every pull request, also one that touches no package: update the package in a pull request of
  its own first. If no fixed version exists, open an issue that links the advisory; a maintainer
  decides there how the check handles it.
- `actionlint` on the workflows in `.github/workflows/`, with their shell scripts. The release
  workflow runs only on a release tag, so this is its one check before a release. Run `actionlint`
  locally after a change to a workflow.
- Vale, with the command above. The Vale release is pinned in the workflow and updated by hand, as
  its comment says: Dependabot does not see it.
- The docs site, built strictly as it is published ([docs site](#docs-site)), and a check that no
  page title repeats the site name.
- `whole-change`: the description answers the template's whole-change check
  ([pull request](#pull-request)), read by
  [`scripts/whole-change.ts`](scripts/whole-change.ts). Its own workflow,
  [`whole-change.yml`](.github/workflows/whole-change.yml), runs it again when the description is
  edited.
- `done`, the one check a merge requires. It passes only when every other job passed.

A pull request from Dependabot runs CI only when a maintainer adds the label `run-ci` after reading
the update; `whole-change.yml` does not run for it on its own. Check that the head commit is the
one you read, and add `run-ci` after any other label: a later label starts a run without it. Each
new commit Dependabot pushes needs the label again: remove it and add it. Until then `done` fails,
so no update is merged before its checks ran on what was read.

[`mutation.yml`](.github/workflows/mutation.yml) runs [mutation testing](#mutation-testing) on the
files of `src/` a pull request changes, beside CI. It is not part of `done` and fails nothing: its
job summary lists the mutants that survived, and the artifact `mutation-report` holds the HTML report.

## Tests

- The [hard rules](AGENTS.md#hard-rules) on tests apply.
- A test checks what people get: the PDF, the answer, the exit code. It checks values and types, not
  the wording of a message.

### Mutation testing

Mutation testing is on trial until a decision in
[#167](https://github.com/eizedev/pagestone/issues/167), and it reports only.
[StrykerJS](https://stryker-mutator.io/) changes the code in small ways, such as `<` for `<=`, and
runs the tests that reach it. A change no test notices "survived": a test stays green while the
code is wrong. Run it on the files you changed:

```bash
npm run mutation -- src/engine/decimal/decimal.ts
```

The first test run takes a few minutes, then each file adds minutes more. The terminal lists the
mutants that survived; `reports/mutation/mutation.html` shows them in the code. Coverage is read in
the test's own thread, so code that runs only in a worker or a child process, such as the template
worker, reports "no coverage" even when a test reaches it. The job summary names such a file. A
changed message text survives by design: tests do not check wording. No type check removes a mutant
that TypeScript would refuse, so a survivor can be one no caller could write.
[`stryker.config.js`](stryker.config.js) holds the settings. An exclusion there names why it cannot
change what people get, and waits for a maintainer ([AGENTS.md](AGENTS.md#merging)). The
`overrides` in `package.json` give StrykerJS newer `minimatch` and `glob` releases, so `npm audit`
finds no advisory; drop them once StrykerJS requires those releases itself.

## Changelog and commits

- Add an entry under `[Unreleased]` in [CHANGELOG.md](CHANGELOG.md) for a change people notice. It
  is welcome, not required: if it is missing, the maintainer adds it before the merge. A break is
  marked **Breaking**, with who is affected and a link to its steps on the
  [upgrading page](docs/upgrading.md) ([versioning](docs/versioning.md)).
- Once your pull request is open, end your entry with it and your name, after any issue link:
  `([#123](https://github.com/eizedev/pagestone/pull/123), thanks @you)`. If you leave it out, the
  maintainer adds it.
- Use [Conventional Commits](https://www.conventionalcommits.org/) with the area as scope where one
  fits: `feat(engine): ...`, `fix(cli): ...`, `docs: ...`.

## Pull request

- Link the issue. Write `Fixes #n` in the description, not in commit messages.
- A change to docs or code fills in the template's whole-change check: what you read whole, and how
  you reshaped it instead of appending. Write below the template's comment: CI fails while the
  section is missing or holds only the template's text. Editing the description runs that check
  again at once. The required `done` keeps the result of the last CI run: it follows with your next
  push, or when a maintainer re-runs it, and it does not see a later edit of the description.
  Dependabot's pull requests, release pull requests and changes to `assets/` alone skip the check.
  The check sees that an answer is there; the review judges it.
- Say what you tested.
- [AGENTS.md](AGENTS.md#reviews-and-merging) says which reviews a change gets and who merges it.

## Dependencies

- Check the licence of every library you add. It must be permissive and free for companies.
- Check that it is maintained: its last release, whether its repository is archived, whether npm
  marks it deprecated, and whether a successor is announced.
- Pin it to an exact version ([AGENTS.md](AGENTS.md#hard-rules)); `npm install` does that with the
  repository's `.npmrc`, and a test fails on a range. Take a release that is at least seven days old,
  like the cooldown in [`dependabot.yml`](.github/dependabot.yml).
- It must work offline: nothing it does at run time may fetch from the internet.

## Deprecate something

[Versioning](docs/versioning.md#how-a-deprecation-works) says what a deprecation delivers. Add a
test that uses the old form and checks the warning and the result.

## Record a decision

A lasting decision gets a record in `docs/decisions/`. Reversible choices with little impact do not.
[0001](docs/decisions/0001-record-decisions.md) defines the format.

1. Copy the layout of an existing record. Take the next free number and link the issue or pull
   request the decision comes from. Name the file `NNNN-<lowercase-slug>.md`, start it with the
   heading `# NNNN <title>`, and write `date` as `YYYY-MM-DD`.
2. Write "reason not recorded" where no source gives the reason. Never guess one.
3. Run `npm run decisions`. It checks the records against 0001 and the layout above, and writes the
   table of the [index](docs/decisions/index.md) from their front matter. Commit the record and the
   index; `npm test` fails while the table is stale.

When and how a record becomes `accepted` or `superseded` is in
[0001](docs/decisions/0001-record-decisions.md). A superseded record names its successor's file
name, such as `superseded_by: 0003-a-new-decision.md`.

Front matter values stay on one line. Put a value in double quotes when it:

- starts with something other than an ASCII letter or a digit
- holds `: ` or ` #`, or ends with `:`
- is one of `true`, `false`, `yes`, `no`, `on`, `off` or `null`
