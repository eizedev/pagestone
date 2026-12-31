// Work on many files, a few at a time: Node.js has few threads for the file system, and thousands of
// reads in their queue would hold up those of every other request.
const AT_ONCE = 8;

/** The results of `work` on each of `items`, in their order. */
export async function inTurns<T, R>(
  items: readonly T[],
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  const rest = items.entries();
  const worker = async () => {
    for (const [index, item] of rest) results[index] = await work(item);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return results;
}
