// How many renders fit in the container the server runs in (#33). A slot is one render: its
// template worker and its browser page. The measurement (docs/reference/operations.md#capacity)
// gives the memory the server takes with nothing to do and the memory one render adds: at the print
// budget's defaults, or at the image byte budget, whichever is more (#432). The slots are as many
// as fit in the container's memory limit, and no more than its CPUs. The limits come from the
// container's cgroup (v2, or v1 on older hosts). Without a memory limit the server cannot tell what
// fits, and takes one slot; limits.concurrency.slots sets any number instead.
import { readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import type { Settings } from "../engine/index.ts";
import type { SlotLimits } from "./slots.ts";

const MIB = 1024 * 1024;

/** The memory of the server with its browser started and nothing to render, from the measurement. */
const BASE_MIB = 300;

/** The memory one render at the print budget's defaults adds, from the measurement. */
const SLOT_MIB = 450;

/**
 * The memory a render of pictures at the image byte budget adds: 8 MiB of pictures that do not
 * compress took about 380 MiB, and each MiB past that about 30 MiB, counted as 32 for room
 * (docs/concepts/limits.md#where-the-defaults-come-from).
 */
const IMAGES = Object.freeze({ mib: 8, slotMib: 380, perMib: 32 });

/**
 * The memory one slot is counted with: what a render at the print budget's defaults adds, or what
 * one at the image byte budget `totalImageBytes` adds, whichever is more. The pictures' bytes cost
 * memory that the other limits do not bound, so a raised byte budget takes larger slots.
 */
function slotMib(totalImageBytes: number): number {
  const images = IMAGES.slotMib + (totalImageBytes / MIB - IMAGES.mib) * IMAGES.perMib;
  return Math.ceil(Math.max(SLOT_MIB, images));
}

/** Where the number of slots came from, as the start's log line names it. */
export type SlotsSource = "setting" | "container" | "default";

/** The container's limits, as far as its cgroup states them. */
interface ContainerLimits {
  /** The memory limit in bytes, or undefined for none. */
  readonly memoryBytes: number | undefined;
  /** The CPUs it may use, at least 1. */
  readonly cpus: number;
}

/** Reads a file of the cgroup, or undefined where it does not exist. */
type Read = (path: string) => Promise<string | undefined>;

const readCgroup: Read = async (path) => {
  try {
    return (await readFile(path, "utf8")).trim();
  } catch {
    return undefined;
  }
};

/** A memory limit as a cgroup writes it: v2's `max`, or v1's huge number, mean none. */
function memoryOf(text: string | undefined): number | undefined {
  if (text === undefined || !/^\d+$/.test(text)) return undefined;
  const bytes = Number(text);
  // cgroup v1 writes a number near 2^63 for no limit
  return bytes >= 2 ** 60 ? undefined : bytes;
}

/** The CPUs a cgroup v2 `cpu.max` (`quota period`, or `max period`) allows, or undefined. */
function cpusOf(text: string | undefined): number | undefined {
  const [quota, period] = text?.split(" ") ?? [];
  if (quota === undefined || period === undefined || !/^\d+$/.test(quota)) return undefined;
  return Math.max(1, Math.ceil(Number(quota) / Number(period)));
}

/** The limits of the container the process runs in. `read` is a test's. */
async function containerLimits(read: Read = readCgroup): Promise<ContainerLimits> {
  const memoryBytes =
    memoryOf(await read("/sys/fs/cgroup/memory.max")) ??
    memoryOf(await read("/sys/fs/cgroup/memory/memory.limit_in_bytes"));
  const quota = cpusOf(await read("/sys/fs/cgroup/cpu.max"));
  const cpus = Math.min(availableParallelism(), quota ?? Number.POSITIVE_INFINITY);
  return { memoryBytes, cpus };
}

/** The slots of `slotSize` MiB that fit in `limits`, at least 1, and where the number came from. */
function slotsFor(
  { memoryBytes, cpus }: ContainerLimits,
  slotSize: number,
): {
  slots: number;
  source: SlotsSource;
} {
  if (memoryBytes === undefined) return { slots: 1, source: "default" };
  const fit = Math.floor((memoryBytes / MIB - BASE_MIB) / slotSize);
  return { slots: Math.max(1, Math.min(fit, cpus)), source: "container" };
}

/**
 * The slots and wait list of a server with `settings`, and where the number of slots came from:
 * `limits.concurrency.slots`, or what fits in the container when it is 0, in slots sized for the
 * image byte budget. `read` is a test's.
 */
export async function slotLimitsOf(
  { concurrency, budget }: Pick<Settings, "concurrency" | "budget">,
  read: Read = readCgroup,
): Promise<{ limits: SlotLimits; source: SlotsSource }> {
  const { slots, source } =
    concurrency.slots > 0
      ? { slots: concurrency.slots, source: "setting" as const }
      : slotsFor(await containerLimits(read), slotMib(budget.totalImageBytes));
  const { waitList, waitPerCaller } = concurrency;
  return { limits: { count: slots, waitList, waitPerCaller }, source };
}
