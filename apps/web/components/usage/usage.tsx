"use client";

import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Stat } from "@/components/ui/data";
import { Input } from "@/components/ui/form";
import { ErrorState, Loading, Skeleton } from "@/components/ui/states";
import { ApiError, getSchoolIndex, getUsage } from "@/lib/api";
import { count, day } from "@/lib/format";
import type { UsageSummary } from "@/types/api";

const KEY = "usage-token";
const DAYS = 30;

const stored = () => {
  try { return sessionStorage.getItem(KEY) ?? ""; } catch { return ""; }
};
const store = (token: string) => {
  try { sessionStorage.setItem(KEY, token); } catch { /* blocked storage: ask again next time */ }
};

export function Usage() {
  const [token, setToken] = useState("");
  const [data, setData] = useState<UsageSummary | null>(null);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  async function load(value: string) {
    setBusy(true);
    setError(null);
    try {
      const [summary, index] = await Promise.all([getUsage(value, DAYS), getSchoolIndex().catch(() => [])]);
      store(value);
      setNames(new Map(index.map((school) => [String(school.school_id), school.name])));
      setData(summary);
    } catch (reason) {
      setData(null);
      setError(reason as ApiError);
    }
    setBusy(false);
  }

  useEffect(() => {
    const saved = stored();
    if (saved) {
      setToken(saved);
      void load(saved);
    }
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void load(token);
  };

  return (
    <>
      <h1>Usage</h1>
      <p className="mt-2 max-w-prose text-ink-soft">Anonymous daily counts from the last {DAYS} days. For the operator of this site.</p>
      <form onSubmit={submit} className="mt-6 flex max-w-md items-end gap-3">
        <Input className="flex-1" label="Access token" type="password" value={token} onChange={(e) => setToken(e.target.value)} />
        <Button type="submit" variant="primary" busy={busy}>Show</Button>
      </form>

      {error && (
        <ErrorState
          className="mt-6"
          title={error.status === 401 ? "That token was not accepted" : error.status === 503 ? "The usage page is switched off" : "Usage didn’t load"}
        >
          {error.status === 401
            ? "Check the value of ANALYTICS_API_TOKEN on the server and try again."
            : error.status === 503
              ? "The server has no ANALYTICS_API_TOKEN set. Set it and restart the API."
              : error.message}
        </ErrorState>
      )}
      {busy && !data && <Loading label="Loading usage…" className="mt-8"><Skeleton className="h-40 w-full" /></Loading>}
      {data && <Report data={data} names={names} />}
    </>
  );
}

function Report({ data, names }: { data: UsageSummary; names: Map<string, string> }) {
  if (!data.days.length) return <p className="mt-8 border-y border-rule py-8 text-ink-soft">Nothing has been counted in the last {DAYS} days.</p>;
  const max = Math.max(1, ...data.days.map((d) => d.visitors));
  const tallies = [
    { title: "Events", rows: data.events, label: (key: string) => key.replaceAll("_", " ") },
    { title: "Most saved", rows: data.most_saved, label: (key: string) => names.get(key) ?? `College ${key}` },
    { title: "Most viewed", rows: data.most_viewed, label: (key: string) => names.get(key) ?? `College ${key}` },
  ];
  return (
    <>
      <Stat className="mt-8" label="Daily visitors, added up" value={count(data.days.reduce((sum, d) => sum + d.visitors, 0))} context="A person who returns on another day is counted again" />
      <h2 className="mt-8 text-xl">Visitors by day</h2>
      {/* Horizontal bars: every day keeps a readable date and number at any width. */}
      <table className="mt-3 w-full max-w-2xl text-sm">
        <thead className="sr-only"><tr><th>Day</th><th>Bar</th><th>Visitors</th></tr></thead>
        <tbody>
          {data.days.map((d) => (
            <tr key={d.day}>
              <th scope="row" className="w-28 whitespace-nowrap py-1 pr-3 text-left font-normal text-ink-soft">{day(d.day)}</th>
              <td aria-hidden className="w-full"><span className="block h-3 rounded-sm bg-pen" style={{ width: `${(d.visitors / max) * 100}%` }} /></td>
              <td className="pl-3 text-right font-semibold">{count(d.visitors)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-10 grid gap-x-10 gap-y-8 md:grid-cols-3">
        {tallies.map(({ title, rows, label }) => (
          <section key={title}>
            <h2 className="text-xl">{title}</h2>
            {rows.length ? (
              <ul className="mt-2 divide-y divide-rule border-y border-rule text-sm">
                {rows.map((row) => (
                  <li key={row.key} className="flex justify-between gap-4 py-2">
                    <span className="min-w-0 first-letter:uppercase">{label(row.key)}</span>
                    <span className="font-semibold tabular-nums">{count(row.count)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-2 text-sm text-ink-soft">None yet.</p>}
          </section>
        ))}
      </div>
    </>
  );
}
