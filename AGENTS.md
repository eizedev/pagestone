# AGENTS.md

Pagestone is a self-hosted report engine: data, text, a report schema and design tokens in, a
branded multi-page PDF out, through REST, a command line and MCP. It ships as one npm package,
`pagestone`, and a container image, written in TypeScript on Node.js 24.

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
| The five questions a feature answers, what a pull request delivers | [PRODUCT.md](PRODUCT.md#before-building-a-feature) |
| Lasting decisions and their reasons | [docs/decisions/](docs/decisions/index.md), format in [0001](docs/decisions/0001-record-decisions.md) |
| The public interface, what counts as breaking, deprecations | [docs/versioning.md](docs/versioning.md) |
| Rules for agents and maintainers, the layout, the hard and rendering rules | this file |
| Adding a dependency, deprecating something | [CONTRIBUTING.md](CONTRIBUTING.md#dependencies), [docs/versioning.md](docs/versioning.md#how-a-deprecation-works) |
| Local checks, changelog entries, commits, how to record a decision | [CONTRIBUTING.md](CONTRIBUTING.md) |
| What a vulnerability is here and how to report it | [SECURITY.md](SECURITY.md) |
| What changed in each release | [CHANGELOG.md](CHANGELOG.md) |
| Spelling and project vocabulary of the docs | [.vale.ini](.vale.ini) and `styles/` |
| Logo, icon, headers and social preview | [eizedev/brand](https://github.com/eizedev/brand), copied into `assets/` |
| The plan, open work and its order | [milestones](https://github.com/eizedev/pagestone/milestones) and issues |
| Who reviews and merges | [.github/CODEOWNERS](.github/CODEOWNERS) and [Reviews and merging](#reviews-and-merging) |

These join the table with the pull requests that bring them:

- the toolchain and its commands ([#3](https://github.com/eizedev/pagestone/issues/3))
- the design tokens ([#4](https://github.com/eizedev/pagestone/issues/4))
- the growth guards and their limits ([#5](https://github.com/eizedev/pagestone/issues/5))
- CI ([#6](https://github.com/eizedev/pagestone/issues/6))
- the docs site ([#7](https://github.com/eizedev/pagestone/issues/7)) with the "Network requests"
  page ([#2](https://github.com/eizedev/pagestone/issues/2))
- the release process ([#9](https://github.com/eizedev/pagestone/issues/9))

## Layout

- `assets/` - icon, README headers (light and dark) and social preview, generated in eizedev/brand.
  Never change them here; change them there and copy them in.
- `docs/` - the documentation: [versioning](docs/versioning.md) and the
  [decision records](docs/decisions/index.md). The site around it comes with #7.
- `styles/` - Vale's project style and vocabulary.
- `.github/` - issue forms, the pull request template, CODEOWNERS, Dependabot.
- `.claude/settings.json`, `.editorconfig`, `.gitattributes` - settings for every contributor and tool.

The source will be split into `engine`, `cli`, `server` and `mcp`. `engine` imports from none of the
others, and `cli`, `server` and `mcp` do not import from each other; a lint rule will check it (#3). A
later split into packages keeps `pagestone` as the package people install.

## Commands

Before you push, run the local minimum in [CONTRIBUTING.md](CONTRIBUTING.md#check-your-change).
Today that is Vale on the Markdown files:

```bash
vale $(git ls-files '*.md')
```

The commands for code arrive with #3 and #5, and CI with #6; each pull request adds its commands here.

## Hard rules

- **Input stays contained.** Data, text, report schemas, design tokens and templates are untrusted.
  Nothing in them runs code, reads a file, reaches the network, or reaches another caller's job.
- **Offline.** Nothing fetches from the internet at run time: fonts and chart libraries are
  bundled, and the container image brings Chromium. An npm install downloads Chromium once. No
  telemetry, no update check, no error reporting. Pagestone connects only to targets the operator
  configures.
- **Every connection is listed.** A pull request that adds a connection lists it on the "Network
  requests" page that #2 creates.
- **Neutral.** The operator must be able to rename every place people see the name Pagestone. Fixed
  are the npm name, the `PAGESTONE_` environment prefix, the MCP tool names and the schema field
  names. The decision record of #2 will hold the full list.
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

Every path from a request to a PDF must keep these. They are design rules for the code to come.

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
- One timeout covers the whole render.
- Locale is resolved per aspect (language, numbers, dates, time zone): the request's aspect, the
  request's tag, the operator's aspect, the operator's tag. Never the machine's locale or time zone.

## Docs and changelogs

- Docs describe the current state. History goes into the changelog, commits and pull requests.
- Docs are British English, in short sentences. Vale checks both
  ([CONTRIBUTING.md](CONTRIBUTING.md#check-your-change)).
- A maintainer's change people notice adds a changelog entry. Format, commits and what outside
  contributors do: [CONTRIBUTING.md](CONTRIBUTING.md#changelog-and-commits).
- Describe a change people see on the one page that owns its topic. Rewrite that page's section
  instead of adding a paragraph beside the old one.
- Check the overview pages (README, PRODUCT.md, the docs start page once it exists). Correct what
  the change made false; link instead of copying.
- Public text is plain English: the important point first, one statement per sentence, no emojis.

## Reviews and merging

### Reviews

- A review judges the product after the change, not the diff: whole files, pages and flows.
  It also asks whether the change makes sense, reshapes instead of appending, and leaves every check on.
- Whoever wrote a change does not review it. An independent review is done by a person or a
  separate AI session that did not write the change. A maintainer's AI-written change gets one
  before the pull request; for outside contributors it is strongly recommended
  ([PRODUCT.md](PRODUCT.md#what-a-contribution-delivers)). Findings come back as change requests.
- A larger feature gets reviews as user, operator and developer, run with the packed package or the
  container image.
- A change to what a caller can send or reach gets an adversarial security review until it finds
  nothing new.

### Merging

Maintainers are listed in [.github/CODEOWNERS](.github/CODEOWNERS). A merge needs green CI on the
exact head ([hard rules](#hard-rules)) and an independent review ([reviews](#reviews)).

- A maintainer merges, or an AI agent a maintainer has explicitly allowed to merge for that work.
- Releases and changes to rule files wait for a maintainer's own merge. Rule files are this file,
  `PRODUCT.md`, `CONTRIBUTING.md`, `SECURITY.md`, `docs/versioning.md`, the pull request template,
  `.github/CODEOWNERS`, `.vale.ini` with `styles/`, and the decision records.

### Issues and pull requests

- An issue is a defect, a risk or a feature request. Maintainers put each one on a milestone.
- A design decision on an issue is written as a comment there. A lasting one becomes a
  [decision record](CONTRIBUTING.md#record-a-decision).
- One change per pull request; how to open one is in [CONTRIBUTING.md](CONTRIBUTING.md#pull-request).
  A change to the public interface follows [versioning](docs/versioning.md).
- A changed MCP tool description or schema: the changelog says that clients must reconnect.

## Exceptions to the repository standards

None. Parts of the standard that are not built yet are open issues, not exceptions: CI (#6), the
docs site (#7) and the release ruleset (#9).
