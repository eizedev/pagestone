// Helpers for the block tests: the error a block must fail with.
import assert from "node:assert/strict";
import { BlockError, type BlockErrorCode } from "../../../src/engine/index.ts";

/** Fails unless `run` throws a BlockError with this code at this path in the block. */
export function fails(run: () => unknown, code: BlockErrorCode, path = ""): void {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof BlockError);
    assert.deepEqual([error.code, error.path], [code, path]);
    return true;
  });
}
