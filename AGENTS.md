# AGENTS.md

Pagestone is a self-hosted report engine. Content (data, text, pictures), a description of the
report (the report schema) and a template (colours, logo, layout) go in; a branded multi-page
PDF comes out, through REST, a command line and MCP. It ships as one npm package, `pagestone`,
and a container image, written in TypeScript on Node.js 26.

Read [PRODUCT.md](PRODUCT.md) before you plan or build anything. It says what Pagestone is, who it
is for and what it is not. A feature issue answers its five questions. Read the
[decision records](docs/decisions/index.md) too: accepted is binding, proposed is context,
superseded is history. A task that conflicts with an accepted record stops and proposes a new one.

This is the only `AGENTS.md`. Keep it under 32 KiB: details go to the page that owns them.

## How we build

Pagestone is one product. Judge code, tests, docs and these rules as a whole.

- **Look at the whole.** Before and after a change, read the whole files, pages and flows it touches,
  as the people who use, run and build on Pagestone. A change is done when the product is better.
- **Shape what exists.** Edit, merge, move or delete until the result reads as if written today.
  Adding is the last option.
- **Smallest fix first, judged as a user.** For a defect, start from the smallest change that fixes
  its cause, and name a larger rework as an option with its cost. When users see the problem, in a
  PDF, in an answer or in a message, judge the fix as they would: switching something off is not the
  smallest fix.
- **A refactor keeps behaviour.** It changes no output, and you check that against the output before it.
- **One place per fact.** A rule, a fact or a piece of logic lives in one place. Others link or
  import it. The table below names the places.
- **Small units.** A file holds one concept, a function one job. When a second place needs
  something, build the shared piece first.
- **Common practice first.** Write TypeScript and Node the way their communities do. A deviation
  names its reason.
- **Say what does not fit.** Duplication, a growing function or a page nobody can read: name it in
  the pull request and propose the fix.
- **A setting keeps its job.** Before a setting, a limit or an option takes a second job, read its
  docs and who sets it. An operator who set it for the first job must not get the second without a
  word: give the second job a setting of its own.

## The one place for each rule and fact

| What | The one place |
| --- | --- |
| What Pagestone is, for whom, what it is not, what comes when | [PRODUCT.md](PRODUCT.md) |
| The five questions a feature answers, what a pull request delivers | [PRODUCT.md](PRODUCT.md#before-building-a-feature), [PRODUCT.md](PRODUCT.md#what-a-contribution-delivers) |
| Every network connection Pagestone makes | [docs/network-requests.md](docs/network-requests.md) |
| What Pagestone guarantees about security, each promise with its code and test | [docs/security.md](docs/security.md) |
| How Chromium prints, its sandbox and the layers of the print page | [docs/concepts/printing.md](docs/concepts/printing.md) |
| Lasting decisions and their reasons | [docs/decisions/](docs/decisions/index.md), format in [0001](docs/decisions/0001-record-decisions.md) |
| The public interface, what counts as breaking, deprecations | [docs/versioning.md](docs/versioning.md) |
| Rules for agents and maintainers, the layout, the hard and rendering rules | this file |
| Adding a dependency, deprecating something | [CONTRIBUTING.md](CONTRIBUTING.md#dependencies), [docs/versioning.md](docs/versioning.md#how-a-deprecation-works) |
| Local checks, what CI runs, changelog entries, commits, how to record a decision | [CONTRIBUTING.md](CONTRIBUTING.md) |
| The growth guards: their limits with the reasons, and the package's size budget | [scripts/growth.ts](scripts/growth.ts), its baseline in `scripts/growth-baseline.json` |
| The toolchain: commands, Node.js major version, TypeScript settings, lint rules and import boundaries | [package.json](package.json) `scripts`, [.node-version](.node-version), [tsconfig.json](tsconfig.json), [eslint.config.js](eslint.config.js) |
| What a vulnerability is here and how to report it | [SECURITY.md](SECURITY.md) |
| What changed in each release | [CHANGELOG.md](CHANGELOG.md) |
| How a release runs | [RELEASING.md](RELEASING.md) and [the release template](.github/PULL_REQUEST_TEMPLATE/release.md): the general flow only; the maintainer's details are not kept in the repository |
| What to change when a release breaks something | [docs/upgrading.md](docs/upgrading.md) |
| The docs site: pages, navigation, theme | [zensical.toml](zensical.toml), design from [eizedev/brand](https://github.com/eizedev/brand) `docs-site/` |
| Spelling and project vocabulary of the docs | [.vale.ini](.vale.ini) and `styles/` |
| The design tokens: names and values of the default design | [src/engine/tokens/default.ts](src/engine/tokens/default.ts) |
| The token format and the CSS names of tokens | [design tokens](docs/concepts/design-tokens.md), [decision 0003](docs/decisions/0003-design-tokens.md) |
| How token names are built, and the list of every token | [design token names](docs/reference/design-tokens.md), [decision 0012](docs/decisions/0012-design-token-names.md) |
| The JSON Schemas of the report, the design tokens and the render request, and their limits | `src/engine/schema/`, limits in [limits.ts](src/engine/schema/limits.ts), token values in [values.ts](src/engine/tokens/values.ts); described for callers on [schemas](docs/reference/schemas.md) |
| Branding defaults: name, links and support line | [src/engine/branding.ts](src/engine/branding.ts), described for operators in [branding](docs/reference/branding.md) |
| Logo, icon, headers and social preview | [eizedev/brand](https://github.com/eizedev/brand), copied into `assets/` |
| Images of the README and the docs site, such as the flow diagram | [scripts/doc-images.ts](scripts/doc-images.ts), and [scripts/template-images.ts](scripts/template-images.ts) for printed templates, drawn into `docs/images/` |
| The plan, open work and its order | [milestones](https://github.com/eizedev/pagestone/milestones) and issues |
| Who reviews and merges | [.github/CODEOWNERS](.github/CODEOWNERS) and [Reviews and merging](#reviews-and-merging) |

## Layout

- `src/` - the TypeScript source in four parts: `engine` (data, schema and template in, PDF out),
  `cli`, `server` (REST) and `mcp`. `engine` imports from none of the others. `mcp` imports only
  `engine` and the SDK; `cli` and `server` may import `mcp`, not each other: code both need goes into `engine`.
  [eslint.config.js](eslint.config.js) checks it. A later split into packages keeps `pagestone` as
  the package people install.
- `src/engine/tokens/` - the design tokens: `default.ts` is their one source, `generated/` holds the
  stylesheet and constants `npm run tokens` writes from it, and it writes the table of
  `docs/reference/design-tokens.md` between its markers. Never edit the table or `generated/` by
  hand. Colour and absolute length literals live only in the source and `generated/`, apart from
  the exceptions the literal check lists ([design tokens](docs/concepts/design-tokens.md)).
- `src/engine/pdf/` - the `PdfEngine` interface and its Chromium implementation in `chromium/`: the
  launch with its sandbox and background-service check, the print page, the page that draws Mermaid
  diagrams and the shared browser ([printing](docs/concepts/printing.md),
  [diagrams](docs/concepts/diagrams.md)). It also holds the print browser's folder and its
  install. `finish/` checks every finished PDF and sets its metadata, with pdf-lib;
  `finished-engine.ts` wraps each engine in it, so no PDF leaves without the check. Its tests in `test/engine/pdf/` print in Chromium or build hostile PDFs byte by byte.
  `src/engine/diagram/` holds the diagram block and its limits; `src/engine/svg/` the one check of
  every SVG, charts included, with its limits and drawing cost ([SVG check](docs/concepts/svg.md)).
- `src/engine/templates/` - the template pipeline: the operator's templates by name (`catalogue.ts`),
  the built-in ones in `builtin/`, as Liquid and CSS files, and the operator's own, read from the
  folder of `templates.dir` (`folder.ts`). A report's document renders in a
  fresh worker with its limits: `host.ts` starts it, `setup.ts` runs LiquidJS inside it
  ([templates](docs/concepts/templates.md)). `src/engine/fonts/` names the bundled font files once
  (`faces.ts`) and reads the operator's (`folder.ts`): the templates embed them, and every text is
  measured from them ([fonts](docs/concepts/fonts.md)).
- `src/engine/values/` - named values: `texts.ts` lists every place of a report that takes one, `check.ts`
  checks them and `fill.ts` fills them in; a text block gets its values in `src/engine/text/fill.ts`
  ([named values](docs/concepts/values.md), [decision 0016](docs/decisions/0016-named-value-placeholders.md)).
- `src/cli/` - the command line: `bin.ts` is the program behind `bin.pagestone`, `index.ts` parses
  the arguments, `files.ts` reads files only under the root folder, and `browser.ts` asks for the
  print browser, the one download, and installs it only with consent
  ([decision 0007](docs/decisions/0007-browser-consent.md)). `src/engine/render.ts` is the path from a validated
  request to a PDF that every interface takes, and `src/engine/errors.ts` what its errors tell.
  `src/cli/template*.ts` hold the commands that make, print, check and list templates.
- `src/engine/schema/` - the JSON Schemas, built in TypeScript, with the validation that returns
  every error with its path and a hint. `npm run schemas` writes them into `docs/schemas/`, where
  the docs site publishes them; never edit those files by hand. `types.ts` holds the TypeScript
  types of the documents, and a test fails while they differ from the types derived from the
  schemas.
- `test/` - tests for `node --test`, in the folder of the part they test (`test/engine/`, ...).
  `test/repository/` holds the rules of the repository: exact pins, the Node.js version, the import
  boundaries and the design tokens' literals. It also checks the doc images, the decision records,
  the code and tests the security baseline names, what the npm package holds and a released
  version's changelog.
  `test/golden/` holds the golden tests; its README says how to update their references.
- `examples/` - the examples that come with Pagestone, each a request with its data files and its
  finished PDF. `src/engine/examples.ts` names them. The command `example`, the docs and the golden
  tests read them from there; the package holds all but the PDFs.
  `templates/` holds the example templates and the sample report of the `template` commands instead.
- `recipes/` - the scripts of the pages in `docs/recipes/`, one folder each. They use Pagestone from
  outside, as a reader runs them, and are not in the package. `test/recipes/` tests them.
- `dist/` - the release build of `src/` (`npm run build`: [scripts/build.ts](scripts/build.ts) with
  [tsconfig.build.json](tsconfig.build.json)), JavaScript with the other files of `src/` such as the
  token stylesheet: what the npm package holds. Never committed.
- `assets/` - icon, README headers (light and dark) and social preview, generated in eizedev/brand.
  Never change them here; change them there and copy them in.
- `docs/` - the pages of the documentation site (`pagestone.dev`), built with Zensical from
  `zensical.toml`. `overrides/` sets the page titles and adds the link preview tags, and
  `scripts/docs-assets.sh` copies the brand images from `assets/`, the golden references'
  pages (the templates reference shows them) and the examples' files into `docs/assets/`, where they are not committed.
  `docs/images/` holds the images of the README and the site, light and dark, drawn by
  `scripts/doc-images.ts` (`npm run images`) and committed. The pictures of printed templates have no
  dark version; `scripts/template-images.ts` (`npm run template-images`) makes them.
- `scripts/` - the growth guards (`growth.ts`, with their measuring in `growth/`), the generators of
  the design tokens (`tokens.ts`) and the published schemas (`schemas.ts`), the drawing of the doc
  images, the decision index (`decisions.ts`) and the copy step of the docs site. `build.ts` and
  `stage-package.ts` build the npm package and install it in a clean folder.
  `mutation.ts` runs the mutation testing and `mutation-issue.ts` writes the weekly run's issue
  ([CONTRIBUTING.md](CONTRIBUTING.md#tests)).
- `styles/` - Vale's project style and vocabulary.
- `.github/` - the CI, mutation testing, tag, release and docs workflows, issue forms, the pull request
  templates (the default one and `release.md`), CODEOWNERS, Dependabot.
- `.claude/settings.json`, `.editorconfig`, `.gitattributes`, `.npmrc`, `.prettierignore`,
  `knip.json`, `.jscpd.json`, `stryker.config.js` - settings for every contributor and tool.

## Commands

Before you push, run the local minimum in [CONTRIBUTING.md](CONTRIBUTING.md#check-your-change):
lint, types, tests and the growth guards with npm, Vale on the Markdown files, and a site build for
a change to the docs. The `scripts` of [package.json](package.json) hold the npm commands;
`npm run format` lets Prettier fix the layout. CI runs the same checks and `npm audit`
([CONTRIBUTING.md](CONTRIBUTING.md#what-ci-runs)).

`npm run growth` keeps code and docs from growing by appending: lines per file and per function,
complexity, unused exports, copied code and lines per docs page. A size budget keeps files that do
not belong out of the npm package. Every offender in the baseline was accepted by a pull request
that named it.
[CONTRIBUTING.md](CONTRIBUTING.md#when-a-growth-guard-fails) says what to do when a guard fails.

**Growth tolerance.** A growth alarm means: stop and check the whole change. Never squeeze lines or
cut words only to pass a number. A pull request may raise a size budget in `scripts/growth.ts`, the
package's (`PACKAGE_BUDGET_KIB`) or the container image's (`IMAGE_BUDGET_MIB`), by up to 10 % of
its value on main, after measuring. It names the raise with its measurement in its Summary.
A new or raised entry in the baseline, a changed limit or a larger raise needs a maintainer's
decision before the merge. The Summary names it, and the work goes on until then.

## Hard rules

- **Input stays contained, and Pagestone stays offline and neutral**, as
  [PRODUCT.md's principles](PRODUCT.md#principles) 1 and 3 say.
  [Decision 0002](docs/decisions/0002-neutral-and-offline.md) lists what an operator can rename and
  what stays fixed.
- **Every connection is listed.** A pull request that adds a connection lists it on
  [network requests](docs/network-requests.md).
- **Never weaken or delete a test to get green.** Say in the pull request whether the code or the test is wrong.
- **A fix comes with a test that fails without it.**
- **CI is green on the exact head** before anything is merged, dependency updates included.
- **A vulnerability is fixed before it is named in public**, as [SECURITY.md](SECURITY.md#what-happens-next)
  says.
- **Pin every third-party package exactly**, with a committed lock file. Prefer a small wrapper of
  our own over a chart wrapper package: those have been hijacked on npm.
- **No secrets, host names, internal addresses or real data** in code, examples, tests or docs.
- **Commit no `node_modules/` and no build output.**

## Rendering rules

Every path from a request to a PDF must keep these. These pages say how the code keeps them:
[printing](docs/concepts/printing.md) for the print page and the check of every finished PDF,
[text](docs/concepts/text.md) for sanitising, [locale](docs/concepts/locale.md), and
[diagrams](docs/concepts/diagrams.md) for the drawing page of Mermaid.
[Templates](docs/concepts/templates.md) covers the template worker, and
[concepts](docs/concepts/index.md#the-time-limit-of-a-render) the time limit of a render (`src/engine/job.ts`).

- The print page runs with JavaScript off, from content set by Pagestone, behind a content security
  policy. Every request from the page is blocked except `data:`, and a navigation of the main
  frame aborts the job.
- Charts and diagrams reach the print page as finished SVG. ECharts renders on the server without a
  browser. Mermaid renders in a separate page the engine controls, behind its own content security
  policy; caller text reaches it only as diagram source, never as script.
- Templates run in a worker with limits on time, memory and output size, and the worker is ended
  when a limit is hit.
- Markdown and HTML fragments pass one sanitising path: no scripts, forms, frames or external
  images.
- Links in a finished PDF use `https`, `mailto` or a fragment (`#`). Every PDF is checked before it
  is returned.
- REST and MCP take no file paths. Only the command line reads files, and only those it is given.
- One timeout covers the whole render. A step that waits on a worker or a browser page gets the
  job's signal. When it aborts, the step stops what it started and lets the job's timeout through
  instead of an error of its own. A step that holds the thread is bounded by its own limits and checked
  when it returns.
- Locale is resolved per aspect, never from the machine's locale or time zone. The order and the
  formats are on [locale](docs/concepts/locale.md).

## Docs and changelogs

- Docs describe the current state. History goes into the changelog, commits and pull requests.
- Docs are British English, in short sentences. Vale helps with both
  ([CONTRIBUTING.md](CONTRIBUTING.md#check-your-change)).
- A maintainer's change people notice adds a changelog entry. Format, commits and what outside
  contributors do: [CONTRIBUTING.md](CONTRIBUTING.md#changelog-and-commits).
- Describe a change people see on the one page that owns its topic. Rewrite that page's section
  instead of adding a paragraph beside the old one.
- Check the overview pages (README, PRODUCT.md, the docs start page `docs/index.md`). Correct what
  the change made false; link instead of copying.
- The README is a short quick start for GitHub and npm: what Pagestone is, how to install it, and
  links to the site for the rest. It repeats a site fact only where a newcomer needs it on that page.
  It links docs pages by their address on the site (`https://pagestone.dev/...`), never a
  `docs/*.md` file. npm keeps the README of each release as it was: renaming a page or heading it
  links, or a repository file or image it names, breaks those copies, so avoid it.
  [scripts/readme-links.ts](scripts/readme-links.ts) checks the current README against its site.
- Public text is plain English: the important point first, one statement per sentence, no emojis.

## Reviews and merging

### Reviews

- A review judges the product after the change, not the diff: whole files, pages and flows.
  It also asks whether the change makes sense, reshapes instead of appending, and leaves every check on.
- Whoever wrote a change does not review it. An independent review is done by a person or a
  separate AI session that did not write the change. A maintainer's AI-written change gets one
  before it is pushed; for outside contributors it is strongly recommended. Findings come back
  as change requests.
- The changes of a release are reviewed together on the finished branch
  ([RELEASING.md](RELEASING.md#the-release-pull-request)). That review also judges it as user,
  operator and developer, with the packed package or the container image.
- A finding is fixed when the change does not do what was agreed, breaks something that worked, or
  loses or exposes data. Such fixes are checked until they work; a part that cannot be made to work
  stays out of the merge. Other findings become issues. A vulnerability, also one that only slows or
  stops the server, is never a public one: [SECURITY.md](SECURITY.md) says how to report it.
- Looking for new problems ends after two rounds of review on one change.
- A change to what a caller can send or reach gets an adversarial security review.

### Merging

Maintainers are listed in [.github/CODEOWNERS](.github/CODEOWNERS). A merge needs green CI on the
exact head ([hard rules](#hard-rules)) and an independent review ([reviews](#reviews)).

- A maintainer merges, or an AI agent a maintainer has explicitly allowed to merge for that work.
- Releases and changes to rule files wait for a maintainer's own merge. Rule files are this file,
  `PRODUCT.md`, `CONTRIBUTING.md`, `SECURITY.md`, `RELEASING.md`, `docs/versioning.md`, the pull
  request templates, `tag.yml` and `release.yml` in `.github/workflows/`, `.github/CODEOWNERS`,
  `.vale.ini` with `styles/`, `scripts/growth.ts` with `scripts/growth-baseline.json`,
  `stryker.config.js` (its exclusions hide code from mutation testing), and the decision records.
- CI for Dependabot: its pull request runs CI only when a maintainer adds the label `run-ci` after
  reading the update. Check that the head commit is the one you read, and add `run-ci` after any
  other label: a later label starts a run without it. Each new commit on it, your own included,
  needs the label again: remove it and add it. Until then `done` fails, so no update is merged
  before its checks ran on what was read.

## Issues and pull requests

- An issue is a defect, a risk or a feature request. Maintainers put each one on a milestone.
- Maintainers' issues and pull requests (also those their agents open) each have one text: the
  description, kept current. It says the problem, how to reproduce it, the cause and the solution.
  An issue holds a proposal with its reason, never a decision: anyone can write one, so it is judged
  before anything is built. The pull request says what was decided and why.
  "Worth knowing" adds a wrong turn when it spares the next person time. No work logs, review rounds
  or lists of files read or changed. Maintainers comment only to talk with other people.
- Someone else's issue or pull request keeps its text: cause, decision and solution go into one
  reply, kept current. Contributors only fill in the template.
- A lasting design decision becomes a
  [decision record](CONTRIBUTING.md#record-a-decision).
- One change per pull request, except a release's; how to open one is in [CONTRIBUTING.md](CONTRIBUTING.md#pull-request).
  A change to the public interface, MCP tools included, follows [versioning](docs/versioning.md).

## Exceptions to the repository standards

None.
