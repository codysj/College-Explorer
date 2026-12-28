import { expect, test } from "@playwright/test";

import {
  addItems, EMPTY_WORKSPACE, MAX_LIST, newItem, parseStudent, parseWorkspace, removeItem, setCompare, setOffer, setTask,
  toggleCompare, updateItem, withoutSync,
} from "@/lib/workspace";

const item = (id: number) => newItem({ school_id: id, name: `School ${id}` }, new Date("2026-09-01T00:00:00Z"));
const three = addItems(EMPTY_WORKSPACE, [item(1), item(2), item(3)]);

test("a saved workspace reads back exactly", () => {
  let ws = setOffer(setTask(three, 2, "essays", true), 2, { cost_of_attendance: 30_000 });
  ws = { ...toggleCompare(ws, 2), student: { income: "0-30k", sat: 1200 }, sync: { code: "abc", version: 3 } };
  expect(parseWorkspace(JSON.parse(JSON.stringify(ws)))).toEqual(ws);
  expect(withoutSync(ws)).not.toHaveProperty("sync");
});

test("garbage and other formats become an empty workspace", () => {
  for (const value of [null, undefined, 7, "x", [], { v: 1, saved: [1, 2] }, { list: "no", compare: {} }]) {
    expect(parseWorkspace(value)).toEqual(EMPTY_WORKSPACE);
  }
});

test("one bad entry does not cost the student the rest", () => {
  const ws = parseWorkspace({
    list: [
      { school_id: 1, name: "Old build", status: "retired-status", deadline: "2026-13-40", tasks: { essays: true, extra: true } },
      { name: "no id" }, null, { school_id: "2" },
      { school_id: 3, offer: { grants: 500, cost_of_attendance: "40000", private_loans: -1 } },
      { school_id: 3, name: "duplicate" },
    ],
    compare: [1, "x", 1, 3, 4, 5, 6],
    student: { sat: 9999, income: "0-30k", gpa: 4, weights: { cost: 4, vibes: 2 } },
  });
  expect(ws.list.map((entry) => entry.school_id)).toEqual([1, 3]);
  expect(ws.list[0]).toMatchObject({ status: "considering", deadline: null, tasks: { essays: true, fee: false } });
  expect(ws.compare).toEqual([1, 3, 4, 5]);
  // The API refuses a profile with any invalid field, so only valid ones may survive.
  expect(ws.student).toEqual({ income: "0-30k" });
  expect(parseStudent({ gpa: 4 })).toBeNull();
});

test("removing and undoing puts a school back where it was", () => {
  const removed = removeItem(three, 2);
  expect(removed.list.map((entry) => entry.school_id)).toEqual([1, 3]);
  expect(addItems(removed, [three.list[1]], 1)).toEqual(three);
  expect(addItems(three, [item(2)])).toBe(three);
});

test("limits hold", () => {
  const many = Array.from({ length: MAX_LIST + 5 }, (_, i) => item(i + 1));
  expect(addItems(EMPTY_WORKSPACE, many).list).toHaveLength(MAX_LIST);
  const full = setCompare(EMPTY_WORKSPACE, [1, 2, 3, 4, 5]);
  expect(full.compare).toEqual([1, 2, 3, 4]);
  expect(toggleCompare(full, 9)).toBe(full);
  expect(toggleCompare(full, 2).compare).toEqual([1, 3, 4]);
});

test("changes do not touch the original", () => {
  const before = JSON.stringify(three);
  updateItem(three, 1, { notes: "hi", status: "accepted" });
  setOffer(three, 1, { grants: 5 });
  expect(JSON.stringify(three)).toBe(before);
  expect(setOffer(setOffer(three, 1, { grants: 5 }), 1, null).list[0].offer).toBeNull();
});
