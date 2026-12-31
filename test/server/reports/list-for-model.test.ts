// What a model gets of the reports there are (src/server/mcp/list.ts): what it needs of a usual number,
// and never more than it can read, whatever other people upload.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ListedUpload, ReportList } from "../../../src/engine/index.ts";
import { listForModel, only, trashForModel } from "../../../src/server/mcp/list.ts";

const ROOM = 48 * 1024;

/** A report of the list with `columns` columns; `mine` or another person's. */
const report = (name: string, mine: boolean, columns = 8): ListedUpload => ({
  name,
  description: `What ${name} shows: the sales of a month by region, with a chart and a table.`,
  version: 1,
  updatedAt: "2026-01-01T00:00:00.000Z",
  shared: true,
  mine,
  values: [{ name: "month", type: "text" }],
  data: [
    {
      name: "sales",
      format: "csv",
      columns: Array.from({ length: columns }, (_, index) => ({
        column: `column ${String(index)}`,
        type: "text",
      })),
    },
  ],
});
/** `report` as one of the operator's: nobody's. */
const operators = ({ name, description, values, data }: ListedUpload) =>
  ({ name, description, values, data }) as ReportList["reports"][number];
const many = (count: number, prefix: string, mine: boolean, columns?: number) =>
  Array.from({ length: count }, (_, index) => report(`${prefix}${String(index)}`, mine, columns));

test("a person with 50 usual reports gets each of them whole", () => {
  const list = { reports: many(50, "r", true) };
  assert.deepEqual(listForModel(list), list);
});

test("what others share hides none of the caller's own reports, nor passes the room", () => {
  const own = many(20, "z", true);
  const list = { reports: [...many(500, "a", false, 1500), ...own] };
  const short = listForModel(list);
  assert.ok(JSON.stringify(short.reports).length <= ROOM + 2);
  assert.deepEqual(
    short.reports.filter(({ mine }) => mine).map(({ description }) => description),
    own.map(({ description }) => description),
  );
  assert.equal(short.reports.length, 520, "the names of all are there");
  assert.match(
    short.note ?? "",
    /without values and data.*by name only.*list_reports with the name/,
  );
  assert.doesNotMatch(short.note ?? "", /left out/);
  const [first] = list.reports;
  assert.deepEqual(only("a0", list).reports, [first]);
});

test("others' long descriptions or many names take nothing from the caller's own and the operator's", () => {
  const near = [...many(20, "z", true), ...many(20, "o", false).map(operators)];
  const long = many(60, "a", false).map((each) => ({ ...each, description: "d".repeat(900) }));
  const names = many(3000, "a-rather-long-name-of-a-shared-report-", false);
  for (const others of [long, names]) {
    const short = listForModel({ reports: [...others, ...near] });
    assert.ok(JSON.stringify(short.reports).length <= ROOM + 2);
    const shown = new Map(short.reports.map((each) => [each.name, each]));
    for (const each of near) assert.deepEqual(shown.get(each.name), each);
  }
  const short = listForModel({ reports: [...names, ...near] });
  assert.match(
    short.note ?? "",
    /left out.*To find those left out, call list_reports with an area, or with a name the user gives/,
  );
});

test("the caller's own reports stay whole as long as all of them fit, whatever others share", () => {
  const own = many(20, "z", true, 47);
  const size = JSON.stringify(own).length;
  assert.ok(size > 38 * 1024 && size < 43 * 1024, String(size));
  const { reports, note } = listForModel({ reports: [...many(500, "a", false), ...own] });
  assert.deepEqual(
    reports.filter(({ mine }) => mine),
    own,
  );
  assert.ok(reports.length > 100, "others have the rest");
  assert.ok(JSON.stringify(reports).length <= ROOM + 2);
  assert.match(note ?? "", /by name only.*left out/);
});

test("a report shown by its name only still says whose it is and that it is broken", () => {
  const broken = "The stored file of the report is damaged.";
  const all = many(500, "a", false, 1500).map((each) => ({ ...each, broken }));
  const { reports } = listForModel({ reports: all });
  const short = reports.filter((each) => each.description === undefined);
  assert.ok(short.length > 0);
  assert.ok(short.every((each) => each.broken === broken && each.mine === false));
});

test("a manager's list says how many names it leaves out", () => {
  const hidden = Array.from({ length: 5000 }, (_, i) => ({ name: `p${String(i)}`, owner: "anna" }));
  const short = listForModel({ reports: many(3, "r", true), private: hidden });
  const shown = short.private?.length ?? 0;
  assert.ok(shown > 100 && shown < 5000);
  assert.match(short.note ?? "", new RegExp(`${String(5000 - shown)} left out`));
});

test("the trash for a model has its room too, the caller's own first", () => {
  const others = Array.from({ length: 5000 }, (_, i) => ({ name: `a${String(i)}`, mine: false }));
  const short = trashForModel([...others, { name: "z", mine: true }]);
  assert.ok(JSON.stringify(short.reports).length <= ROOM + 2);
  assert.equal(short.reports.at(-1)?.name, "z");
  assert.match(short.note ?? "", /left out/);
  assert.equal(trashForModel([{ name: "z", mine: true }]).note, undefined);
});
