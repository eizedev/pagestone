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

Pagestone has no code yet; the TypeScript toolchain comes with
[#3](https://github.com/eizedev/pagestone/issues/3) and needs Node.js 24 or later. For the docs
you need [Vale](https://vale.sh/docs/install).

## Make a change

1. Fork the repository.
2. Create a branch named after the change's Conventional Commits type: `feat/...`, `fix/...`,
   `docs/...` and so on.
3. Write the test first for a fix. Watch it fail, then fix the code.
4. Run the checks below.
5. Update the docs. A changelog entry is welcome (see below).
6. Open a pull request.

## Check your change

Every change to Markdown:

```bash
vale $(git ls-files '*.md')
```

[`.vale.ini`](.vale.ini) sets the rules: Vale's spelling check, the project's vocabulary in
`styles/config/vocabularies/Pagestone/` and British spelling (`styles/Pagestone/British.yml`).
Accept a correctly spelt project term in the vocabulary; never add a typo to it to clear an alert.

The checks for code (lint, types, tests, growth guards) join this section with the pull requests
that bring them, [#3](https://github.com/eizedev/pagestone/issues/3) and
[#5](https://github.com/eizedev/pagestone/issues/5). Heavy checks (browser, container image) will run
in CI only.

## Tests

- The [hard rules](AGENTS.md#hard-rules) on tests apply: a fix comes with a test that fails without
  it, and no test is weakened or deleted to get green.
- If a test fails, the code or the test is wrong. Say which in the pull request.
- A test checks what people get: the PDF, the answer, the exit code. It checks values and types, not
  the wording of a message.

## Changelog and commits

- Add an entry under `[Unreleased]` in [CHANGELOG.md](CHANGELOG.md) for a change people notice. It
  is welcome, not required: if it is missing, the maintainer adds it before the merge. A break is
  marked **Breaking**, with who is affected and what to do ([versioning](docs/versioning.md)).
- Once your pull request is open, end your entry with it and your name, after any issue link:
  `([#123](https://github.com/eizedev/pagestone/pull/123), thanks @you)`. If you leave it out, the
  maintainer adds it.
- Use [Conventional Commits](https://www.conventionalcommits.org/) with the area as scope where one
  fits: `feat(engine): ...`, `fix(cli): ...`, `docs: ...`.

## Pull request

- Link the issue. Write `Fixes #n` in the description, not in commit messages.
- A change to docs or code fills in the template's whole-change check: what you read whole, and how
  you reshaped it instead of appending.
- Say what you tested.
- An independent review before you open the pull request is strongly recommended.
  [PRODUCT.md](PRODUCT.md#what-a-contribution-delivers) says why; [AGENTS.md](AGENTS.md#reviews-and-merging)
  has the reviews a change gets and who merges it.

## Dependencies

- Check the licence of every library you add. It must be permissive and free for companies.
- Check that it is maintained: its last release, whether its repository is archived, whether npm
  marks it deprecated, and whether a successor is announced.
- Pin it to an exact version ([AGENTS.md](AGENTS.md#hard-rules)).
- It must work offline: nothing it does at run time may fetch from the internet.

## Deprecate something

[Versioning](docs/versioning.md) has the policy. Before 1.0.0, every break is marked **Breaking** in
the changelog. From 1.0.0, nothing public goes away without a deprecation first. A pull request that
deprecates something delivers:

- the next free id `PGS-DEP-NNNN` from the register on the versioning page
- a warning at run time when a caller uses the old form, naming the id and the replacement
- where possible, the old form keeps working
- a test that uses the old form and checks the warning and the result
- the register entry and a changelog entry with the id

## Record a decision

A lasting decision gets a record in `docs/decisions/`. Reversible choices with little impact do not.
[0001](docs/decisions/0001-record-decisions.md) defines the format.

1. Copy the layout of an existing record. Take the next free number and link the issue or pull
   request the decision comes from.
2. Write "reason not recorded" where no source gives the reason. Never guess one.
3. Add the record to the [index](docs/decisions/index.md).

A record stays `proposed` while its behaviour is not on main. The pull request that merges the
behaviour sets it to `accepted` and sets the date. To change an accepted decision, write a new
record, set the old one to `status: superseded` with `superseded_by: <new file>`, and link both ways.
