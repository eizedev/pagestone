// The container image's hardening as files hold it (docker/, docs/getting-started/container.md).
// CI's job "image" runs the image under it; these tests keep a change from loosening it unseen.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

interface Rule {
  names: string[];
  action: string;
  args?: unknown[];
  includes?: unknown;
  excludes?: unknown;
}
const profile = JSON.parse(read("docker/seccomp.json")) as {
  defaultAction: string;
  syscalls: Rule[];
};

/** The system calls a rule allows without a condition on arguments, capabilities or architecture. */
const unconditional = profile.syscalls
  .filter((rule) => rule.action === "SCMP_ACT_ALLOW")
  .filter((rule) => !rule.args && !rule.includes && !rule.excludes)
  .flatMap((rule) => rule.names);

/**
 * Docker's default profile as moby/profiles publishes it in seccomp/v0.3.0, read as JSON: the
 * SHA-256 of its JSON.stringify. A new release of it replaces the whole profile and this value.
 */
const DOCKER_DEFAULT_SHA256 = "3e30a4b18c1cab37399d130ba2abfbaa15827f1db45c451253314c635f57907d";

test("the seccomp profile is Docker's default with one entry added at its end", () => {
  const docker = { ...profile, syscalls: profile.syscalls.slice(0, -1) };
  const hash = createHash("sha256").update(JSON.stringify(docker)).digest("hex");
  assert.equal(hash, DOCKER_DEFAULT_SHA256);
  assert.deepEqual(profile.syscalls.at(-1)?.names, ["chroot", "clone", "unshare"]);
});

test("the seccomp profile refuses every system call it does not name", () => {
  assert.equal(profile.defaultAction, "SCMP_ACT_ERRNO");
});

test("the seccomp profile lets Chromium's sandbox create namespaces and change its root", () => {
  for (const name of ["clone", "unshare", "chroot"]) assert.ok(unconditional.includes(name), name);
});

test("the seccomp profile keeps the other calls of CAP_SYS_ADMIN behind the capability", () => {
  for (const name of ["mount", "setns", "bpf", "clone3", "perf_event_open", "umount2"]) {
    assert.ok(!unconditional.includes(name), name);
  }
});

test("the Compose file runs the image hardened, with the seccomp profile", () => {
  const compose = read("docker/compose.yaml");
  for (const setting of [
    'user: "10001:10001"',
    "read_only: true",
    "cap_drop: [ALL]",
    "- no-new-privileges:true",
    "- seccomp=./seccomp.json",
  ]) {
    assert.ok(compose.includes(setting), setting);
  }
  assert.match(compose, /^\s+pids_limit: \d+$/m, "pids_limit");
  const memory = /^\s+mem_limit: (\S+)$/m.exec(compose)?.[1];
  assert.ok(memory, "mem_limit");
  assert.match(compose, new RegExp(`^\\s+memswap_limit: ${memory}$`, "m"), "no swap");
});

test("the image runs as its own user, not as root", () => {
  const users = [...read("docker/Dockerfile").matchAll(/^USER (\S+)$/gm)].map(([, user]) => user);
  assert.deepEqual(users, ["pagestone:pagestone"]);
});

test("the image runs the server under tini, healthy by /readyz, and allows no unauthenticated start itself", () => {
  const dockerfile = read("docker/Dockerfile");
  // tini first: it passes signals on to the server and reaps the processes a crashed Chromium leaves
  assert.match(dockerfile, /^ENTRYPOINT \["tini", "--", "pagestone-server"\]$/m);
  assert.match(dockerfile, /^\s+lib\S.* tini \\$/m, "tini is installed from Debian");
  assert.match(
    dockerfile,
    /^HEALTHCHECK .*\\\n\s+CMD \["node", "\/opt\/pagestone-healthcheck\.mjs"\]$/m,
  );
  assert.ok(
    !dockerfile.includes("ALLOW_UNAUTHENTICATED"),
    "the image leaves the choice to the operator",
  );
});

test("the Compose file publishes the server without sign-in on the host's loopback only", () => {
  const compose = read("docker/compose.yaml");
  assert.match(compose, /^\s+PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED: "true"$/m);
  const published = [...compose.matchAll(/^\s+- "([^"]+:\d+:\d+)"$/gm)].map(([, port]) => port);
  assert.deepEqual(published, ["127.0.0.1:8080:8080"]);
});

test("the Compose file starts the server again after it exits, unless it was stopped", () => {
  // Docker does not act on the health check's "unhealthy": only a restart policy brings back a
  // server whose browser did not start or that ran out of memory
  assert.match(read("docker/compose.yaml"), /^\s+restart: unless-stopped$/m);
});

test("the Compose file keeps the jobs in a volume, in the folder the image makes for its user", () => {
  const dockerfile = read("docker/Dockerfile");
  const compose = read("docker/compose.yaml");
  // the server refuses jobs.dir with access for others and writes there only as its owner; an
  // empty volume takes the mode and the owner
  const made = /--owner 10001 --group 10001 --mode 0700 (\S+)(?: \\)?$/gm;
  const folders = [...dockerfile.matchAll(made)].map(([, path]) => path);
  const folder = "/var/lib/pagestone/jobs";
  // the one for storage.dir waits for an operator who mounts a volume there
  assert.deepEqual(folders, [folder, "/var/lib/pagestone/storage"]);
  // owned by the user the image and the Compose file run as
  assert.match(dockerfile, /useradd --uid 10001 /);
  assert.match(compose, /^\s+user: "10001:10001"$/m);
  assert.match(compose, new RegExp(`^\\s+- jobs:${folder}$`, "m"));
  assert.match(compose, new RegExp(`^\\s+PAGESTONE_JOBS_DIR: ${folder}$`, "m"));
  assert.match(compose, /^volumes:\n {2}jobs:$/m);
  // without the volume, the image's root is read-only: the operator sets jobs.dir with one
  assert.ok(!dockerfile.includes("PAGESTONE_JOBS_DIR"), "the image does not set jobs.dir itself");
});

test("the image builds its docs with the commit of the shared design the docs site uses", () => {
  const dockerfile = read("docker/Dockerfile");
  const image = /^ARG BRAND_COMMIT=([0-9a-f]{40})$/m.exec(dockerfile)?.[1];
  const site = /eizedev\/brand\/docs-site@([0-9a-f]{40})/.exec(
    read(".github/workflows/docs-build.yml"),
  )?.[1];
  assert.ok(image !== undefined && site !== undefined);
  // the one RUN step that downloads them, with the pinned SHA-256 before each file
  const step =
    /^RUN NODE_USE_ENV_PROXY=1 node \/tmp\/download\.mjs "https:\/\/raw\.githubusercontent\.com\/eizedev\/brand\/\$BRAND_COMMIT\/docs-site" \/tmp\/brand((?: \\\n {2}[0-9a-f]{64} \S+)+)$/m.exec(
      dockerfile,
    )?.[1] ?? "";
  const files = [...step.matchAll(/[0-9a-f]{64} (\S+)/g)].map(([, file]) => String(file));
  assert.deepEqual(files, [
    "requirements.txt",
    "site.css",
    "image-zoom.js",
    "partials/copyright.html",
  ]);
  const fetched = (file: string) =>
    `https://raw.githubusercontent.com/eizedev/brand/${site}/docs-site/${file}`;
  assert.equal(
    image,
    site,
    `In docker/Dockerfile, set ARG BRAND_COMMIT=${site} and the SHA-256 before each file of the ` +
      `download step to the output of ${files.map((file) => `curl -fsSL ${fetched(file)} | sha256sum`).join(" and ")}`,
  );
  assert.doesNotMatch(
    dockerfile,
    /^ADD [^\n]*https?:\/\//m,
    "every download of a file goes through download.mjs, which checks its SHA-256",
  );
  assert.ok(!dockerfile.split(/^FROM base$/m)[1]?.includes("download.mjs"), "not in the image");
});

test("Playwright's full Chromium, the helper's source, is the headless shell's build", () => {
  // the image takes the setuid helper from it; helper and browser speak the protocol of one build
  const { browsers } = JSON.parse(read("node_modules/playwright-core/browsers.json")) as {
    browsers: { name: string; revision: string }[];
  };
  const revision = (name: string) => browsers.find((browser) => browser.name === name)?.revision;
  assert.ok(revision("chromium-headless-shell"));
  assert.equal(revision("chromium"), revision("chromium-headless-shell"));
  // the helper's SHA-256 in docker/Dockerfile holds for one build: a new one needs new values,
  // which the image check prints ("Helper on ...")
  const pinned = /pinned here for build (\d+) on each/.exec(read("docker/Dockerfile"))?.[1];
  assert.equal(
    pinned,
    revision("chromium"),
    "Playwright's Chromium is another build: pin its helper's SHA-256 in docker/Dockerfile",
  );
});

test("the image brings the setuid helper of the same build, root's with 4755, and no other setuid file", () => {
  const dockerfile = read("docker/Dockerfile");
  assert.match(dockerfile, /cli\.js install chromium-headless-shell chromium \\$/m);
  // the build step stops when the two builds differ
  assert.match(dockerfile, /test "\$\{shell#chromium_headless_shell-\}" = "\$\{full#chromium-\}"/);
  assert.match(dockerfile, /cp "\$helper" "\$program"\/chrome-sandbox/);
  // root's helper is checked against a SHA-256 pinned for each architecture, and nothing else passes
  assert.match(dockerfile, /^ARG HELPER_SHA256_X86_64=[0-9a-f]{64}$/m);
  assert.match(dockerfile, /^ARG HELPER_SHA256_AARCH64=[0-9a-f]{64}$/m);
  assert.match(dockerfile, /\*\) want=none ;;/);
  assert.match(dockerfile, /echo "\$want {2}\$helper" \| sha256sum -c -/);
  // the full Chromium does not stay in the image
  assert.match(dockerfile, /rm -rf "\$full"/);
  assert.match(dockerfile, /chown root:root "\$helper" && chmod 4755 "\$helper"/);
  assert.match(
    dockerfile,
    /find \/ -xdev -type f -perm \/6000 ! -path "\$helper" -exec chmod ug-s \{\} \+/,
  );
  assert.match(dockerfile, /test "\$\(find \/ -xdev -type f -perm \/6000\)" = "\$helper"/);
});

test("the Compose file for a host without user namespaces lowers only what the helper needs", () => {
  const setuid = read("docker/compose.setuid.yaml");
  assert.match(setuid, /^\s+cap_add: \[SYS_ADMIN, SYS_CHROOT\]$/m);
  assert.match(setuid, /^\s+security_opt: !reset \[\]$/m);
  assert.match(setuid, /^\s+PAGESTONE_BROWSER_SANDBOX: setuid$/m);
  // the server signs callers in: compose.yaml's open start is switched off
  assert.match(setuid, /^\s+PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED: "false"$/m);
  assert.match(setuid, /^\s+PAGESTONE_CONFIG: \/etc\/pagestone\/config\.json$/m);
  // everything else stays as compose.yaml sets it, the dropped capabilities and the user too
  for (const key of ["cap_drop", "user", "read_only", "privileged", "seccomp"]) {
    assert.doesNotMatch(setuid, new RegExp(`^\\s+${key}:`, "m"), key);
  }
});

/** The commands of one tab of "Try it" on docs/getting-started/index.md, a string per block. */
function tryIt(tab: string): string[] {
  const page = read("docs/getting-started/index.md");
  const text = page.split(`=== "${tab}"\n`)[1]?.split(/^\S/m)[0] ?? "";
  return [...text.matchAll(/^ {4}```bash\n([\s\S]*?)^ {4}```$/gm)].map(([, block]) =>
    (block ?? "").replace(/^ {4}/gm, ""),
  );
}

/** The `docker run` command of a tab, without the commands before it. */
const dockerRun = (tab: string) => /^docker run [\s\S]*/m.exec(tryIt(tab)[0] ?? "")?.[0] ?? "";

/** The values a command gives an option, in their order. */
const given = (command: string, option: string) =>
  [...command.matchAll(new RegExp(`(?<=\\s)${option}[ =](\\S+)`, "g"))].map(([, value]) => value);

test("the first try with Docker keeps the whole sandbox and publishes on loopback only", () => {
  const start = dockerRun("Docker");
  assert.deepEqual(given(start, "-p"), ["127.0.0.1:8080:8080"]);
  assert.deepEqual(given(start, "--cap-drop"), ["ALL"]);
  assert.deepEqual(given(start, "--security-opt"), ["no-new-privileges", "seccomp=seccomp.json"]);
  assert.deepEqual(given(start, "-e"), ["PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED=true"]);
  assert.doesNotMatch(start, /--cap-add|--privileged|--network/);
});

test("the first try on an older host has no server, no network and only the helper's capabilities", () => {
  // at the level setuid a layer of the sandbox is missing, so nobody else may reach the browser
  const command = dockerRun("Older host or NAS");
  assert.deepEqual(given(command, "--cap-drop"), ["ALL"]);
  assert.deepEqual(given(command, "--cap-add"), ["SYS_ADMIN", "SYS_CHROOT"]);
  assert.deepEqual(given(command, "-e"), ["PAGESTONE_BROWSER_SANDBOX=setuid"]);
  assert.doesNotMatch(command, /\s--env/, "another variable, or a file of them");
  assert.deepEqual(given(command, "--network"), ["none"]);
  assert.deepEqual(given(command, "--entrypoint"), ["pagestone"]);
  assert.doesNotMatch(
    command,
    /\s(-[pPv]|--(security-opt|privileged|publish|volume|mount|device|pid|ipc|userns))\b/,
  );
});

test("each first try writes its files into a folder of its own", () => {
  // curl -O writes over a file of the same name, and compose.yaml is a usual one; pagestone example
  // refuses to
  for (const tab of ["Docker", "Older host or NAS", "Docker Compose", "npm"]) {
    const writes = /^(curl -fsSLO|pagestone example)/m;
    const blocks = tryIt(tab).filter((block) => writes.test(block));
    assert.ok(blocks.length > 0, tab);
    for (const block of blocks) {
      const folder = block.indexOf("mkdir -p pagestone-try && cd pagestone-try\n");
      assert.ok(folder >= 0 && folder < block.search(writes), tab);
    }
  }
});

test("the README tries it with the same commands as the docs", () => {
  const blocks = [...read("README.md").matchAll(/^```bash\n([\s\S]*?)^```$/gm)];
  assert.deepEqual(
    blocks.map(([, block]) => block),
    tryIt("Docker"),
  );
});

/** The library packages of a shell command: the words that start with `lib`, sorted. */
const libraries = (command: string) =>
  command
    .split(/\s+/)
    .filter((word) => /^lib[\w.+-]+$/.test(word) && !word.endsWith(".deb"))
    .sort();

test("the command line page lists the system libraries the image installs for the browser", () => {
  const dockerfile = read("docker/Dockerfile");
  // the final stage's packages, and libgbm1, which it installs without Mesa
  const image =
    /apt-get install --yes --no-install-recommends \\\n([^&]*libnspr4[^&]*)&& cd \/tmp && apt-get download (\S+)/.exec(
      dockerfile,
    );
  assert.ok(image, "the Dockerfile's list of the browser's libraries");
  const page = read("docs/reference/cli.md");
  const section = /\{ #libraries-on-linux \}([\s\S]*?)\n## /.exec(page)?.[1] ?? "";
  // Debian 13 and Ubuntu 24.04 first, then Debian 12 and Ubuntu 22.04
  const [current, older] = [...section.matchAll(/```bash\n([\s\S]*?)```/g)].map((block) =>
    libraries(block[1] ?? ""),
  );
  assert.ok(current && older, "the two lists on docs/reference/cli.md#libraries-on-linux");
  assert.deepEqual(current, libraries(`${image[1] ?? ""} ${image[2] ?? ""}`));
  // the older releases name the same packages without the suffix of the 64-bit time_t transition
  assert.ok(current.some((name) => name.endsWith("t64")));
  assert.deepEqual(older, current.map((name) => name.replace(/t64$/, "")).sort());
});
