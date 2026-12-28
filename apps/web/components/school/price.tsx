"use client";

import { ExternalLink } from "lucide-react";

import { KeepAnswers, usePersonal } from "@/components/school/personal";
import { PenLoop, Stat } from "@/components/ui/data";
import { Select } from "@/components/ui/form";
import { Term } from "@/components/ui/term";
import { FEDERAL_LOAN_RATE, monthlyPayment, PAYOFF_YEARS } from "@/lib/offers";
import { INCOME_LABEL, INCOMES, money, STATE_NAME, UNKNOWN } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Income, SchoolProfile } from "@/types/api";

type Costs = SchoolProfile["costs"];

/**
 * The same rules as `estimate_cost` in apps/api/services/personal.py, worked out here so every income
 * can be shown at once. tests/school.spec.ts checks that the two agree.
 */
function priceList({ costs, control, state }: Props, homeState: string | null) {
  const away = control === "public" && homeState !== null && homeState !== state;
  const { tuition_in_state: home, tuition_out_of_state: visitor, net_price: average } = costs;
  // Null when a non-resident's price cannot be worked out: a resident's price would mislead them.
  const added = !away ? 0 : home === null || visitor === null ? null : Math.max(0, visitor - home);
  const total = (price: number | null) => (price === null || added === null ? null : Math.max(0, price + added));
  // A top bracket that pays less than the average comes from a handful of families.
  const tooFew = (income: Income) => {
    const price = costs.net_price_by_income[income];
    return income === "110k+" && price != null && average !== null && price < average;
  };
  const known = (income: Income) => (tooFew(income) ? null : (costs.net_price_by_income[income] ?? null));
  return { away, added, average: total(average), sticker: total(costs.cost_of_attendance), total, tooFew, known };
}

type Props = { costs: Costs; control: SchoolProfile["control"]; state: string; national: SchoolProfile["national"]; years: Record<string, string> };

export function Price(props: Props) {
  const { costs, control, state, national, years } = props;
  const { student, tryOut } = usePersonal();
  const homeState = student?.home_state ?? null;
  const income = student?.income ?? null;
  const place = STATE_NAME[state];
  const { away, added, average, sticker, total, tooFew, known } = priceList(props, homeState);
  const difference = Math.max(0, (costs.tuition_out_of_state ?? 0) - (costs.tuition_in_state ?? 0));
  const scale = Math.max(1, sticker ?? 0, ...INCOMES.map((bracket) => total(known(bracket)) ?? 0));

  if (costs.net_price === null && INCOMES.every((bracket) => costs.net_price_by_income[bracket] == null)) {
    return (
      <>
        <p className="border-y border-rule py-8">
          This college hasn’t published what families pay, by income or on average.{" "}
          {costs.cost_of_attendance === null ? "Ask its financial aid office before you apply." : `Its sticker price is ${money(costs.cost_of_attendance)} a year.`}
        </p>
        <Calculator url={costs.price_calculator_url} />
        <Extras costs={costs} national={national} years={years} />
      </>
    );
  }

  return (
    <>
      {control === "public" && (
        <Select
          label="Where you live"
          value={homeState ?? ""}
          onChange={(event) => tryOut({ home_state: event.target.value || null })}
          className="mb-6 max-w-sm"
          hint={
            homeState === null ? (difference ? `These are prices for ${place} residents. Students from other states pay about ${money(difference)} more.` : undefined)
              : !away ? "You’d pay the price for state residents."
              : added === null ? "This college hasn’t published what students from other states pay."
              : added === 0 ? "This college charges the same tuition wherever you live."
              : `Colleges publish these prices for state residents only, so we add the difference in tuition, ${money(added)}. Some colleges discount it for nearby states, so ask.`
          }
        >
          <option value="">Choose a state</option>
          {Object.entries(STATE_NAME).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </Select>
      )}
      <fieldset className="border-t border-ink">
        <legend className="float-left w-full py-2 text-sm font-semibold">Your family’s income</legend>
        <div aria-hidden className="float-right -mt-9 py-2 text-xs text-ink-soft">What they pay for a year</div>
        <div className="clear-both">
          {INCOMES.map((bracket) => {
            const base = known(bracket);
            const price = total(base);
            const chosen = bracket === income;
            return (
              <label
                key={bracket}
                className="group relative grid min-h-[56px] cursor-pointer grid-cols-[1fr_auto] items-center gap-x-4 border-t border-rule py-2 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-pen"
              >
                <input type="radio" name="income" checked={chosen} onChange={() => tryOut({ income: bracket })} className="absolute inset-0 z-10 cursor-pointer opacity-0" />
                <span className={cn("text-sm", chosen ? "font-semibold text-pen" : "group-hover:text-pen")}>{INCOME_LABEL[bracket]}</span>
                {price === null ? (
                  <span className={cn("text-sm", chosen ? "font-semibold text-pen" : "text-ink-soft")}>{tooFew(bracket) ? "Too few families to say" : UNKNOWN}</span>
                ) : (
                  <span className={cn("relative font-display text-xl font-bold tabular-nums", chosen && "text-pen")}>
                    {money(price)}
                    {chosen && <PenLoop />}
                  </span>
                )}
                <span aria-hidden className="col-span-2 mt-2 flex h-[5px] gap-[2px]">
                  {price !== null && base !== null && (
                    <>
                      <span className={cn("rounded-r-sm", chosen ? "bg-pen" : "bg-line")} style={{ width: `${(base / scale) * 100}%` }} />
                      {added! > 0 && <span className="rounded-r-sm bg-ink" style={{ width: `${(added! / scale) * 100}%` }} />}
                    </>
                  )}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="flex items-baseline justify-between gap-4 border-y border-ink py-3 text-sm">
        <span><Term k="sticker_price">Sticker price</Term>, before any aid</span>
        <span className={cn(sticker !== null && "font-display text-xl font-bold tabular-nums")}>{money(sticker)}</span>
      </div>
      {added !== null && added > 0 && (
        <p aria-hidden className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-soft">
          <Swatch className="bg-line">what {place} residents pay</Swatch>
          <Swatch className="bg-ink">out-of-state tuition, {money(added)}</Swatch>
        </p>
      )}
      <div role="status" className="mt-5 text-lg">
        <Answer income={income} price={income && total(known(income))} base={income && known(income)} average={average} added={added} place={place} budget={student?.max_annual_cost ?? null} />
      </div>
      <KeepAnswers className="mt-4" />
      <Calculator url={costs.price_calculator_url} />
      <Extras costs={costs} national={national} years={years} />
    </>
  );
}

const Swatch = ({ className, children }: { className: string; children: React.ReactNode }) => (
  <span className="inline-flex items-center gap-1.5"><i className={cn("h-[5px] w-4 rounded-sm", className)} />{children}</span>
);

/** The arithmetic in a sentence. */
function Answer({ income, price, base, average, added, place, budget }: {
  income: Income | null; price: number | null; base: number | null; average: number | null; added: number | null; place: string; budget: number | null;
}) {
  if (added === null) return <p>We can’t work out a price for students from outside {place}. The college’s own calculator can.</p>;
  const amount = price ?? average;
  if (amount === null) return <p>There isn’t enough published to work out a price for you. The college’s own calculator can.</p>;
  const strong = (value: number) => <strong className="font-display font-bold tabular-nums">{money(value)}</strong>;
  if (income === null) return <p>Across every income, students pay {strong(amount)} a year on average. Pick yours above.</p>;
  const over = budget === null ? 0 : amount - budget;
  return (
    <p>
      You’d pay about {strong(amount)} a year
      {added > 0 && base !== null && <>: {money(base)} for families like yours, plus {money(added)} for living outside {place}</>}.
      {base === null && " There is no published price for your income, so that is the average for every family."}
      {budget !== null && (over > 0 ? <> That is {strong(over)} over your budget.</> : <> That is within your budget of {money(budget)}.</>)}
    </p>
  );
}

function Calculator({ url }: { url: string | null }) {
  return (
    <div className="mt-8 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-lg bg-wash p-5">
      <div className="max-w-[26rem]">
        <h3>Get the real number</h3>
        <p className="mt-1 text-sm text-ink-soft">
          These are averages for past students. {url
            ? "The college’s own calculator asks about your family and estimates your price."
            : "We don’t have a link to this college’s price calculator. Search its website for “net price calculator”."}
        </p>
      </div>
      {url && (
        <a
          href={url} target="_blank" rel="noopener noreferrer"
          className="inline-flex min-h-touch items-center gap-2 rounded bg-pen px-4 font-semibold text-on-pen decoration-1 underline-offset-4 hover:underline"
        >
          Open its price calculator<ExternalLink aria-hidden className="size-4" /><span className="sr-only"> (opens a new tab)</span>
        </a>
      )}
    </div>
  );
}

function Extras({ costs, national, years }: Pick<Props, "costs" | "national" | "years">) {
  const payment = costs.median_debt === null ? null : monthlyPayment(costs.median_debt, FEDERAL_LOAN_RATE.rate);
  return (
    <div className="mt-8 grid gap-x-8 gap-y-6 sm:grid-cols-3">
      <Stat label="Average price, all incomes" value={money(costs.net_price)} context={`National median ${money(national.net_price)}`} />
      <Stat label={<Term k="grant">Average grant</Term>} value={money(costs.average_grant)} context="For first-year students who got one" year={/\d{4}/.exec(years.average_grant ?? "")?.[0]} />
      <Stat
        label="Typical debt at graduation"
        value={money(costs.median_debt)}
        context={<>National median {money(national.median_debt)}{payment !== null && <>. About {money(payment)} a month for {PAYOFF_YEARS} years at {(FEDERAL_LOAN_RATE.rate * 100).toFixed(2)}%</>}</>}
      />
    </div>
  );
}
