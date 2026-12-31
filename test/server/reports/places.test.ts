// The places for the lists and files the server sends (src/server/reports/places.ts).
import assert from "node:assert/strict";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { mock, test } from "node:test";
import { setImmediate as turn } from "node:timers/promises";
import { ReadingPlaces, UploadPlaces } from "../../../src/server/reports/places.ts";
import { onClose, onOver, working } from "../../../src/server/closed.ts";
import { HttpProblem } from "../../../src/server/problem.ts";
import type { Renderer } from "../../../src/server/render.ts";

const responses = (count: number) =>
  Array.from({ length: count }, () => new ServerResponse(new IncomingMessage(new Socket())));
/** The request `response` answers, as the places know it. */
const holder = (response: ServerResponse, owner: string) => ({
  owner,
  onLeft: (step: () => void) => {
    onClose(response, step);
  },
  onOver: (step: () => void) => {
    onOver(response, step);
  },
});
const close = (response: ServerResponse) => response.emit("close");

/** Lets each of `all` ask for a place as a caller of its own, and tells how many have one. */
function people(places: ReadingPlaces, all: readonly ServerResponse[]) {
  const state = { served: 0 };
  const asked = all.map(async (response, index) => {
    await places.take(holder(response, `person ${String(index)}`));
    state.served += 1;
  });
  return { state, asked };
}

test("many people who ask at the same time all get their turn", async () => {
  const all = responses(50);
  const { state, asked } = people(new ReadingPlaces(), all);
  await turn();
  assert.equal(state.served, 16, "the others wait");
  for (const response of all) {
    close(response);
    await turn();
  }
  await Promise.all(asked);
  assert.equal(state.served, 50);
});

test("one caller has at most four places, and a place is free again once the answer is sent", async () => {
  const places = new ReadingPlaces();
  const mine = responses(5);
  for (const response of mine.slice(0, 4)) await places.take(holder(response, "me"));
  const [first, , , , fifth] = mine as [ServerResponse, ...ServerResponse[]];
  assert.ok(fifth);
  await assert.rejects(places.take(holder(fifth, "me")), HttpProblem);
  close(first);
  await places.take(holder(fifth, "me"));
});

/** Lets the caller of `response` leave, as Node says once they are gone. */
function leave(response: ServerResponse) {
  Object.defineProperty(response, "closed", { value: true });
  close(response);
}

test("who gets no place in time is refused", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const places = new ReadingPlaces();
    await Promise.all(people(places, responses(16)).asked);
    const [late] = responses(1) as [ServerResponse];
    const refused = assert.rejects(places.take(holder(late, "late")), HttpProblem);
    mock.timers.tick(10_000);
    await refused;
  } finally {
    mock.timers.reset();
  }
});

test("who leaves while waiting is out at once: no work runs for them, and the next gets the place", async () => {
  const places = new ReadingPlaces();
  const all = responses(16);
  await Promise.all(people(places, all).asked);
  const gone = responses(300);
  const { state, asked } = people(places, gone);
  let ended = 0;
  for (const each of asked) each.catch(() => (ended += 1));
  const [next] = responses(1) as [ServerResponse];
  const waiting = places.take(holder(next, "person 0"));
  for (const response of gone) leave(response);
  await turn();
  assert.equal(ended, 300, "before any place is free");
  leave(all[0] as ServerResponse);
  await waiting;
  assert.equal(state.served, 0);
});

test("who left counts no longer, and one who left before asking or just as a place came gets none", async () => {
  const places = new ReadingPlaces();
  const all = responses(16);
  await Promise.all(people(places, all).asked);
  const four = responses(4);
  for (const response of four) places.take(holder(response, "me")).catch(() => undefined);
  for (const response of four) leave(response);
  await turn();
  const [mine, early] = responses(2) as [ServerResponse, ServerResponse];
  const taken = assert.rejects(places.take(holder(mine, "me")), /went away/);
  leave(early);
  await assert.rejects(places.take(holder(early, "early")), /went away/);
  // both in one turn: the place is handed on to one who leaves before they can use it
  leave(all[0] as ServerResponse);
  leave(mine);
  await taken;
  const [last] = responses(1) as [ServerResponse];
  await places.take(holder(last, "last"));
});

test("who leaves during the work keeps the place until it ends, well or not", async () => {
  const places = new ReadingPlaces();
  const all = responses(4);
  const ends: { resolve: () => void; reject: (error: Error) => void }[] = [];
  const works = all.map((response) =>
    working(response, async () => {
      await places.take(holder(response, "me"));
      await new Promise<void>((resolve, reject) => ends.push({ resolve, reject }));
    }),
  );
  await turn();
  for (const response of all) leave(response);
  const [next, last] = responses(2) as [ServerResponse, ServerResponse];
  await assert.rejects(places.take(holder(next, "me")), HttpProblem);
  ends[0]?.reject(new Error("The file cannot be read."));
  await assert.rejects(works[0] as Promise<void>, /cannot be read/);
  await places.take(holder(next, "me"));
  await assert.rejects(places.take(holder(last, "me")), HttpProblem);
  for (const { resolve } of ends) resolve();
  await Promise.all(works.slice(1));
  await places.take(holder(last, "me"));
});

test("sixteen who leave during the work keep all places until it ends", async () => {
  const places = new ReadingPlaces();
  const all = responses(16);
  let end: () => void = () => undefined;
  const ended = new Promise<void>((resolve) => (end = resolve));
  const works = all.map((response, index) =>
    working(response, async () => {
      await places.take(holder(response, `person ${String(index)}`));
      await ended;
    }),
  );
  await turn();
  for (const response of all) leave(response);
  const { state, asked } = people(places, responses(1));
  await turn();
  assert.equal(state.served, 0, "the work of those who left still runs");
  end();
  await Promise.all([...works, ...asked]);
  assert.equal(state.served, 1);
});

test("who leaves during an upload keeps its place until the work ends", async () => {
  // one upload at a time
  const places = new UploadPlaces({
    slots: { count: 1, full: false },
    settings: { concurrency: { waitList: 0 } },
    times: { waitMs: () => 1000 },
  } as unknown as Renderer);
  const [first, next, last] = responses(3) as [ServerResponse, ServerResponse, ServerResponse];
  let end: () => void = () => undefined;
  const work = working(first, async () => {
    places.take(holder(first, "me"));
    await new Promise<void>((resolve) => (end = resolve));
  });
  leave(first);
  assert.throws(() => {
    places.take(holder(next, "another"));
  }, HttpProblem);
  end();
  await work;
  places.take(holder(last, "another"));
});

test("whenever callers leave or work fails, no more than 16 run at once and no place is lost", async () => {
  // the same numbers in every run
  let seed = 7;
  const upTo = (most: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % most;
  };
  const turns = async (count: number) => {
    for (let index = 0; index < count; index += 1) await turn();
  };
  const places = new ReadingPlaces();
  let [running, most] = [0, 0];
  const all = responses(3000).map(async (response, index) => {
    const leaving = turns(upTo(60)).then(() => {
      leave(response);
    });
    await turns(upTo(30));
    await working(response, async () => {
      await places.take(holder(response, `person ${String(index % 40)}`));
      running += 1;
      most = Math.max(most, running);
      try {
        await turns(upTo(8));
        if (upTo(3) === 0) throw new Error("The file cannot be read.");
      } finally {
        running -= 1;
      }
    }).catch(() => undefined);
    await leaving;
  });
  await Promise.all(all);
  assert.equal(most, 16);
  const { state, asked } = people(places, responses(16));
  await Promise.all(asked);
  assert.equal(state.served, 16);
});
