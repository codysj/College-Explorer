"use client";

import { Bookmark, Check, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { track } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  addItems, getWorkspace, isListed, MAX_COMPARE, MAX_LIST, newItem, removeItem, toggleCompare, updateWorkspace, useWorkspaceValue,
  type Workspace,
} from "@/lib/workspace";

type Props = { school: { school_id: number; name: string }; size?: "sm" | "md"; /** Icon only, for tight rows. */ compact?: boolean; className?: string };

/** Add to or remove from My list, with undo both ways. */
export function SaveButton({ school, size = "sm", compact, className }: Props) {
  const saved = useWorkspaceValue((ws) => isListed(ws, school.school_id));

  function toggle() {
    const { list } = getWorkspace();
    const index = list.findIndex((item) => item.school_id === school.school_id);
    if (index >= 0) {
      const item = list[index];
      updateWorkspace((ws) => removeItem(ws, school.school_id));
      toast(`Removed ${school.name}`, { undo: () => updateWorkspace((ws) => addItems(ws, [item], index)) });
      return;
    }
    if (list.length >= MAX_LIST) return toast(`Your list is full at ${MAX_LIST} colleges. Remove one to add another.`);
    updateWorkspace((ws) => addItems(ws, [newItem(school)]));
    track("school_saved", school.school_id);
    toast(`Added ${school.name} to your list`, { undo: () => updateWorkspace((ws) => removeItem(ws, school.school_id)) });
  }

  const text = saved ? "On your list" : "Add to list";
  return (
    <Button
      size={size}
      onClick={toggle}
      // Starts with the visible words, so asking for them by voice works. They already say the state.
      aria-label={`${text}: ${school.name}`}
      title={text}
      className={cn(saved && "border-pen bg-pen-tint text-pen hover:border-pen", compact && "size-11 px-0 after:hidden", className)}
    >
      <Bookmark aria-hidden className={cn("size-4 shrink-0", saved && "fill-current")} />
      {!compact && text}
    </Button>
  );
}

/** Add to or remove from the comparison, which holds four. */
export function CompareButton({ school, size = "sm", compact, className }: Props) {
  const chosen = useWorkspaceValue((ws) => ws.compare.includes(school.school_id));

  function toggle() {
    const before = getWorkspace();
    const after = updateWorkspace((ws) => toggleCompare(ws, school.school_id));
    if (after === before) return toast(`You can compare ${MAX_COMPARE} colleges at a time. Remove one first.`);
    const has = (ws: Workspace) => ws.compare.includes(school.school_id);
    toast(`${has(after) ? "Added to" : "Removed from"} Compare`, {
      // Only while it is still as this press left it, or undo would do the opposite.
      undo: () => updateWorkspace((ws) => (has(ws) === has(after) ? toggleCompare(ws, school.school_id) : ws)),
    });
  }

  const Icon = chosen ? Check : Plus;
  return (
    <Button
      size={size}
      onClick={toggle}
      aria-pressed={chosen}
      aria-label={`Compare ${school.name}`}
      title={chosen ? "In your comparison" : "Compare"}
      className={cn(chosen && "border-pen bg-pen-tint text-pen hover:border-pen", compact && "size-11 px-0 after:hidden", className)}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      {!compact && "Compare"}
    </Button>
  );
}
