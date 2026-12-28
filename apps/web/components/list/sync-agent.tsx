"use client";

import { useEffect } from "react";

import { markPending, syncNow } from "@/lib/sync";
import { useWorkspace } from "@/lib/workspace";

/** Keeps a synced list up to date from any page. Renders nothing. */
export function SyncAgent() {
  const ws = useWorkspace();
  const code = ws.sync?.code;

  useEffect(() => {
    if (!code) return;
    const pull = () => document.visibilityState === "visible" && syncNow(true);
    pull();
    // Two open devices stay together without either being clicked. Does nothing while hidden.
    const timer = setInterval(pull, 30_000);
    window.addEventListener("focus", pull);
    window.addEventListener("online", pull);
    document.addEventListener("visibilitychange", pull);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", pull);
      window.removeEventListener("online", pull);
      document.removeEventListener("visibilitychange", pull);
    };
  }, [code]);

  useEffect(() => {
    if (!code) return;
    markPending();
    const timer = setTimeout(syncNow, 1200);
    return () => clearTimeout(timer);
  }, [ws, code]);

  return null;
}
