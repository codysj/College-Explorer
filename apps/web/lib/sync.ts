import { useSyncExternalStore } from "react";

import { toast } from "@/components/ui/toast";
import { ApiError, createWorkspace, deleteWorkspace, readWorkspace, saveWorkspace } from "@/lib/api";
import {
  EMPTY_OFFER, EMPTY_WORKSPACE, getWorkspace, MAX_LIST, newItem, OFFER_FIELDS, parseWorkspace, setSync, TASKS,
  updateWorkspace, withoutSync, type ListItem, type Offer, type Workspace,
} from "@/lib/workspace";
import type { WorkspaceRead, WorkspaceWrite } from "@/types/api";

/*
 * Cross-device sync (docs/decisions.md D10).
 *
 * The sync code is kept inside the workspace in localStorage (`sync.code`), next to the data it
 * protects: anyone who can read this browser's storage already has the list. It is sent only as
 * a request header and is never part of the uploaded document.
 *
 * The merge rule. Each device remembers the last copy it exchanged with the server (the "base").
 *   - Whatever only one side changed since the base wins: additions, edits, and removals.
 *   - If both changed the same field, this device wins, except notes, which keep both texts.
 *   - A school removed on one side but edited on the other is kept.
 *   - With no base (joining a second device), that means: union by school, a filled-in field beats
 *     an empty one, a finished task stays finished, and this device wins real disagreements.
 */

const stable = (value: unknown): string =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v,
  );
const same = (a: unknown, b: unknown) => stable(a) === stable(b);
const pick = <T>(local: T, remote: T, base: T): T => (same(local, base) ? remote : local);

function mergeNotes(local: string, remote: string, base: string) {
  // Unchanged sides first: every string includes "", which would bring a cleared note back.
  if (local === base) return remote;
  if (remote === base) return local;
  if (remote.includes(local)) return remote;
  if (local.includes(remote)) return local;
  return `${local}\n${remote}`;
}

function mergeOffer(local: Offer | null, remote: Offer | null, base: Offer | null) {
  if (same(local, base)) return remote;
  // Before the null check, so clearing a letter beats a copy nobody touched.
  if (same(remote, base)) return local;
  if (!local || !remote) return local ?? remote;
  return Object.fromEntries(
    OFFER_FIELDS.map((key) => [key, pick(local[key], remote[key], (base ?? EMPTY_OFFER)[key])]),
  ) as Offer;
}

function mergeItem(local: ListItem, remote: ListItem, base: ListItem = newItem(local)): ListItem {
  return {
    school_id: local.school_id,
    name: local.name || remote.name,
    added_at: local.added_at < remote.added_at ? local.added_at : remote.added_at,
    status: pick(local.status, remote.status, base.status),
    plan: pick(local.plan, remote.plan, base.plan),
    deadline: pick(local.deadline, remote.deadline, base.deadline),
    tasks: Object.fromEntries(
      TASKS.map((key) => [key, pick(local.tasks[key], remote.tasks[key], base.tasks[key])]),
    ) as ListItem["tasks"],
    notes: mergeNotes(local.notes, remote.notes, base.notes),
    offer: mergeOffer(local.offer, remote.offer, base.offer),
  };
}

/** Pure. See the rule at the top of this file. The result carries no `sync` field. */
export function mergeWorkspaces(local: Workspace, remote: Workspace, base: Workspace = EMPTY_WORKSPACE): Workspace {
  const byId = (ws: Workspace) => new Map(ws.list.map((item) => [item.school_id, item]));
  const [mine, theirs, before] = [byId(local), byId(remote), byId(base)];
  const list = [...new Set([...mine.keys(), ...theirs.keys()])].flatMap((id) => {
    const [l, r, b] = [mine.get(id), theirs.get(id), before.get(id)];
    if (l && r) return [mergeItem(l, r, b)];
    const only = (l ?? r)!;
    // In the base and untouched since: the other side removed it.
    return b && same(only, b) ? [] : [only];
  });
  return {
    v: 2,
    student: pick(local.student, remote.student, base.student),
    // ponytail: two full, different lists can exceed the cap and the other device's extras are
    // dropped. Ask which to keep if anyone ever tracks more than MAX_LIST colleges.
    list: list.slice(0, MAX_LIST),
    compare: pick(local.compare, remote.compare, base.compare),
  };
}

/* ---------- Status ---------- */

export type SyncStatus = "saved" | "saving" | "offline" | "error";
let status: SyncStatus = "saved";
const listeners = new Set<() => void>();
function setStatus(next: SyncStatus) {
  if (next === status) return;
  status = next;
  listeners.forEach((notify) => notify());
}
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => listeners.delete(notify);
};
export const useSyncStatus = () => useSyncExternalStore(subscribe, () => status, () => "saved" as const);

/* ---------- Engine ---------- */

const BASE_KEY = "college-explorer-sync-base";

function readBase(): Workspace {
  try {
    return parseWorkspace(JSON.parse(localStorage.getItem(BASE_KEY) ?? "null"));
  } catch {
    return EMPTY_WORKSPACE;
  }
}
function writeBase(data: unknown) {
  try {
    if (data) localStorage.setItem(BASE_KEY, JSON.stringify(data));
    else localStorage.removeItem(BASE_KEY);
  } catch {
    // Storage is blocked: the next merge is a plain union.
  }
}

/** Compared in parsed form, so a value the parser would drop can never cause an endless re-upload. */
export const hasUnsent = () => !same(parseWorkspace(withoutSync(getWorkspace())), readBase());

const document_ = (ws: Workspace) => withoutSync(ws) as unknown as WorkspaceWrite["data"];
const setVersion = (code: string, version: number) =>
  updateWorkspace((ws) => (ws.sync?.code === code ? setSync(ws, { code, version }) : ws));

async function push(code: string, version: number) {
  const data = document_(getWorkspace());
  const saved = await saveWorkspace(code, { data, base_version: version });
  // Sync was turned off or the device erased while this was in flight: leave no copy behind.
  if (getWorkspace().sync?.code !== code) return;
  writeBase(data);
  setVersion(code, saved.version);
}

async function pullMergePush(code: string) {
  for (let attempt = 0; ; attempt++) {
    const remote = await readWorkspace(code);
    if (getWorkspace().sync?.code !== code) return;
    updateWorkspace((ws) =>
      setSync(mergeWorkspaces(ws, parseWorkspace(remote.data), readBase()), { code, version: remote.version }),
    );
    writeBase(remote.data);
    if (!hasUnsent()) return;
    try {
      return await push(code, remote.version);
    } catch (error) {
      if (attempt > 0 || !(error instanceof ApiError && error.status === 409)) throw error;
    }
  }
}

async function cycle(pull: boolean) {
  const sync = getWorkspace().sync;
  if (!sync) return;
  if (!pull && !hasUnsent()) return setStatus("saved");
  // A routine check with nothing to send stays quiet, so the status does not blink every half minute.
  if (hasUnsent()) setStatus("saving");
  try {
    if (pull) await pullMergePush(sync.code);
    else {
      await push(sync.code, sync.version).catch((error) => {
        if (error instanceof ApiError && error.status === 409) return pullMergePush(sync.code);
        throw error;
      });
    }
    setStatus("saved");
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      stopSync();
      toast("The synced copy was deleted. Your list is still on this device.");
    } else {
      const temporary = !(error instanceof ApiError) || error.status === 0 || error.status === 429 || error.status >= 500;
      setStatus(temporary ? "offline" : "error");
    }
  }
}

let queue: Promise<unknown> = Promise.resolve();
/** Sends local changes, or with `pull` also fetches the other devices'. One at a time, across tabs. */
export function syncNow(pull = false) {
  queue = queue.then(async () => {
    if (navigator.locks) await navigator.locks.request(BASE_KEY, () => cycle(pull));
    else await cycle(pull);
  });
  return queue;
}
export const markPending = () => status !== "offline" && hasUnsent() && setStatus("saving");

export async function startSync() {
  const data = document_(getWorkspace());
  const created = await createWorkspace({ data, base_version: 0 });
  writeBase(data);
  setStatus("saved");
  updateWorkspace((ws) => setSync(ws, { code: created.code, version: created.version }));
  return created.code;
}

/** Looks a code up without changing anything here. Throws ApiError 404 when it matches nothing. */
export async function findSync(code: string) {
  return { code, remote: await readWorkspace(code) };
}

export function joinSync({ code, remote }: { code: string; remote: WorkspaceRead }, mode: "merge" | "replace") {
  const theirs = parseWorkspace(remote.data);
  writeBase(remote.data);
  setStatus("saved");
  updateWorkspace((ws) =>
    setSync(mode === "replace" ? theirs : mergeWorkspaces(ws, theirs), { code, version: remote.version }),
  );
}

/** Stops syncing on this device only. The list stays. */
export function stopSync() {
  writeBase(null);
  setStatus("saved");
  updateWorkspace((ws) => setSync(ws, null));
}

/** Deletes the server copy, then stops syncing here. */
export async function deleteSync() {
  const code = getWorkspace().sync?.code;
  if (!code) return;
  await deleteWorkspace(code).catch((error) => {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
  });
  stopSync();
}
