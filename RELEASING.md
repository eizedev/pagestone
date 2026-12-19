# Releasing

Only maintainers release. This page is their checklist; the release pull request template holds the
same steps as boxes to tick.

A release is one npm package, `pagestone`, from one tag, `v<version>`. The release workflow
([`release.yml`](.github/workflows/release.yml)) stages the package on npm. A maintainer approves
the staged version on npm with two-factor authentication. Then it goes live. The same tag publishes
the [container image](#the-container-image). Staged publishing and
trusted publishers are described by `npm help stage` and `npm help trust`.

The first release needs the [one-time setup](#one-time-setup) first. Prerelease versions such as
`0.2.0-rc.1` are not supported: npm needs a dist-tag for them, and the workflow sets none.

## Each release

### 1. Walk through the docs

- Pack the package and install it in a clean folder, as people do:
  `node scripts/stage-package.ts --out <folder>` leaves the tarball there; install it with
  `npm install <folder>/pagestone-<version>.tgz` in an empty project.
- Follow the getting-started pages exactly as written. Fix what does not run.
- Have someone who did not write them review the whole documentation against the release: the
  README, the docs site and the changelog.

### 2. Prepare one pull request

Open it from a branch `release/v<version>` with the release template:

```bash
gh pr create --draft --template release.md
```

- Move the `[Unreleased]` entries of [CHANGELOG.md](CHANGELOG.md) under `## [<version>] - <date>`.
- On the [upgrading page](docs/upgrading.md), rename "In the next release" to
  "From 0.x to 0.y", with the anchor of the version it starts from: "From 0.1 to 0.2" is
  `{ #from-0-1 }`. In the changelog, point the links to
  `https://pagestone.dev/upgrading/#next` at that anchor. A release without a break has no
  section there. The first section replaces the sentence that no release has a breaking change yet.
- Set `version` in `package.json` with `npm version <version> --no-git-tag-version`, which updates
  `package-lock.json` too. Pick the version by [versioning](docs/versioning.md). For 0.1.0, also
  remove `"private": true`: it guards against publishing before the first release.
- For 0.1.0, check that `package.json` names the command `pagestone` in `bin`, and decide whether
  the package has `exports`. Without `exports`, every file in `dist/` can be imported. A test fails
  for a released version without `bin`, so 0.1.0 waits for the command line. `scripts/stage-package.ts` must run the command from the
  clean folder as people run it.
- Check that every dependency is still maintained, as [CONTRIBUTING.md](CONTRIBUTING.md#dependencies)
  says for a new one. Name what you find in the pull request.
- Check the npm that the `publish` job pins: `NPM_VERSION` in `release.yml` against
  `npm view npm dist-tags.latest`. When it is behind, raise it in this pull request, with
  `NPM_INTEGRITY` from `npm view npm@<version> dist.integrity`, in one commit. Take the integrity on
  a machine you trust: CI compares against it and cannot check it. A new major of npm can change
  `npm stage`: read its release notes first.
- Before you open this pull request, check the print browser: `playwright-core` in `package.json`
  against `npm view playwright-core dist-tags.latest`. A release prints with the newest stable
  Chrome Headless Shell, the one that version pins. When it differs, raise it in a pull request of
  its own and merge that first: its `golden` job shows what the new Chromium moves, and its
  references are updated there.
- Write the release summary into the description: every change people notice.
- CI checks that a released version has its changelog section and is not private
  (`test/repository/release.test.ts`), and builds, packs and installs the package (the job
  `package`).
- A maintainer merges it.

### 3. Tag

Tag the merge commit right after the merge, with an annotated tag, and push it:

```bash
git tag -a v<version> -m "pagestone <version>" <merge commit>
git push origin v<version>
```

Only maintainers can create, move or delete a `v*` tag (the tag ruleset "Release tags"). Check in
Actions that the tag has its run of "Release" and that its jobs run: skipped jobs mean the variable
`NPM_RELEASE_ENABLED` of the [one-time setup](#one-time-setup) is missing.

### 4. Approve on npm

The `build` job:

- checks that the tag is `v` plus the version in `package.json`, that the package is not private,
  and that the commit is on main
- waits up to 60 minutes for the green CI run of the push to main of that commit. A CI run that
  failed ends the wait: re-run it, then the job
- installs, checks the registry signatures (`npm audit signatures`), then builds, packs and installs
  the package in a clean folder (`scripts/stage-package.ts`). Its log lists every file of the
  tarball and its integrity
- runs lint, types and tests only after the pack: they cannot change the tarball

The `publish` job:

- installs npm only from a tarball whose integrity `release.yml` pins
- refuses a tarball whose integrity differs from the one `build` recorded, or whose `package.json`
  does not match the tag
- stages the tarball on npm with provenance: `npm stage publish --provenance`

Before you approve:

- Read `release.yml` at the tag: that version ran.
- Check name, version and publisher: `npm stage list pagestone`.
- Fetch the staged tarball and compare its integrity with the run's summary:

  ```bash
  npm stage download <stage-id>
  echo "sha512-$(openssl dgst -sha512 -binary pagestone-<version>.tgz | openssl base64 -A)"
  ```

Then approve with two-factor authentication:

```bash
npm stage approve <stage-id>   # or: npm stage reject <stage-id>
```

You can also approve on npmjs.com, account settings, Staged Packages. No workflow token can approve,
and an unapproved version never goes live. After the approval,
`npm view pagestone@<version> dist.integrity` shows the integrity from the run's summary.

### 5. GitHub release

- Publish a GitHub release for the tag: a short summary, the changelog section and a link to it.
- End it with a section `## Contributors`. It thanks everyone whose pull request is in the release,
  except maintainers and bots.
- Once it is out, look at the README on npm and the docs site, light and dark, wide and at phone
  width. Each image must show. A problem here is fixed in the docs, or with a patch release.

## When something goes wrong

- **A check of `build` fails, before anything is staged.** Fix it in a pull request. The tag then
  points at a commit without the fix, and only an admin can move or delete it. Either an admin
  deletes the tag and tags the new merge commit, or the fix is released as the next patch version.
  A tag nobody saw on npm can be moved; once a version is live, never move its tag.
- **The staged version is wrong.** Reject it (`npm stage reject <stage-id>`) and release the fix as
  the next patch version. npm counts a staged version against its versions; whether a rejected one
  can be staged again is not checked, so do not plan on it.
- **CI of the tagged commit failed.** Re-run that CI run, then the `build` job.
- **`publish` fails before npm staged anything**, for example on a trusted publisher that does not
  match. Fix the setting on npm, then re-run `publish`: it stages the same tarball, as long as
  the run's artifact exists (seven days); later, re-run the whole run. Check with
  `npm stage list pagestone` first that nothing is staged, so nothing is staged twice.
- **A wrong version is live.** A live version stays. Deprecate it with
  `npm deprecate pagestone@<version> "<reason>"` and release the fix as the next patch version.

## The container image

The tag also publishes the [container image](docs/getting-started/container.md) as
`ghcr.io/eizedev/pagestone`, in the jobs `image-check` and `image` of `release.yml`:

- `image-check` runs CI's checks of the image at the tag, on amd64 and arm64, with the
  vulnerability scan (`image-check.yml`).
- `image` waits for a reviewer of the environment `ghcr`. Approve it once the `build` job passed and
  you staged or approved the npm version; reject it when you rejected that version. It refuses a
  version that is on GHCR already, builds both platforms, pushes `<version>`, `<major>.<minor>` and
  `latest` with provenance and SBOM, starts the pushed image on both platforms, signs its digest
  with cosign and scans it (`image-publish.yml`).

After the first push, `cosign verify` as on the container page shows the signature.

`latest` moves only with the highest release: a patch of an older line pushes `<version>` and
`<major>.<minor>`.

Every Monday, `image.yml` rebuilds the highest release from its tag, without an approval. The
Dockerfile's `apt-get upgrade` brings Debian's fixes:

- A rebuild that installs the same Debian packages as the published `<major>.<minor>` pushes
  nothing. The comparison runs on amd64: a change only on arm64 waits for the next one on amd64.
  The run's summary lists the packages that changed. That week the run scans the published
  `<major>.<minor>` on both platforms instead, with main's scanner, so a new advisory reaches code
  scanning without waiting for a rebuild. Its findings replace those of the image's last scan,
  which used the tag's scanner: a newer scanner can open or close alerts by itself. A finding it
  reports, such as one in Chromium or an npm package, needs a patch release; one only on arm64
  may also go with the next rebuild.
- Otherwise the rebuild is checked like a release, then pushed as `<version>-r<n>`, the next free
  number, which never moves. Once that image runs on both platforms and is signed, with provenance
  and SBOM, `<major>.<minor>` and `latest` move to it. `<version>` stays the image that was
  released. One check differs from a release: a critical or high finding does not stop the
  rebuild, since the published image has it too. The scan after the push reports it.
- It pushes nothing while the image of the highest tag is not on GHCR, for example while a new
  release waits for its approval. It runs the tag's files, its scanner included. Before the first
  release tag it ends without a rebuild or a scan, and without an issue, so `IMAGE_RELEASE_ENABLED`
  can be set in the one-time setup before the first release.
- A failed rebuild or scan opens the issue "Image rebuild failed", or comments on the open one.
  Close it once a run passed; "Run workflow" on `image.yml` retries from main.

A release or a rebuild whose run failed after the push leaves `<version>` or `<version>-r<n>` on
GHCR, and a second run stops at it. When that image is signed, move the tags to it by hand with
the digest from the run's log, `latest` only for the highest release:

```sh
docker buildx imagetools create --tag ghcr.io/eizedev/pagestone:<major>.<minor> \
  --tag ghcr.io/eizedev/pagestone:latest ghcr.io/eizedev/pagestone@<digest>
```

GitHub disables a scheduled workflow after 60 days without activity in the repository: check in
Actions that it still runs.

The scans of main, the releases, the rebuilds and the weekly scan go to code scanning, which lists them to
maintainers only. A pull request's scan shows counts on its log, as code scanning would show its
findings to every reader; run Grype on the image yourself to see them. A critical or high finding
with a fix that a rebuild does not remove, such as one in Chromium or an npm package, needs a patch
release. Grype is a pinned download in `.github/actions/scan-image/action.yml`: raise its version
and checksums there by hand. Syft, which `image-check.yml` uses to check that the scan sees the
libraries the package carries, is pinned the same way in that workflow.

The package carries the builds of ECharts and Mermaid in `dist/vendor/`, which npm and
`npm audit` do not see. Each has a `package.json` the build writes, so Grype, the image's SBOM and
the server's `started` line do. Both are `devDependencies`, so Dependabot and `npm audit` in
the repository report their advisories. An advisory for either needs the `devDependency` raised and
a patch release; the build copies the new version. The code of other libraries in a build, such
as `zrender` in ECharts or `dompurify` in Mermaid, has no manifest. Its version follows the
library's, so an advisory for it needs a check of the library's release notes.

Before a release, compare `docker/seccomp.json` with the latest `seccomp/` tag of
[moby/profiles](https://github.com/moby/profiles): the profile is Docker's default with one entry
added, and a newer default replaces it whole, with the hash in `test/repository/container.test.ts`.

## One-time setup

Done once, before the first release. `npm view pagestone` answers E404 while the package is not on
npm.

On npm, with an account that has two-factor authentication:

1. Create the package with a placeholder version, `0.0.0-stage`. npm adds a trusted publisher only
   to a package that exists, and the placeholder must not be a version that a tag will stage. In an
   empty folder, write a short README and a `package.json` with these fields:
   `"name": "pagestone"`, `"version": "0.0.0-stage"`,
   `"description": "Placeholder for staged publishing"`, `"license": "MIT"`, and the `repository`
   of this repository's `package.json`. Then:

   ```bash
   npm pack --pack-destination ..
   npm publish ../pagestone-0.0.0-stage.tgz --tag stage
   ```

   npm requires `--tag` for a prerelease version. After the first approved release, check with
   `npm view pagestone dist-tags` that `latest` names the release, not the placeholder.
2. Add a trusted publisher to the package `pagestone` that may stage, not publish. On the command
   line:

   ```bash
   npm trust github pagestone --file release.yml --repo eizedev/pagestone --env npm --allow-stage-publish
   ```

   On npmjs.com it is the package's settings: GitHub Actions, owner `eizedev`, repository
   `pagestone`, workflow `release.yml`, environment `npm`, "Allow npm publish" unchecked and no
   dist-tag action.
3. Set the package's publishing access to "Require two-factor authentication and disallow tokens".

On GitHub:

1. The environment `npm`, without required reviewers, deploying from tags `v*` only.
2. The tag ruleset "Release tags" for `refs/tags/v*`: creating, moving and deleting a tag is
   restricted, and only the admin role bypasses it.
3. The repository variable `NPM_RELEASE_ENABLED` set to `true`, after step 2 on npm:
   `gh variable set NPM_RELEASE_ENABLED --body true`. Until then a tag starts a run of "Release"
   whose jobs are all skipped: a skipped run releases nothing.
4. The environment `ghcr`, with the maintainers as required reviewers, deploying from tags `v*`
   only: under "Deployment branches and tags", "Selected branches and tags" with one rule, ref
   type Tag and name pattern `v*`. Remove a rule for the branch `main` if it has one.
5. The environment `ghcr-rebuild` for the weekly rebuild, without reviewers, deploying from the
   branch `main` only. Create it before step 6: a workflow that names an environment that does not
   exist creates it without any rule. In Settings, Environments, "New environment":
   1. Name it `ghcr-rebuild` and select "Configure environment".
   2. Leave "Required reviewers" unchecked and add no secrets or variables.
   3. Under "Deployment branches and tags", choose "Selected branches and tags" and select "Add
      deployment branch or tag rule". Choose ref type Branch, enter the name pattern `main`, and
      select "Add rule".
6. The repository variable `IMAGE_RELEASE_ENABLED` set to `true`:
   `gh variable set IMAGE_RELEASE_ENABLED --body true`. Until then neither a release nor the
   weekly rebuild publishes an image.
7. After the first push: make the package `pagestone` public in its settings on GitHub (GHCR
   creates it private), and check that it is linked to this repository.

## Why the setup looks like this

- No npm token is stored in GitHub.
- A version goes live only when a maintainer approves it on npm with two-factor authentication. The
  workflow can only stage, and only maintainers create release tags. So the environment `npm` has
  no reviewers: a second approval in GitHub would gate the same step again.
- The `build` job has no publishing right. Only `publish` holds the OIDC token, and it runs nothing
  from the repository.
- Provenance attests the workflow and the commit that built the tarball.
- The same script that stages the package in a release runs on every pull request, so a package that
  does not install is found before the tag.
