"use client";

import Link from "next/link";
import { useState } from "react";

import { TickBar, TickKey } from "@/components/school/parts";
import { usePersonal } from "@/components/school/personal";
import { programName } from "@/components/school/program-names";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { money, UNKNOWN } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ProgramOutcome, SchoolProfile } from "@/types/api";

type Row = Pick<ProgramOutcome, "earnings" | "earnings_national" | "debt"> & { key: string; name: string; search: string };
type Paid = Row & { earnings: number };

const FIRST = 10;
const FIRST_UNPAID = 12;
const NATIONAL = "Same major nationwide";

const SORTS = {
  pay: { label: "Highest pay", by: (a: Paid, b: Paid) => b.earnings - a.earnings },
  lead: { label: "Furthest above the national median", by: (a: Paid, b: Paid) => lead(b) - lead(a) },
  debt: { label: "Lowest debt", by: (a: Paid, b: Paid) => (a.debt ?? Infinity) - (b.debt ?? Infinity) || b.earnings - a.earnings },
  name: { label: "Name, A to Z", by: (a: Paid, b: Paid) => a.name.localeCompare(b.name) },
};
const lead = ({ earnings, earnings_national }: Paid) => (earnings_national ? earnings / earnings_national : 0);

export function Programs({ programs, majors }: { programs: SchoolProfile["programs"]; /** Major slug to the name students use, so they can search by it. */ majors: Record<string, string> }) {
  const { card } = usePersonal();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<keyof typeof SORTS>("pay");
  const [all, setAll] = useState(false);

  const rows: Row[] = programs.map((program) => {
    const name = programName(program);
    return { ...program, key: program.cip4, name, search: `${name} ${program.title} ${(program.major && majors[program.major]) ?? ""}`.toLowerCase() };
  });
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = rows.filter((row) => words.every((word) => row.search.includes(word)));
  const paid = found.filter((row): row is Paid => row.earnings !== null).sort(SORTS[sort].by);
  const unpaid = found.filter((row) => row.earnings === null).sort((a, b) => a.name.localeCompare(b.name));
  const open = all || words.length > 0;
  const shownPaid = open ? paid : paid.slice(0, FIRST);
  const shownUnpaid = open ? unpaid : unpaid.slice(0, paid.length ? 0 : FIRST_UNPAID);
  const hidden = rows.length - shownPaid.length - shownUnpaid.length;
  // One scale however the list is sorted or filtered, so a bar never changes length.
  const scale = Math.max(1, ...rows.flatMap((row) => (row.earnings === null ? [] : [row.earnings, row.earnings_national ?? 0])));
  const major = card?.major;
  const mine = major?.offered ? { key: "mine", name: major.label, earnings: major.earnings ?? null, earnings_national: major.earnings_national ?? null, debt: major.debt ?? null } : null;

  if (!rows.length) return <p className="border-y border-rule py-8">This college hasn’t published a list of its bachelor’s programs.</p>;

  return (
    <>
      {major && !major.offered && (
        <p className="mb-6 rounded-lg bg-pen-tint p-4">
          We found no bachelor’s degree in {major.label} here.{" "}
          <Link className="link" href={`/explore?major=${major.slug}`}>Colleges that offer it</Link>
        </p>
      )}
      {rows.length > FIRST && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2">
          <Input label="Find a program" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Such as nursing" enterKeyHint="search" />
          <Select label="Order" value={sort} onChange={(event) => setSort(event.target.value as keyof typeof SORTS)}>
            {Object.entries(SORTS).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </div>
      )}
      <p role="status" className={cn("mb-3 text-sm text-ink-soft", !words.length && "sr-only")}>
        {words.length > 0 && (found.length ? `${found.length} of ${rows.length} programs match` : `No program here matches “${query.trim()}”.`)}
      </p>

      {(shownPaid.length > 0 || mine) && (
        <table className="w-full text-left">
          <caption className="sr-only">Median pay four years after finishing, by program</caption>
          <thead className="border-t border-ink text-xs text-ink-soft">
            <tr>
              <th scope="col" className="py-2 pr-4 font-normal">Program</th>
              <th scope="col" className="hidden w-[34%] py-2 pr-4 font-normal sm:table-cell"><TickKey>{NATIONAL}</TickKey></th>
              <th scope="col" className="py-2 text-right align-bottom font-normal">Median pay</th>
              <th scope="col" className="hidden py-2 pl-4 text-right font-normal sm:table-cell">Typical debt</th>
            </tr>
          </thead>
          <tbody>
            {mine && <ProgramRow row={mine} scale={Math.max(scale, mine.earnings_national ?? 0)} mine />}
            {shownPaid.map((row) => <ProgramRow key={row.key} row={row} scale={scale} />)}
          </tbody>
        </table>
      )}
      {shownUnpaid.length > 0 && (
        <div className={cn((shownPaid.length > 0 || mine) && "mt-8")}>
          <h3>{paid.length ? "Also offered, with no published pay" : "Offered, with no published pay"}</h3>
          <p className="mt-1 text-sm text-ink-soft">Too few graduates to report a figure without giving away who they are.</p>
          <ul className="mt-3 gap-x-8 border-t border-rule sm:columns-2">
            {shownUnpaid.map((row) => (
              <li key={row.key} className="flex items-baseline justify-between gap-4 border-b border-rule py-2 text-sm">
                <span className="min-w-0 [overflow-wrap:anywhere]">{row.name}</span>
                {row.debt !== null && <span className="shrink-0 text-xs text-ink-soft">debt {money(row.debt)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!words.length && (hidden > 0 || all) && (
        <Button className="mt-5" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer programs" : `Show all ${rows.length} programs`}
        </Button>
      )}
    </>
  );
}

function ProgramRow({ row, scale, mine }: { row: Omit<Row, "search">; scale: number; mine?: boolean }) {
  const { name, earnings, earnings_national: national, debt } = row;
  const bar = <TickBar value={earnings} national={national} max={scale} mine={mine} />;
  return (
    <tr className={cn("border-t border-rule", mine && "border-b-2 border-b-pen")}>
      <th scope="row" className="py-3 pr-4 [overflow-wrap:anywhere] align-top font-semibold sm:py-2.5 sm:align-middle">
        {mine && <span className="block text-xs text-pen">Your major</span>}
        {name}
        {/* On a phone the other columns sit under the name. */}
        <span className="mt-2 block sm:hidden">{bar}</span>
        <span className="mt-1.5 block text-xs font-normal text-ink-soft sm:hidden">
          <TickKey>Nationwide {money(national)}</TickKey>{debt !== null && <span className="ml-4">Debt {money(debt)}</span>}
        </span>
      </th>
      <td className="hidden pr-4 sm:table-cell"><span className="sr-only">{money(national)}</span>{bar}</td>
      <td className={cn("py-3 text-right align-top sm:py-2.5 sm:align-middle", earnings === null ? "text-sm text-ink-soft" : cn("font-display text-lg font-bold", mine && "text-pen"))}>
        {earnings === null ? UNKNOWN : money(earnings)}
        {national !== null && <span className="hidden whitespace-nowrap font-sans text-xs font-normal text-ink-soft sm:block" aria-hidden>US {money(national)}</span>}
      </td>
      <td className="hidden pl-4 text-right text-sm sm:table-cell">{debt === null ? <span className="text-xs text-ink-soft">{UNKNOWN}</span> : money(debt)}</td>
    </tr>
  );
}
