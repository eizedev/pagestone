// The slots and their wait list: callers take turns, a waiting render can leave, and a render with
// a connection is refused past the list's bounds while a job is not.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Slots, WaitListFull } from "../../src/server/slots.ts";

const never = new AbortController().signal;
const job = (caller: string) => ({ caller, bounded: false });
const request = (caller: string) => ({ caller, bounded: true });

/** Lets the renders a released slot started note their turn. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** Takes a slot for `caller` and notes in `order` when it got it. */
function takeSlot(slots: Slots, caller: string, order: string[], name = caller) {
  return slots.take(never, job(caller)).then((release) => {
    order.push(name);
    return release;
  });
}

test("the slots give a slot in the order one caller asked, once the one before gives it back", async () => {
  const slots = new Slots({ count: 1, waitList: 4, waitPerCaller: 4 });
  const order: string[] = [];
  const first = await slots.take(never, job("a"));
  const second = takeSlot(slots, "a", order, "second");
  const third = takeSlot(slots, "a", order, "third");
  first();
  first(); // giving it back twice frees no second slot
  await settle();
  assert.deepEqual(order, ["second"]);
  (await second)();
  (await third)();
  assert.deepEqual(order, ["second", "third"]);
});

test("the slots let callers take turns, so one caller's many renders hold up no one else", async () => {
  const slots = new Slots({ count: 1, waitList: 10, waitPerCaller: 10 });
  const order: string[] = [];
  let release = await slots.take(never, job("a"));
  // a asks three times, then b, c and b again
  const asked = ["a1", "a2", "a3", "b1", "c1", "b2"];
  const waits = new Map(asked.map((name) => [name, takeSlot(slots, name[0] ?? "", order, name)]));
  for (let turn = 0; turn < asked.length; turn += 1) {
    release();
    await settle();
    // the render that just got the slot gives it back next
    release = await (waits.get(order.at(-1) ?? "") ?? Promise.reject(new Error("none")));
  }
  release();
  assert.deepEqual(order, ["a1", "b1", "c1", "a2", "b2", "a3"]);
});

test("the slots run as many renders at once as there are slots", async () => {
  const slots = new Slots({ count: 2, waitList: 4, waitPerCaller: 4 });
  const first = await slots.take(never, request("a"));
  const second = await slots.take(never, request("a"));
  assert.equal(slots.full, true);
  const order: string[] = [];
  const third = takeSlot(slots, "a", order);
  assert.equal(slots.waiting, 1);
  second();
  (await third)();
  first();
  assert.deepEqual([slots.full, slots.waiting], [false, 0]);
});

test("the slots let a render that gives up leave the list", async () => {
  const slots = new Slots({ count: 1, waitList: 4, waitPerCaller: 4 });
  const held = await slots.take(never, job("a"));
  const controller = new AbortController();
  const waiting = slots.take(controller.signal, job("a"));
  controller.abort(new Error("gone"));
  await assert.rejects(waiting, /gone/);
  assert.equal(slots.waiting, 0);
  held();
  // the slot is free: the next render takes it at once
  (await slots.take(never, job("b")))();
});

test("the slots refuse a request past the wait list or its caller's share, but not a job", async () => {
  const slots = new Slots({ count: 1, waitList: 3, waitPerCaller: 2 });
  const controller = new AbortController();
  const held = await slots.take(never, request("a"));
  const waits = [
    slots.take(controller.signal, request("a")),
    slots.take(controller.signal, request("a")),
  ];
  assert.throws(
    () => slots.take(controller.signal, request("a")),
    (error: unknown) => error instanceof WaitListFull && error.bound === "waitPerCaller",
  );
  waits.push(slots.take(controller.signal, request("b")));
  assert.throws(
    () => slots.take(controller.signal, request("c")),
    (error: unknown) => error instanceof WaitListFull && error.bound === "waitList",
  );
  // a job counts against the jobs' own limits, not against the wait list's
  waits.push(slots.take(controller.signal, job("a")));
  assert.equal(slots.waiting, 4);
  controller.abort(new Error("gone"));
  await Promise.allSettled(waits);
  held();
});

test("the slots count the renders that start before a new one by the callers' turns", async () => {
  const slots = new Slots({ count: 1, waitList: 4, waitPerCaller: 4 });
  const controller = new AbortController();
  const held = await slots.take(never, job("a"));
  // a has five jobs waiting, b one
  const waits = [1, 2, 3, 4, 5].map(() => slots.take(controller.signal, job("a")));
  waits.push(slots.take(controller.signal, job("b")));
  // a new caller goes after one of a's and b's; a after all of its own and b's one
  assert.equal(slots.ahead("c"), 2);
  assert.equal(slots.ahead("b"), 3);
  assert.equal(slots.ahead("a"), 6);
  controller.abort(new Error("gone"));
  await Promise.allSettled(waits);
  held();
});
