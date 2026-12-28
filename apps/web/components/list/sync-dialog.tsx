"use client";

import { useState, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/form";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { deleteSync, findSync, joinSync, startSync, stopSync, useSyncStatus, type SyncStatus } from "@/lib/sync";
import { getWorkspace, useWorkspaceValue } from "@/lib/workspace";

export const SYNC_LABEL: Record<SyncStatus, string> = {
  saved: "Saved", saving: "Saving", offline: "Offline, will sync later", error: "Sync isn’t working",
};

export function SyncDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Use on another device">
      {open && <Body onClose={onClose} />}
    </Dialog>
  );
}

function Body({ onClose }: { onClose: () => void }) {
  const code = useWorkspaceValue((ws) => ws.sync?.code);
  const status = useSyncStatus();
  const [fresh, setFresh] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [entry, setEntry] = useState("");
  const [found, setFound] = useState<Awaited<ReturnType<typeof findSync>> | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<{ at: string; text: string } | null>(null);

  async function run(at: string, task: () => Promise<void>) {
    setBusy(at);
    setError(null);
    try {
      await task();
    } catch (cause) {
      const text = !(cause instanceof ApiError) ? "Something went wrong. Try again."
        : cause.status === 404 ? "No list matches that code. Check for a missed or swapped character."
        : cause.status === 429 ? "Too many tries. Wait a minute, then try again."
        : cause.message;
      setError({ at, text });
    } finally {
      setBusy("");
    }
  }
  const problem = (at: string) => error?.at === at && <p role="alert" className="text-sm font-semibold text-reach">{error.text}</p>;

  function join(match: NonNullable<typeof found>, mode: "merge" | "replace") {
    joinSync(match, mode);
    setFound(null);
    toast("This device is now synced");
    onClose();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const typed = entry.trim().toUpperCase();
    if (typed.length < 20 || typed.length > 64) return setError({ at: "join", text: "That code is too short or too long. It has letters and numbers in groups of four." });
    run("join", async () => {
      const match = await findSync(typed);
      const here = getWorkspace();
      if (here.list.length || here.student) setFound(match);
      else join(match, "replace");
    });
  }

  if (code) {
    return (
      <div className="space-y-5">
        {fresh || reveal ? (
          <Code code={code}>
            <p className="text-sm">
              <strong className="font-semibold">Write this down or save it now.</strong> We can’t recover it or send it to you.
              Anyone who has it can see and change everything in your list, including notes and award letters.
            </p>
          </Code>
        ) : (
          <div>
            <p>This device is syncing. Changes here and on your other devices stay together.</p>
            <Button className="mt-3" onClick={() => setReveal(true)}>Show my code</Button>
          </div>
        )}
        <p className="text-sm">
          On the other device, open My list, choose “Use on another device”, and enter the code.
        </p>
        <p role="status" className="text-sm font-semibold">{SYNC_LABEL[status]}</p>
        <div className="space-y-3 border-t border-rule pt-4">
          <div>
            <Button onClick={() => { stopSync(); toast("Sync is off on this device. Your list is still here."); onClose(); }}>Turn off on this device</Button>
            <p className="mt-1 text-sm text-ink-soft">Your list stays here, and the code keeps working elsewhere.</p>
          </div>
          {confirmDelete ? (
            <div role="group" aria-label="Confirm deleting the synced copy" className="rounded bg-reach-tint p-3">
              <p className="text-sm">The code will stop working everywhere. The list stays on each device. This can’t be undone.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button variant="danger" busy={busy === "delete"} onClick={() => run("delete", async () => { await deleteSync(); toast("Synced copy deleted"); onClose(); })}>
                  Yes, delete it
                </Button>
                <Button onClick={() => setConfirmDelete(false)}>Keep it</Button>
              </div>
            </div>
          ) : (
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>Delete the synced copy</Button>
          )}
          {problem("delete")}
        </div>
      </div>
    );
  }

  if (found) {
    const theirs = Array.isArray(found.remote.data.list) ? found.remote.data.list.length : 0;
    const mine = getWorkspace().list.length;
    const colleges = (n: number) => `${n} ${n === 1 ? "college" : "colleges"}`;
    return (
      <div className="space-y-4">
        <p>This device has {colleges(mine)}. The code has {colleges(theirs)}.</p>
        <div>
          <Button variant="primary" onClick={() => join(found, "merge")}>Keep both lists together</Button>
          <p className="mt-1 text-sm text-ink-soft">
            Every college from either one. Filled-in details are kept, and where the two disagree, this device wins.
          </p>
        </div>
        <div>
          <Button variant="danger" onClick={() => join(found, "replace")}>Replace what’s on this device</Button>
          <p className="mt-1 text-sm text-ink-soft">What is here now, including notes and answers, is thrown away.</p>
        </div>
        <Button variant="quiet" onClick={() => setFound(null)}>Back</Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <p>No account or email. You get one code that opens this list anywhere.</p>
        <Button variant="primary" className="mt-3" busy={busy === "start"} onClick={() => run("start", async () => { await startSync(); setFresh(true); })}>
          Turn on sync and get a code
        </Button>
        <p className="mt-2 text-sm text-ink-soft">
          Your list, answers, notes, and award letters are saved on our server under that code. Unused copies are removed after a year.
        </p>
        {problem("start")}
      </div>
      <form onSubmit={submit} className="space-y-3 border-t border-rule pt-5">
        <Input label="Already have a code? Enter it" value={entry} onChange={(event) => setEntry(event.target.value)} autoCapitalize="characters" spellCheck={false} />
        {problem("join")}
        <Button type="submit" busy={busy === "join"} disabled={!entry.trim()}>Use this code</Button>
      </form>
    </div>
  );
}

function Code({ code, children }: { code: string; children: ReactNode }) {
  return (
    <div className="space-y-3">
      {children}
      <output aria-label="Your sync code" className="block rounded border-2 border-ink px-3 py-4 font-mono text-xl font-bold tracking-wide">
        {/* Room for four groups a line, so it is easy to copy by hand. */}
        <span className="mx-auto block w-fit max-w-[22ch] text-center">
          {code.split("-").map((group, index, all) => (
            <span key={index} className="inline-block">
              {group}
              {index < all.length - 1 && "-"}
            </span>
          ))}
        </span>
      </output>
      <Button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code);
            toast("Code copied");
          } catch {
            toast("Couldn’t copy. Select the code and copy it.");
          }
        }}
      >
        Copy code
      </Button>
    </div>
  );
}
