"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { stopSync } from "@/lib/sync";
import { EMPTY_WORKSPACE, updateWorkspace, useWorkspaceValue } from "@/lib/workspace";

/** Empties this browser's copy of everything. The synced copy, if there is one, is deleted from My list. */
export function Erase() {
  const [asking, setAsking] = useState(false);
  const synced = useWorkspaceValue((ws) => ws.sync !== undefined);

  function erase() {
    // Sync goes first, so the empty list is never uploaded over the saved one.
    stopSync();
    updateWorkspace(() => EMPTY_WORKSPACE);
    try {
      localStorage.clear();
    } catch {
      // Storage is blocked, so nothing was kept in it.
    }
    setAsking(false);
    toast("Everything on this device is erased");
  }

  if (!asking) return <Button variant="danger" onClick={() => setAsking(true)}>Erase everything on this device</Button>;
  return (
    <div role="group" aria-label="Confirm erasing" className="rounded-lg bg-reach-tint p-4">
      <p>
        This removes your answers, list, notes, and award letters from this browser. It can’t be undone.
        {synced && " The synced copy stays on our server until you delete it from My list, and you will need your code to open it again."}
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <Button variant="danger" onClick={erase}>Yes, erase it</Button>
        <Button onClick={() => setAsking(false)}>Keep it</Button>
      </div>
    </div>
  );
}
