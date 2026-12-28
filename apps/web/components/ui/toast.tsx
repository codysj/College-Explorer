"use client";

import { X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import { Button, IconButton } from "@/components/ui/button";

type Toast = { id: number; message: string; undo?: () => void };

// ponytail: one toast at a time, the newest wins. Stack them if two ever need to be read together.
let current: Toast | null = null;
let nextId = 1;
const listeners = new Set<() => void>();

function show(toast: Toast | null) {
  current = toast;
  listeners.forEach((notify) => notify());
}

/** Call from any event handler: toast("Removed Ohio State", { undo: () => ... }) */
export function toast(message: string, options: { undo?: () => void } = {}) {
  show({ id: nextId++, message, ...options });
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => listeners.delete(notify);
};

export function Toaster() {
  const item = useSyncExternalStore(subscribe, () => current, () => null);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!item || held) return;
    // Undo needs time to notice, read, and reach.
    const timer = setTimeout(() => show(null), item.undo ? 8000 : 4000);
    return () => clearTimeout(timer);
  }, [item, held]);

  return (
    // The live region has to exist before the message does, or screen readers miss it.
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-4 md:bottom-6 print:hidden"
    >
      {item && (
        <div
          key={item.id}
          onPointerEnter={() => setHeld(true)}
          onPointerLeave={() => setHeld(false)}
          onFocus={() => setHeld(true)}
          onBlur={() => setHeld(false)}
          className="pop pointer-events-auto flex max-w-md items-center gap-2 rounded-lg border border-rule bg-paper py-1.5 pl-4 pr-1.5 text-sm shadow-float"
        >
          <span className="min-w-0 py-1.5">{item.message}</span>
          {item.undo && (
            <Button variant="quiet" size="sm" className="text-pen" onClick={() => { item.undo?.(); setHeld(false); show(null); }}>
              Undo
            </Button>
          )}
          <IconButton label="Dismiss" className="size-9" onClick={() => { setHeld(false); show(null); }}>
            <X aria-hidden className="size-4" />
          </IconButton>
        </div>
      )}
    </div>
  );
}
