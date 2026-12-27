# Releasing

The maintainer releases Pagestone. A release is the npm package `pagestone` and the container image
`ghcr.io/eizedev/pagestone`, both built from one tag `v<version>`.

- **What a contribution adds.** The changelog entries under `[Unreleased]` in
  [CHANGELOG.md](CHANGELOG.md) become the release notes
  ([CONTRIBUTING.md](CONTRIBUTING.md#changelog-and-commits)). [Versioning](docs/versioning.md) says
  which version a change needs. A contributor's pull request is merged by itself and does not wait
  for a release.
- **How it is published.** The [release workflow](.github/workflows/release.yml) builds both from
  the tag. The npm package is published through trusted publishing with provenance, without a
  stored token, and goes live only after the maintainer approves it with two-factor
  authentication. The image is signed with cosign and carries provenance and an SBOM.
- **Docs and announcement.** Once the tag's run passed, the maintainer publishes the GitHub
  release of the tag. That publishes the [docs site](https://pagestone.dev) from the tag
  ([docs workflow](.github/workflows/docs.yml)), so it describes the version people install, not
  main, and links the release to a discussion in
  [Announcements](https://github.com/eizedev/pagestone/discussions/categories/announcements)
  ([announce workflow](.github/workflows/announce.yml)).
- **Fixes.** A version that is live on npm is never replaced. A bad one is deprecated, and the fix
  comes as the next patch release.

## The release pull request

The maintainers' changes for a release come in one pull request, together with the version and the
changelog, from [the release template](.github/PULL_REQUEST_TEMPLATE/release.md).

1. The list of changes is fixed before the work starts. What comes up later goes into the next release.
2. The changes are collected on a local branch `release/<version>`, one commit per change.
3. The finished branch is reviewed as a whole, and the fixes once more, before it is uploaded.
4. It is uploaded once, as a draft. An earlier upload is only for what nothing but CI can test.
5. The maintainer merges it with "Rebase and merge", so main keeps one commit per change. That merge
   decides on the release.

An urgent fix takes the same way with one change.

## Check what you install

- The npm package: [check the package](docs/getting-started/quick-start.md#verify).
- The container image: [the container page](docs/getting-started/container.md#container-image)
  verifies its signature before the first start, and
  [published images](docs/getting-started/container.md#published-images) explains its tags and
  weekly rebuilds.
