import { expect, test } from "@playwright/test";

import { mergeWorkspaces } from "@/lib/sync";
import { addItems, EMPTY_WORKSPACE, newItem, removeItem, setOffer, setStudent, setTask, updateItem, type Workspace } from "@/lib/workspace";

const added = new Date("2026-10-01T00:00:00Z");
const item = (id: number) => newItem({ school_id: id, name: `School ${id}` }, added);
const base: Workspace = addItems(EMPTY_WORKSPACE, [item(1), item(2)]);
const ids = (ws: Workspace) => ws.list.map((entry) => entry.school_id);

test("joining keeps every school and every filled-in detail", () => {
  const phone = setTask(updateItem(addItems(EMPTY_WORKSPACE, [item(1)]), 1, { status: "applying", notes: "visit" }), 1, "essays", true);
  const laptop = setStudent(
    updateItem(addItems(EMPTY_WORKSPACE, [item(1), item(3)]), 1, { deadline: "2027-01-01", notes: "ask about aid" }),
    { home_state: "OH" },
  );
  const merged = mergeWorkspaces(phone, laptop);
  expect(ids(merged)).toEqual([1, 3]);
  expect(merged.list[0]).toMatchObject({ status: "applying", deadline: "2027-01-01", notes: "visit\nask about aid" });
  expect(merged.list[0].tasks.essays).toBe(true);
  expect(merged.student).toEqual({ home_state: "OH" });
});

test("changes on both sides since the last sync are both kept", () => {
  const mine = updateItem(base, 1, { status: "submitted" });
  const theirs = setOffer(addItems(updateItem(base, 1, { plan: "EA" }), [item(3)]), 2, { grants: 5000 });
  const merged = mergeWorkspaces(mine, theirs, base);
  expect(merged.list[0]).toMatchObject({ status: "submitted", plan: "EA" });
  expect(merged.list[1].offer?.grants).toBe(5000);
  expect(ids(merged)).toEqual([1, 2, 3]);
});

test("a removal sticks, unless the other device edited that school", () => {
  expect(ids(mergeWorkspaces(removeItem(base, 2), base, base))).toEqual([1]);
  expect(ids(mergeWorkspaces(base, removeItem(base, 2), base))).toEqual([1]);
  expect(ids(mergeWorkspaces(removeItem(base, 2), updateItem(base, 2, { notes: "keep" }), base))).toEqual([1, 2]);
});

test("clearing or shortening a note or letter sticks against an untouched copy", () => {
  const saved = setOffer(updateItem(base, 1, { notes: "Dad lost his job. Ask about aid." }), 1, { grants: 5000 });
  for (const notes of ["", "Ask about aid."]) {
    const changed = setOffer(updateItem(saved, 1, { notes }), 1, null);
    for (const merged of [mergeWorkspaces(changed, saved, saved), mergeWorkspaces(saved, changed, saved)]) {
      expect(merged.list[0]).toMatchObject({ notes, offer: null });
    }
  }
});

test("clearing on one side does not throw away an edit made on the other", () => {
  const saved = setOffer(updateItem(base, 1, { notes: "old" }), 1, { grants: 5000 });
  const cleared = setOffer(updateItem(saved, 1, { notes: "" }), 1, null);
  const edited = setOffer(updateItem(saved, 1, { notes: "old and new" }), 1, { grants: 6000 });
  for (const merged of [mergeWorkspaces(cleared, edited, saved), mergeWorkspaces(edited, cleared, saved)]) {
    expect(merged.list[0].notes).toBe("old and new");
    expect(merged.list[0].offer?.grants).toBe(6000);
  }
});

test("when both change the same field, this device wins, and unticking survives", () => {
  const ticked = setTask(base, 1, "fee", true);
  const merged = mergeWorkspaces(
    updateItem(setTask(ticked, 1, "fee", false), 1, { status: "denied" }),
    updateItem(ticked, 1, { status: "accepted" }),
    ticked,
  );
  expect(merged.list[0].status).toBe("denied");
  expect(merged.list[0].tasks.fee).toBe(false);
});
