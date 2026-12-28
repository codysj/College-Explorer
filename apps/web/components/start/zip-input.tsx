"use client";

import { useState, type ReactNode } from "react";

import { Input } from "@/components/ui/form";
import { answer, stateOfZip3 } from "@/components/start/student";
import { getWorkspace } from "@/lib/workspace";

const masked = (zip3: string | null | undefined) => (zip3 ? `${zip3}xx` : "");

/** Saves the first three digits and the state they are in. The rest is dropped in front of the student. */
export function ZipInput({ label = "Home ZIP code", className }: { label?: string; className?: string }) {
  // Read once: the box is the only thing on its screen that changes the ZIP.
  const [text, setText] = useState(() => masked(getWorkspace().student?.home_zip3));
  const [blurred, setBlurred] = useState(false);
  const zip3 = text.replace(/\D/g, "").slice(0, 3);
  const unknown = zip3.length === 3 && !stateOfZip3(zip3);
  const short = zip3.length > 0 && zip3.length < 3 && blurred;

  return (
    <Input
      label={label}
      className={className}
      data-invalid={unknown || (zip3.length > 0 && zip3.length < 3)}
      inputMode="numeric"
      autoComplete="postal-code"
      maxLength={5}
      value={text}
      hint="We keep only the first three digits: enough for distance, not for an address."
      error={unknown ? "We don’t recognize that ZIP code." : short ? "Type at least the first three digits." : undefined}
      onFocus={() => { setBlurred(false); setText(zip3); }}
      onBlur={() => { setBlurred(true); if (zip3.length === 3) setText(masked(zip3)); }}
      onChange={(event) => {
        const digits = event.target.value.replace(/\D/g, "");
        setText(digits);
        const prefix = digits.length >= 3 ? digits.slice(0, 3) : null;
        const state = prefix && stateOfZip3(prefix);
        answer(state ? { home_zip3: prefix, home_state: state } : { home_zip3: null });
      }}
    />
  );
}

/** Asks for a ZIP while one is needed. Stays until the box is left, so it does not vanish at the third digit. */
export function ZipPrompt({ needed, title, className }: { needed: boolean; title?: ReactNode; className?: string }) {
  const [focused, setFocused] = useState(false);
  if (!needed && !focused) return null;
  return (
    <div
      className={className}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onKeyDown={(event) => { if (event.key === "Enter") (event.target as HTMLElement).blur(); }}
    >
      {title}
      <ZipInput className="max-w-xs" />
    </div>
  );
}
