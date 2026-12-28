"use client";

import { Copy, Share2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/form";
import { toast } from "@/components/ui/toast";
import { track } from "@/lib/api";
import { encodeShare } from "@/lib/share";
import type { ListItem } from "@/lib/workspace";

/** Some chat and email apps cut links somewhere past this. */
const LONG_LINK = 2000;

export function ShareDialog({ open, onClose, list }: { open: boolean; onClose: () => void; list: ListItem[] }) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const canShare = typeof navigator !== "undefined" && !!navigator.share;

  useEffect(() => {
    if (!open) return;
    let stale = false;
    encodeShare({ title, schools: list }).then((code) => !stale && setUrl(`${location.origin}/shared#${code}`));
    return () => { stale = true; };
  }, [open, title, list]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast("Link copied");
    } catch {
      field.current?.select();
      toast("Select the link and copy it");
    }
    track("list_shared");
  }

  async function share() {
    try {
      await navigator.share({ title: title || "My college list", url });
      track("list_shared");
    } catch {
      // Closing the share sheet rejects. Nothing to report.
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Share your list">
      <div className="space-y-4">
        <Input label="Title, if you like" placeholder="Maya’s list" maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)} />
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 border-y border-rule py-3 text-sm">
          <dt className="font-semibold">In the link</dt>
          <dd>The colleges, and for each one its status, application plan, and deadline.</dd>
          <dt className="font-semibold">Left out</dt>
          <dd>Test scores, family income, budget, notes, and award letters.</dd>
        </dl>
        <p className="text-sm text-ink-soft">
          Anyone with the link can see it. The list is inside the link itself, so it is a snapshot: later changes need a new link.
        </p>
        <Input ref={field} label="Link" readOnly value={url} onFocus={(event) => event.target.select()} />
        {url.length > LONG_LINK && (
          <p className="text-sm font-semibold text-reach">
            This link is long, and some apps cut long links. Open it once after sending to check that it arrived whole.
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button variant="primary" onClick={copy} disabled={!url}><Copy aria-hidden className="size-4" />Copy link</Button>
          {canShare && <Button onClick={share} disabled={!url}><Share2 aria-hidden className="size-4" />Send it</Button>}
        </div>
      </div>
    </Dialog>
  );
}
