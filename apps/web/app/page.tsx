import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";

import { AdmissionExplorer, type AdmissionRow } from "@/components/landing/admission-explorer";
import { PriceExplorer } from "@/components/landing/price-explorer";
import { SchoolSearch } from "@/components/school-search";
import { LinkButton } from "@/components/ui/button";
import { FitMark } from "@/components/ui/fit-mark";
import { Term } from "@/components/ui/term";
import { getMeta, getSchool, searchSchools } from "@/lib/api";
import { count, money, schoolHref } from "@/lib/format";
import { summarizeOffer } from "@/lib/offers";
import { SAMPLE_PRICES } from "@/lib/samples";
import type { Band, Fit, SchoolCard, SchoolProfile, StudentProfile } from "@/types/api";

export const metadata: Metadata = { alternates: { canonical: "/" } };

// One Ohio junior’s list, from hardest to easiest to get into: Case Western, Ohio State, Ohio
// University, Kent State. Ohio State also carries the price and pay examples.
const OHIO_STATE = 204796;
const EXAMPLE_LIST = [201645, OHIO_STATE, 204857, 203517];
const SCORES = ["21", "26", "31"];

// Said in words above the example, so keep the two in step.
const EXAMPLE_STUDENT: StudentProfile = {
  major: "nursing", home_state: "OH", income: "48-75k", act: 26,
  weights: { cost: 4, academics: 2, outcomes: 3, admissions: 2, location: 1, campus: 1 },
};

const EXAMPLE_QUERIES = ["nursing in Ohio under 20k", "small colleges in Vermont", "public universities in Texas", "HBCUs with engineering"];

// Federal program codes, with the name a student would use.
const EXAMPLE_MAJORS: Record<string, string> = {
  "1101": "Computer science", "5208": "Finance", "5203": "Accounting", "5138": "Nursing",
  "2601": "Biology", "4201": "Psychology", "2301": "English",
};

export default async function LandingPage() {
  // Render per request from cached API data, so a build never needs the API and an outage while
  // building is not baked into the page.
  await connection();
  const { ohioState, schoolCount, rows, ranked } = await loadExamples();

  const costs = ohioState?.costs;
  const live = costs?.net_price_by_income["0-30k"] != null && costs.net_price_by_income["110k+"] != null;
  const pricing = costs && live
    ? {
        prices: costs.net_price_by_income as typeof SAMPLE_PRICES.prices,
        sticker: costs.cost_of_attendance,
        outOfStateExtra: Math.max(0, (costs.tuition_out_of_state ?? 0) - (costs.tuition_in_state ?? 0)),
      }
    : SAMPLE_PRICES;
  const low = pricing.prices["0-30k"] ?? 0;
  const high = (pricing.prices["110k+"] ?? 0) + pricing.outOfStateExtra;
  const nearest = (value: number) => money(Math.round(value / 1000) * 1000);

  return (
    <>
      <section className="wrap grid gap-x-16 gap-y-12 pb-14 pt-8 md:pt-14 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)] lg:pb-20">
        <div>
          <h1 className="text-3xl sm:text-4xl xl:text-5xl">
            At Ohio State, one family pays <span className="mark">{nearest(low)}</span> a year. Another pays {nearest(high)}.
          </h1>
          <p className="mt-4 max-w-[34rem] text-lg text-ink-soft md:mt-6">
            See what yours would pay at {schoolCount ? count(schoolCount) : "more than 1,500"}{" "}
            <span className="whitespace-nowrap">four-year</span> colleges, whether you can
            get in, and what graduates in your major earn.
          </p>
          <SchoolSearch size="lg" placeholder="A college, or what you want" className="mt-6 max-w-[36rem] md:mt-8" />
          <p className="mt-4 text-sm text-ink-soft" id="examples">Or try a phrase:</p>
          <ul aria-labelledby="examples" className="mt-0.5 flex max-w-[36rem] flex-wrap gap-x-5">
            {EXAMPLE_QUERIES.map((query) => (
              <li key={query}>
                <Link href={`/explore?q=${encodeURIComponent(query)}`} className="link inline-block py-2 text-sm font-medium">{query}</Link>
              </li>
            ))}
          </ul>
          <div className="mt-5 flex max-w-[36rem] flex-wrap items-center gap-x-5 gap-y-2 border-t border-rule pt-5">
            <LinkButton href="/start">Answer a few questions</LinkButton>
            <p className="text-sm text-ink-soft">
              and see every college ranked for you.
              <span className="block">No account needed.</span>
            </p>
          </div>
        </div>
        <PriceExplorer name="Ohio State" homeState="Ohio" {...pricing} source={live ? ohioState?.reporting_years.cost : undefined} />
      </section>

      {rows.length > 0 && (
        <Question
          title="Can I get in?"
          body={
            <>
              Each college is a <Term k="bands">reach, a target, or likely</Term> for you, based on its published admit rate and
              where your score falls. We don’t show a percentage chance, because public data can’t support one.
            </>
          }
        >
          <AdmissionExplorer rows={rows} scores={SCORES} />
        </Question>
      )}

      {ohioState && <MajorPay school={ohioState} />}

      {ranked.length > 0 && (
        <Question
          title="Which one fits me?"
          body={
            <>
              Tell us what matters and every college gets a <Term k="fit">fit score</Term>. Each bar is one thing you care about.
              Wider means it matters more to you. Taller means the college does better on it.
            </>
          }
        >
          <FitExample schools={ranked} />
        </Question>
      )}

      <Question
        title="Is this a good offer?"
        body="Award letters add grants and loans together and call the total aid. We pull them apart, so you can compare what each college really costs."
      >
        <ExampleLetter />
      </Question>

      <section className="border-t border-rule bg-wash">
        <div className="wrap grid gap-x-16 gap-y-6 py-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <h2>Where the numbers come from</h2>
          <div className="max-w-[42rem] space-y-4">
            <p>
              Every figure is published by the US Department of Education, in the College Scorecard and IPEDS. They describe
              students who came before you, and some are a few years old. When a college hasn’t published something, we say so.
            </p>
            <p>
              This is not an admissions prediction or a quote. Before you decide, run the price calculator on the college’s own
              site. <Link className="link" href="/methodology">See how every score is worked out</Link>.
            </p>
          </div>
        </div>
      </section>
    </>
  );
}

/** A question the student has on the left, and the product answering it on the right. */
function Question({ title, body, children }: { title: string; body: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-rule">
      <div className="wrap grid gap-x-16 gap-y-8 py-12 md:py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div>
          <h2>{title}</h2>
          <p className="mt-3 max-w-[34rem] text-ink-soft">{body}</p>
        </div>
        <div className="min-w-0">{children}</div>
      </div>
    </section>
  );
}

function MajorPay({ school }: { school: SchoolProfile }) {
  const programs = school.programs.flatMap((program) => {
    const label = EXAMPLE_MAJORS[program.cip4.replace(".", "")];
    return label && program.earnings && program.earnings_national
      ? [{ label, earnings: program.earnings, national: program.earnings_national }]
      : [];
  });
  if (programs.length < 3) return null;
  const scale = Math.max(...programs.flatMap((program) => [program.earnings, program.national]));
  return (
    <Question
      title="Does it pay off for what I want to study?"
      body="Two graduates of the same college can earn very different amounts. Compare a major across colleges, and against the same major nationwide."
    >
      <table className="w-full text-left">
        <caption className="mb-3 text-left text-sm font-semibold">Ohio State graduates, four years after finishing</caption>
        <thead className="border-t border-ink text-xs text-ink-soft">
          <tr>
            <th scope="col" className="w-[8.5rem] py-2 font-normal">Major</th>
            <th scope="col" className="py-2 font-normal">
              <span className="sr-only">National median. </span>
              <span aria-hidden className="inline-flex items-center gap-1.5"><i className="h-3.5 w-[3px] bg-ink" />same major nationwide</span>
            </th>
            <th scope="col" className="py-2 text-right font-normal">Median pay</th>
          </tr>
        </thead>
        <tbody>
          {programs.map(({ label, earnings, national }) => (
            <tr key={label} className="border-t border-rule">
              <th scope="row" className="py-2.5 pr-3 font-semibold sm:whitespace-nowrap">{label}</th>
              <td className="w-full">
                <span className="sr-only">{money(national)}</span>
                <span aria-hidden className="relative block h-3.5">
                  <span className="absolute inset-y-[2px] left-0 rounded-sm bg-line" style={{ width: `${(earnings / scale) * 100}%` }} />
                  <span className="absolute inset-y-[-3px] w-[3px] -translate-x-full bg-ink ring-1 ring-paper" style={{ left: `${(national / scale) * 100}%` }} />
                </span>
              </td>
              <td className="pl-4 text-right font-display text-lg font-bold">{money(earnings)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-ink-soft">
        Before tax.{school.reporting_years.programs && ` Source: ${school.reporting_years.programs}.`}{" "}
        <Link className="link inline-block" href={schoolHref(school)}>All of Ohio State’s numbers</Link>
      </p>
    </Question>
  );
}

function FitExample({ schools }: { schools: (SchoolCard & { fit: Fit })[] }) {
  return (
    <div>
      <p className="text-sm font-semibold">
        For an Ohio student who wants to study nursing, scored 26 on the ACT, and cares most about cost
      </p>
      <ul className="mt-4 border-t border-ink">
        {schools.map((school) => (
          <li key={school.school_id} className="grid items-center gap-x-6 gap-y-3 border-b border-rule py-5 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0">
              <Link href={schoolHref(school)} className="font-semibold underline-offset-4 hover:underline">{school.name}</Link>
              {school.fit.reasons[0] && <p className="mt-0.5 text-sm text-ink-soft">{school.fit.reasons[0].text}</p>}
            </div>
            <FitMark fit={school.fit} size="md" className="max-sm:row-start-1" />
          </li>
        ))}
      </ul>
      <LinkButton href="/start" variant="primary" className="mt-6">Find your fit</LinkButton>
    </div>
  );
}

const LETTER = {
  cost_of_attendance: 41_000, grants: 13_000, work_study: null, federal_loans: 5_500, parent_loans: 12_500,
  private_loans: null, renewable_years: 4,
};

/** The same arithmetic as the Offers page, on a made-up letter that says it is made up. */
function ExampleLetter() {
  const { net_cost, loans } = summarizeOffer(LETTER);
  const total = LETTER.grants + (loans ?? 0);
  const parts = [
    { label: "Grants", note: "yours to keep", amount: LETTER.grants, bar: "bg-ink" },
    { label: "Loans", note: "paid back, with interest", amount: loans ?? 0, bar: "hatch border border-line" },
  ];
  return (
    <figure>
      <figcaption className="text-sm text-ink-soft">
        An example letter, not a real college. It says <strong className="font-semibold text-ink">{money(total)} in aid</strong> toward
        a {money(LETTER.cost_of_attendance)} year.
      </figcaption>
      <div className="mt-5 flex gap-1">
        {parts.map(({ label, note, amount, bar }) => (
          <div key={label} className="min-w-0" style={{ flex: amount }}>
            <span aria-hidden className={`block h-8 rounded-sm ${bar}`} />
            <p className="mt-2 font-semibold">{label} <span className="whitespace-nowrap font-display tabular-nums">{money(amount)}</span></p>
            <p className="text-sm text-ink-soft">{note}</p>
          </div>
        ))}
      </div>
      <p className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-ink pt-4">
        <span>A year here still costs the family <strong className="font-display text-xl tabular-nums">{money(net_cost)}</strong>, now or later.</span>
        <LinkButton href="/offers">Compare your offers</LinkButton>
      </p>
    </figure>
  );
}

async function loadExamples() {
  // Short, so a stuck API shows the fallback instead of a blank page.
  const signal = AbortSignal.timeout(4000);
  const orNull = <T,>(promise: Promise<T>) => promise.catch(() => null);
  const [meta, profiles, fits, ...results] = await Promise.all([
    orNull(getMeta(signal)),
    Promise.all(EXAMPLE_LIST.map((id) => orNull(getSchool(id, signal)))),
    orNull(searchSchools({ filters: { school_ids: EXAMPLE_LIST }, student: EXAMPLE_STUDENT }, { signal, shared: true })),
    ...SCORES.map((score) =>
      orNull(
        searchSchools(
          { filters: { school_ids: EXAMPLE_LIST }, student: { act: Number(score), home_state: "OH" } },
          { signal, shared: true },
        ),
      ),
    ),
  ]);

  const bandsFor = (id: number) => {
    const bands: Record<string, Band> = {};
    results.forEach((result, index) => {
      const card = result?.results.find((school) => school.school_id === id);
      if (card) bands[SCORES[index]] = card.chance.band;
    });
    return bands;
  };
  const known = profiles.filter((profile) => profile !== null);
  const rows: AdmissionRow[] = results.every(Boolean)
    ? known.map(({ school_id, slug, name, admissions }) => ({
        school_id, slug, name, admission_rate: admissions.admission_rate, act: admissions.act, bands: bandsFor(school_id),
      }))
    : [];
  const ranked = (fits?.results ?? []).filter((school): school is SchoolCard & { fit: Fit } => school.fit !== null);
  return {
    rows, ranked, schoolCount: meta?.school_count ?? null,
    ohioState: known.find((profile) => profile.school_id === OHIO_STATE) ?? null,
  };
}
