// The steps that run when a response closes (src/server/closed.ts): a step added after its caller
// left runs at once, since the response's close event has passed and never comes again. A step for the
// end of the request waits for the work too.
import assert from "node:assert/strict";
import { createServer, request, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { onClose, onOver, working } from "../../src/server/closed.ts";
import { waitFor } from "../wait.ts";

test("a step added once the caller has left runs at once", async () => {
  let held: ServerResponse | undefined;
  const server = createServer((_message, response) => {
    held = response;
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const sending = request({ host: "127.0.0.1", port, method: "POST" });
    sending.on("error", () => undefined);
    sending.flushHeaders();
    const response = await waitFor("the request reached the server", () => held);
    // a step added while the caller is there waits for the close
    const steps: string[] = [];
    onClose(response, () => steps.push("before"));
    sending.destroy();
    await waitFor("the response closed", () => response.closed);
    onClose(response, () => steps.push("after"));
    assert.deepEqual(steps, ["before", "after"]);
    // what bounds the work waits for all of it, also when the caller has left
    let end: () => void = () => undefined;
    const work = working(response, () => new Promise<void>((resolve) => (end = resolve)));
    onOver(response, () => steps.push("over"));
    await assert.rejects(
      working(response, () => Promise.reject(new Error("failed"))),
      /failed/,
    );
    assert.equal(steps.length, 2);
    end();
    await work;
    onOver(response, () => steps.push("over already"));
    assert.deepEqual(steps.slice(2), ["over", "over already"]);
  } finally {
    server.close();
  }
});
