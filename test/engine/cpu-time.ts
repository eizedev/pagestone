// How long synchronous work keeps this thread busy, for the tests that check that a check or a
// reader ends quickly. They measure processor time, not the clock: test files that run beside them
// take turns on the processor, which stretches the clock but not this thread's processor time.

/** What `work` returned, and the milliseconds of processor time it took on this thread. */
export function cpuTime<T>(work: () => T): { result: T; ms: number } {
  const started = process.threadCpuUsage();
  const result = work();
  const { user, system } = process.threadCpuUsage(started);
  return { result, ms: (user + system) / 1000 };
}
