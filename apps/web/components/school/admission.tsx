"use client";

import { useState } from "react";

import { outOfTen } from "@/components/school/describe";
import { KeepAnswers, usePersonal } from "@/components/school/personal";
import { BandBadge, RangeBar, Stat } from "@/components/ui/data";
import { Input } from "@/components/ui/form";
import { Term } from "@/components/ui/term";
import { percent } from "@/lib/format";
import type { Chance, SchoolProfile, ScoreRange, TestPolicy } from "@/types/api";

const POLICY: Record<TestPolicy, { title: string; text: string }> = {
  required: { title: "You have to send scores", text: "This college asks every applicant for an SAT or ACT score." },
  recommended: { title: "Scores are recommended", text: "You can apply without them, but this college would like to see an SAT or ACT score." },
  considered: { title: "Sending scores is up to you", text: "It is test optional. A score inside or above the range usually helps. If yours is below it, you can leave it out." },
  not_considered: { title: "Scores don’t count here", text: "This college doesn’t look at SAT or ACT scores, so there is no need to send them." },
  unknown: { title: "No published test policy", text: "Check this college’s admissions page to see whether it wants SAT or ACT scores." },
};

/** Below this admit rate the API calls a college a reach whatever the score. */
const EVERYONES_REACH = 0.15;

type Props = { admissions: SchoolProfile["admissions"]; national: SchoolProfile["national"]; /** The band from the admit rate alone, for a visitor we know nothing about. */ general: Chance | null };

export function Admission({ admissions, national, general }: Props) {
  const { student, card } = usePersonal();
  const { admission_rate: rate, open_admission: open, test_policy, sat_reading, sat_math, act } = admissions;
  // Totals are not published. Adding the two sections is the usual approximation, and what the API does.
  const sat = sat_reading && sat_math && { low: sat_reading.low + sat_math.low, high: sat_reading.high + sat_math.high };
  const compares = test_policy !== "not_considered" && (sat || act);
  const chance = card?.chance ?? general;
  const scored = student?.sat != null || student?.act != null;
  const policy = POLICY[test_policy];

  return (
    <>
      <div className="grid gap-x-8 gap-y-6 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        {open ? (
          <Stat label="Admission" value="Open" size="lg" context="It accepts nearly everyone who has finished high school" />
        ) : (
          <Stat
            label={<Term k="admit_rate">Admit rate</Term>}
            value={percent(rate)}
            size="lg"
            context={<>{rate !== null && `${sentence(outOfTen(rate))} who apply get in. `}National median {percent(national.admission_rate)}</>}
          />
        )}
        {chance && (
          <div role="status">
            <p className="text-sm font-medium text-ink-soft"><Term k="bands">{scored || open ? "For you" : "Before looking at scores"}</Term></p>
            <BandBadge band={chance.band} className="mt-2 text-base" />
            <p className="mt-2 text-sm">
              {scored || open || rate === null || rate < EVERYONES_REACH ? chance.explanation : "Going by the admit rate alone."}
              {!scored && compares && !open && (rate === null || rate >= EVERYONES_REACH) && " Add a score below to see what it changes."}
            </p>
          </div>
        )}
      </div>

      {compares && (
        <div className="mt-8 border-t border-ink">
          {sat && <Score test="SAT" range={sat} min={400} max={1600} floor={600} note={`Reading and writing ${span(sat_reading!)}, math ${span(sat_math!)}`} />}
          {act && <Score test="ACT" range={act} min={1} max={36} floor={10} />}
          <p className="mt-3 text-xs text-ink-soft">
            Bars show the <Term k="middle_half">middle half</Term> of enrolled students who sent scores.
            {test_policy === "considered" && " Here that is only some of them, and students with higher scores are more likely to send them."}
          </p>
          <KeepAnswers className="mt-4" />
        </div>
      )}
      <div className="mt-8 border-t border-rule pt-5">
        <h3>{policy.title}</h3>
        <p className="mt-1 max-w-[42rem] text-ink-soft">
          {policy.text}
          {!compares && test_policy !== "not_considered" && " It hasn’t published the scores of students who enrolled."}
        </p>
      </div>
    </>
  );
}

const sentence = (text: string) => text[0].toUpperCase() + text.slice(1);
const span = ({ low, high }: ScoreRange) => `${low} to ${high}`;

function Score({ test, range, min, max, floor, note }: {
  test: "SAT" | "ACT"; range: ScoreRange; min: number; max: number; /** Where the drawn scale starts. */ floor: number; note?: string;
}) {
  const { student, tryOut } = usePersonal();
  const field = test === "SAT" ? "sat" : "act";
  const saved = student?.[field] ?? null;
  // What is in the box while it is not yet a possible score. Only a possible one is used.
  const [typed, setTyped] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-x-6 border-b border-rule py-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
      <div onFocus={() => setLeft(false)} onBlur={() => setLeft(true)}>
        <Input
          label={`Your ${test}`}
          inputMode="numeric"
          value={typed ?? saved ?? ""}
          onChange={(event) => {
            const text = event.target.value.replace(/\D/g, "").slice(0, 4);
            const value = text === "" ? null : Number(text);
            const possible = value === null || (value >= min && value <= max);
            setTyped(possible ? null : text);
            tryOut({ [field]: possible ? value : null });
          }}
          error={typed !== null && (left || Number(typed) > max) ? `${min} to ${max}` : undefined}
        />
      </div>
      <div>
        <RangeBar label={`${test} scores`} low={range.low} high={range.high} min={floor} max={max} you={saved} className="h-14" />
        {note && <p className="mt-1 text-xs text-ink-soft">{note}</p>}
      </div>
    </div>
  );
}
