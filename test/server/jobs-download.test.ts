// A PDF whose job is gone while a download still reads it: the download gets all of it, and its
// bytes count against jobs.maxStoredBytes until it ends, as the disk holds them.
import assert from "node:assert/strict";
import { request, type IncomingMessage } from "node:http";
import { test } from "node:test";
import { waitFor } from "../wait.ts";
import { create, status, until, type Status } from "./jobs-helpers.ts";
import { problemOf, started, type Started } from "./helpers.ts";

/** Far more than the system keeps for a connection whose caller reads nothing. */
const LARGE = new Uint8Array(24 * 1024 * 1024).fill(0x20);

/** A download that has begun and is read no further. */
const begun = (running: Started, path: string): Promise<IncomingMessage> =>
  new Promise((resolve, reject) => {
    request(new URL(path, running.server.url), resolve).on("error", reject).end();
  });

/** The number of bytes left in a download, read to its end. */
async function restOf(download: IncomingMessage): Promise<number> {
  let bytes = 0;
  for await (const chunk of download) bytes += (chunk as Buffer).byteLength;
  return bytes;
}

/** How a job goes while a download reads its PDF, and the path of the download. */
const ENDS: Readonly<
  Record<
    string,
    {
      env?: NodeJS.ProcessEnv;
      path: (running: Started, id: string) => string;
      end: (running: Started, id: string) => Promise<unknown>;
    }
  >
> = {
  "removed with DELETE": {
    path: (_running, id) => `/v1/jobs/${id}/result`,
    end: (running, id) =>
      fetch(new URL(`/v1/jobs/${id}`, running.server.url), { method: "DELETE" }),
  },
  "removed while its link is read": {
    path: ({ routes }, id) => `/v1/downloads/${routes.jobs.downloads.issue(id).key}`,
    end: (running, id) =>
      fetch(new URL(`/v1/jobs/${id}`, running.server.url), { method: "DELETE" }),
  },
  "expired after jobs.ttlMs": {
    env: { PAGESTONE_JOBS_TTL_MS: "2000" },
    path: (_running, id) => `/v1/jobs/${id}/result`,
    end: ({ routes }, id) =>
      waitFor("the job expired", async () => {
        await routes.jobs.sweep();
        return routes.jobs.get("anyone", id).then(
          () => false,
          () => true,
        );
      }),
  },
};

for (const [how, { env = {}, path, end }] of Object.entries(ENDS)) {
  test(`a job ${how}: its PDF counts until the download ends, which gets all of it`, async () => {
    // room for one PDF and most of a second
    const limit = String(1.5 * LARGE.byteLength);
    const running = await started({
      PAGESTONE_JOBS_MAX_STORED_BYTES: limit,
      PAGESTONE_JOBS_MAX_PER_OWNER: "100",
      ...env,
    });
    running.engine.print = () => Promise.resolve(LARGE);
    const make = async () => ((await (await create(running)).json()) as Status).id;
    let download: IncomingMessage | undefined;
    try {
      const first = await make();
      await until(running, first, "succeeded");
      download = await begun(running, path(running, first));
      await end(running, first);
      const second = await until(running, await make(), "failed");
      assert.equal(second.problem?.code, "jobs-store-full");
      assert.equal(await restOf(download), LARGE.byteLength);
      await waitFor("a job finds room again", async () => {
        const id = await make();
        return await waitFor("it finished", async () => {
          const job = (await (await status(running, id)).json()) as Status;
          return job.finishedAt !== undefined && job;
        }).then((job) => job.state === "succeeded");
      });
    } finally {
      download?.destroy();
      await running.server.close();
    }
  });
}

test("a new job is refused while downloads of removed PDFs hold all of jobs.maxStoredBytes", async () => {
  const running = await started({ PAGESTONE_JOBS_MAX_STORED_BYTES: String(LARGE.byteLength) });
  running.engine.print = () => Promise.resolve(LARGE);
  let download: IncomingMessage | undefined;
  try {
    const { id } = (await (await create(running)).json()) as Status;
    await until(running, id, "succeeded");
    download = await begun(running, `/v1/jobs/${id}/result`);
    await fetch(new URL(`/v1/jobs/${id}`, running.server.url), { method: "DELETE" });
    const refused = await create(running);
    assert.ok(Number(refused.headers.get("retry-after")) >= 1);
    assert.deepEqual(await problemOf(refused), [429, "server-busy"]);
    // a caller that leaves frees the room too
    download.destroy();
    await waitFor("a new job is taken", async () => (await create(running)).status === 202);
  } finally {
    download?.destroy();
    await running.server.close();
  }
});
