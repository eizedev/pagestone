## Release <version>

<!-- The release pull request (RELEASING.md). Open it with: gh pr create --draft --template release.md
A maintainer merges it, then tags the merge commit. Tick each line when it is done. -->

Release summary for the maintainer: every change people notice, with a picture where it shows.

## Release checklist ([RELEASING.md](https://github.com/eizedev/pagestone/blob/main/RELEASING.md))

Before the merge:

- [ ] For 0.1.0: the trusted publisher, the environments and the variables [RELEASING.md](https://github.com/eizedev/pagestone/blob/main/RELEASING.md) names before the first release are in place
- [ ] For 0.1.0: the environment `github-pages` deploys from tags `v*` only, with no rule for `main`
- [ ] 1. Docs walked through with the packed package; what did not run is fixed
- [ ] 1. Docs reviewed by someone who did not write them
- [ ] 1. Sizes on the getting-started page measured again with the packed package
- [ ] 2. `CHANGELOG.md`: `[Unreleased]` read as release notes for users of the previous release and moved under `## [<version>] - <date>`; every **Breaking** entry links its section on the upgrading page
- [ ] 2. Upgrading page, if the release breaks something: "In the next release" renamed to "From <previous> to <version>"
- [ ] 2. `version` in `package.json` and `package-lock.json` set by [versioning](https://github.com/eizedev/pagestone/blob/main/docs/versioning.md); for 0.1.0, `"private": true` and the README's paragraph that 0.1.0 is not on npm yet removed
- [ ] 2. For 0.1.0: `bin` names the command `pagestone`, `exports` decided, and `scripts/stage-package.ts` runs the command
- [ ] 2. Dependencies still maintained; `NPM_VERSION` in `release.yml` checked against npm's latest
- [ ] 2. `playwright-core` is npm's latest, raised before this pull request if it was behind
- [ ] CI green on this pull request's head, the job `package` included

After the merge:

- [ ] 3. Tag `v<version>` on the merge commit pushed; one run of "Release"
- [ ] 4. Staged tarball downloaded, its integrity equal to the run's summary, then approved on npm
- [ ] Container image approved in the environment `ghcr`; `cosign verify` passes; its scan listed in code scanning; for 0.1.0, the package made public
- [ ] 5. GitHub release published; its "Docs" run deployed the site, and for an older line run again on the newest tag; README on npm and the docs site looked at
