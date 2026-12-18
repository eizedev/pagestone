// Loaded into every test process by npm test and npm run golden (--import). --test-force-exit ends
// a test file's process with process.exit() once its tests are done, and a write to a pipe is
// asynchronous on POSIX: a test file's last results, still queued for the runner, were lost, and
// the run reported fewer tests than ran, without an error (#351). Writes to standard output that
// block until the pipe took them reach the runner before the exit. Node.js offers this only on the
// stream's handle; where a later release drops the method, the call does nothing.
(
  process.stdout as { _handle?: { setBlocking?: (blocking: boolean) => number } }
)._handle?.setBlocking?.(true);
