"use client";

import { useEffect } from "react";

import { markPending, syncNow, useSyncStatus } from "@/lib/sync";
import { useWorkspace } from "@/lib/workspace";

/** Keeps a synced list up to date from any page. Renders nothing. */
export function SyncAgent() {
  const ws = useWorkspace();
  const code = ws.sync?.code;
  const offline = useSyncStatus() === "offline";

  useEffect(() => {
    if (!code) return;
    const pull = () => document.visibilityState === "visible" && syncNow(true);
    pull();
    window.addEventListener("focus", pull);
    window.addEventListener("online", pull);
    document.addEventListener("visibilitychange", pull);
    return () => {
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

  useEffect(() => {
    if (!code || !offline) return;
    const timer = setInterval(() => syncNow(true), 30_000);
    return () => clearInterval(timer);
  }, [code, offline]);

  return null;
}
