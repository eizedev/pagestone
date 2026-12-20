# Releasing

The maintainer releases Pagestone. This page describes how a release runs, so contributors and
users know what happens between a merge and a version they can install. The maintainer's own step
by step notes are not kept in the repository.

A release is the npm package `pagestone` and the container image `ghcr.io/eizedev/pagestone`, both
from one tag `v<version>`. [Versioning](docs/versioning.md) says which version a change needs.

## How a release runs

1. **Version and changelog.** The `[Unreleased]` section of [CHANGELOG.md](CHANGELOG.md) becomes
   the release notes, with each break linked to its section on the
   [upgrading page](docs/upgrading.md). `version` in `package.json` is set.
2. **Release pull request.** One pull request, opened with
   [the release template](.github/PULL_REQUEST_TEMPLATE/release.md), carries these changes. Before
   it merges, the docs are walked through with the packed package installed in a clean folder, and
   CI builds, packs and installs the package as people do.
3. **Tag.** The maintainer tags the merge commit `v<version>`. Only maintainers can create these
   tags.
4. **Build and stage.** The [release workflow](.github/workflows/release.yml) checks that the tag
   matches the version and that CI passed on that commit. It builds the package, packs it and
   installs it in a clean folder, then runs the checks. A separate job, the only one with
   publishing rights, stages that same tarball on npm through trusted publishing with provenance.
   No npm token is stored anywhere.
5. **Approve.** The staged version goes live only when the maintainer approves it on npm with
   two-factor authentication. The container image waits for its own approval, then is built for
   amd64 and arm64, pushed with provenance and an SBOM, signed with cosign and scanned.
6. **Publish the release.** A GitHub release with the changelog section is published. That
   publishes the [docs site](https://pagestone.dev) from the tag, so the site describes the
   version people install, not main.

The latest release's image is rebuilt every week when Debian has new packages for it
([published images](docs/getting-started/container.md#published-images)). A version that is live
on npm is never replaced: a fix comes as the next patch release. Prerelease versions such as
`0.2.0-rc.1` are not published.

## Check what you install

- The npm package: [check the package](docs/getting-started/quick-start.md#verify) shows its
  provenance and how `npm audit signatures` checks it.
- The container image: [the container page](docs/getting-started/container.md#container-image)
  verifies its signature with cosign before the first start, and shows its provenance and SBOM.
