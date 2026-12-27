## Release <version>

<!-- The release pull request (RELEASING.md). Open it with: gh pr create --draft --template release.md
Its branch is called release/<version>, since the tag workflow knows a release by that name. It holds the changes of
the release, one commit each, and later fixes as commits of their own. The maintainer merges it with "Rebase and merge",
and the tag workflow tags the newest commit it brought to main. Tick each line when it is done. -->

Release summary: every change people notice, with a picture where it shows, and `Fixes #n` for each issue.

## Release checklist ([RELEASING.md](https://github.com/eizedev/pagestone/blob/main/RELEASING.md))

Before the merge:

- [ ] Docs walked through with the packed package installed in a clean folder, before the upload
- [ ] `CHANGELOG.md`: `[Unreleased]` moved under `## [<version>] - <date>`; each break links its section on the [upgrading page](https://github.com/eizedev/pagestone/blob/main/docs/upgrading.md)
- [ ] Upgrading page, if the release breaks something: "In the next release" renamed and the links to it in the changelog moved, as [CONTRIBUTING.md](https://github.com/eizedev/pagestone/blob/main/CONTRIBUTING.md#changelog-and-commits) says
- [ ] `version` in `package.json` and `package-lock.json` set by [versioning](https://github.com/eizedev/pagestone/blob/main/docs/versioning.md), and `"private": true` removed from `package.json` if it is there (the release workflow stops on it)
- [ ] Dependencies and pinned tools checked
- [ ] CI green on this pull request's head
- [ ] Reviewed by someone who did not write it

After the merge:

- [ ] Tag `v<version>` set by the tag workflow, or pushed by hand on the newest commit of this pull request; the release workflow ran
- [ ] npm package and container image approved; both checked as the docs say
- [ ] GitHub release published; the docs site shows the release, and the release links its Announcements discussion
