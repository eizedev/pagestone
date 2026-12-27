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

A maintainer collects the changes of a release on a local branch `release/<version>`, one commit per
change, and has the finished branch reviewed as a whole. It then goes up from that branch as one
draft pull request with the version and the changelog, from [the release
template](.github/PULL_REQUEST_TEMPLATE/release.md). The maintainer merges it with "Rebase and
merge", which keeps the commits. That merge decides on the release. A fix after the upload is a
commit of its own. When the branch conflicts with `main`, the maintainer builds it anew on `main` as
`release/<version>-again` and opens a new pull request.

Once CI has passed on the newest commit this brings to `main`, the [tag
workflow](.github/workflows/tag.yml) sets the tag `v<version>` on it. It knows a release by the name
of the branch. Where that workflow is switched off or cannot set the tag, the maintainer pushes the
tag on that same commit, never on a later one. When CI cannot pass on it, the fix goes up as another
release pull request, from `release/<version>-again`. The tag then belongs on the newest commit of
that one: the workflow refuses the earlier commit, and it fails when the tag is already on it. Such
a tag is never published. The maintainer cancels the release workflow it started, rejects the version
if npm already holds it staged, and deletes the tag. "Re-run all jobs" on the tag workflow's run for
the later commit then sets it anew.

Before deleting a tag to hold a release back, switch the workflow off with the repository variable
`TAG_RELEASE_ENABLED`. Otherwise a repeated CI run sets the tag again.

## Check what you install

- The npm package: [check the package](docs/getting-started/quick-start.md#verify).
- The container image: [the container page](docs/getting-started/container.md#container-image)
  verifies its signature before the first start, and
  [published images](docs/getting-started/container.md#published-images) explains its tags and
  weekly rebuilds.
