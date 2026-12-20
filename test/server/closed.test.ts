// The steps that run when a response closes (src/server/closed.ts): a step added after its caller
// left runs at once, since the response's close event has passed and never comes again.
import assert from "node:assert/strict";
import { createServer, request, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { onClose } from "../../src/server/closed.ts";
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
  } finally {
    server.close();
  }
});
