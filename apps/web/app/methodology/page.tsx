import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";

import { DATA_LABEL } from "@/components/school/describe";
import { Section } from "@/components/school/parts";
import { SectionNav } from "@/components/school/section-nav";
import { BandBadge } from "@/components/ui/data";
import { Term } from "@/components/ui/term";
import { getMeta, getSchool, searchSchools } from "@/lib/api";
import { CATEGORY_LABEL, count, day, money, percent, schoolHref } from "@/lib/format";
import type { SchoolCard, SchoolProfile, StudentProfile } from "@/types/api";

export const metadata: Metadata = {
  title: "How it works",
  description: "How College Explorer estimates your price, decides reach, target, or likely, and works out a fit score, with one real college worked through step by step.",
  alternates: { canonical: "/methodology" },
};

/**
 * The version of the scoring rules this page describes. tests/about.spec.ts compares it with the API,
 * so changing the rules fails a test until someone has read this page again.
 */
const DESCRIBES = "v2.1";

const OHIO_STATE = 204796;
// Said in words in the worked example, so keep the two in step.
const EXAMPLE: StudentProfile = {
  major: "nursing", home_state: "OH", income: "48-75k", act: 26,
  weights: { cost: 4, academics: 2, outcomes: 3, admissions: 2, location: 1, campus: 1 },
};

const SECTIONS = [
  { id: "price", label: "Your price" },
  { id: "bands", label: "Reach, target, likely" },
  { id: "fit", label: "Fit score" },
  { id: "example", label: "Worked example" },
  { id: "data", label: "The data" },
  { id: "limits", label: "What it can’t tell you" },
];

export default async function MethodologyPage() {
  // Per request from cached API data, so a build never needs the API.
  await connection();
  const signal = AbortSignal.timeout(4000);
  const orNull = <T,>(promise: Promise<T>) => promise.catch(() => null);
  const [meta, school, result] = await Promise.all([
    orNull(getMeta(signal)),
    orNull(getSchool(OHIO_STATE, signal)),
    orNull(searchSchools({ filters: { school_ids: [OHIO_STATE] }, student: EXAMPLE }, { signal, shared: true })),
  ]);
  const card = result?.results[0];
  const sections = school && card ? SECTIONS : SECTIONS.filter(({ id }) => id !== "example");

  return (
    <>
      <div className="wrap pb-10 pt-8 md:pb-14 md:pt-12">
        <h1>How it works</h1>
        <p className="mt-4 max-w-[42rem] text-lg text-ink-soft">
          Every number here comes from the US Department of Education, and every score is arithmetic on those numbers. The same
          answers always give the same result. Colleges can’t pay to rank higher, and no AI is involved.
        </p>
      </div>
      <SectionNav sections={sections} />

      <Section id="price" title="How we estimate your price" body={<p>The aim is what a year would cost a family like yours, not the average family.</p>}>
        <ol className="list-decimal space-y-4 pl-5 marker:font-semibold">
          <li>
            <Strong>Start with your income.</Strong> Colleges report the average <Term k="net_price">net price</Term> for five income
            ranges, for students who got federal aid. We use yours. If a college doesn’t publish it, we use its overall average and say so.
          </li>
          <li>
            <Strong>Add out-of-state tuition.</Strong> Public colleges publish these prices for residents of their own state only. If you live
            somewhere else, we add the difference between out-of-state and in-state tuition. Until you tell us your state, a public college’s
            price is the in-state one, and we say so.
          </li>
          <li>
            <Strong>Leave it blank when it can’t be known.</Strong> If a public college doesn’t publish the tuition difference, you see “Not
            published” and never a resident’s price.
          </li>
        </ol>
        <h3 className="mt-8">When the estimate is wrong</h3>
        <ul className="mt-2 list-disc space-y-2 pl-5">
          <li>It is an average for a whole income range, so your own price can be well above or below it.</li>
          <li>It leaves out what it can’t see: scholarships for grades, a brother or sister in college, savings, a home.</li>
          <li>Some states have deals with their neighbors that cut out-of-state tuition. The data doesn’t include them.</li>
          <li>Published prices are a year or more old by the time you read them.</li>
          <li>At a few colleges the top income range is reported below the average, from a handful of families. There we use the average.</li>
        </ul>
        <p className="mt-6">Every college’s page links to that college’s own price calculator. Use it before you decide anything.</p>
      </Section>

      <Section id="bands" title="How we decide reach, target, or likely" body={<p>Two steps: how many applicants the college admits, then how your SAT or ACT compares with its students’.</p>}>
        <Table caption="First, the admit rate" head={["It admits", "You start at"]} numeric>
          <Row numeric cells={["60% or more, or nearly everyone", <BandBadge key="b" band="likely" />]} />
          <Row numeric cells={["25% to 60%", <BandBadge key="b" band="target" />]} />
          <Row numeric cells={["Under 25%", <BandBadge key="b" band="reach" />]} />
        </Table>
        <Table className="mt-10" caption="Then, your score against the middle half of its students" head={["Your score", "What changes"]} numeric>
          <Row numeric cells={["Above the range", "One step easier"]} />
          <Row numeric cells={["Inside the range", "No change"]} />
          <Row numeric cells={["Below the range", "One step harder"]} />
          <Row numeric cells={["Below it by more than 100 SAT or 3 ACT points", "Two steps harder"]} />
        </Table>
        <ul className="mt-6 list-disc space-y-2 pl-5">
          <li>A college that admits under 15% is a reach for everyone, whatever their scores.</li>
          <li>A college that admits under 40% is never “likely”, even with top scores. It turns down most people who apply.</li>
          <li>A college that admits 80% or more is never a reach.</li>
          <li>Where scores are optional, a low one makes it one step harder at most, because you can apply without it.</li>
          <li>If you took both tests, we use whichever looks better, as you would when applying.</li>
          <li>If a college ignores test scores, or doesn’t publish its range, only the admit rate counts.</li>
          <li>We don’t ask for your GPA. No public data says what GPAs a college admits, so asking would only look like we used it.</li>
        </ul>
      </Section>

      <Section
        id="fit"
        title="How the fit score works"
        body={
          <>
            <p>Each college gets up to six scores from 0 to 100. Your fit is their average, and the things you said matter most count most.</p>
            <p>It says how well a college matches your answers. It doesn’t say how good the college is.</p>
          </>
        }
      >
        <Table caption="The six categories" head={["Category", "What goes into it"]}>
          <Row cells={[CATEGORY_LABEL.cost, "Your estimated price, against your budget or against other colleges if you gave none. Also the price against the share of students who graduate, so a cheap college that few finish doesn’t win on price."]} />
          <Row cells={[CATEGORY_LABEL.academics, "How many students graduate and come back for year two, students per professor, and how big your field is there. If you’re undecided, how many majors it teaches."]} />
          <Row cells={[CATEGORY_LABEL.outcomes, "What graduates in your major earn, against the same major nationwide, and what all its students earn."]} />
          <Row cells={[CATEGORY_LABEL.admissions, "Whether it is a reach, target, or likely for you, against the kind of list you asked for."]} />
          <Row cells={[CATEGORY_LABEL.location, "The regions and distance you chose, or how close it is to home."]} />
          <Row cells={[CATEGORY_LABEL.campus, "Setting, size, public or private, housing, sports, and research. Only what you asked for."]} />
        </Table>
        <p className="mt-6">
          Numbers such as graduation, pay, and price become a standing among all the colleges here: 80 means it does better than 80%
          of them. Location and campus are left out if you gave no answers for them. When a college hasn’t published something, that
          part counts as 50, the middle, so a gap can cost it a lead but never puts it behind. The “Why” button next to a score says
          when that has happened.
        </p>
        <Table className="mt-10" caption="Some things no strength elsewhere makes up for, so they cut the whole score" head={["If the college", "Score is cut by"]} numeric>
          <Row numeric cells={["Shows no degree in your major in federal data", "50%"]} />
          <Row numeric cells={["Costs more than one and a half times your budget", "25%"]} />
          <Row numeric cells={["Is outside the regions you chose, or more than one and a half times your distance limit away", "25%"]} />
          <Row numeric cells={["Is a reach and your scores are below its range, or they are far below it and it admits under 80%", "25%"]} />
          <Row numeric cells={["Mostly serves students who live at home, and you would live too far away", "25%"]} />
          <Row numeric cells={["Teaches fewer than 8 of our majors, and you’re undecided", "25%"]} />
          <Row numeric cells={["Shows only a broader degree that may include your major", "15%"]} />
          <Row numeric cells={["Admits under 15% of applicants", "15%"]} />
          <Row numeric cells={["Graduates under 40% of its students within six years", "15%"]} />
          <Row numeric cells={["Is in the opposite setting to the one you asked for", "15%"]} />
          <Row numeric cells={["Publishes only the price for members of its church (Latter-day Saints colleges)", "15%"]} />
          <Row numeric cells={["Is over 500 miles from home, and you set no region or distance", "10%"]} />
        </Table>
        <p className="mt-6">
          The two cuts about admission don’t apply if you asked for an ambitious list. The ones about price, distance, and setting don’t
          apply if you said that category doesn’t matter. These sizes are our judgment. The exact formulas are in the{" "}
          <a className="link" href="https://github.com/codysj/College-Explorer/blob/main/docs/scoring-methodology.md">source code’s documentation</a>.
        </p>
        <p className="mt-4 text-sm text-ink-soft">This page describes version <span data-testid="describes">{DESCRIBES}</span> of the rules.</p>
      </Section>

      {school && card && <WorkedExample school={school} card={card} />}

      <Section
        id="data"
        title="Where the data comes from"
        body={
          <p>
            The <a className="link" href="https://collegescorecard.ed.gov/">College Scorecard</a>, IPEDS, and Equity in Athletics, all
            published by the US Department of Education.
          </p>
        }
      >
        <p>
          {meta ? `We cover ${count(meta.school_count)} colleges and ${count(meta.program_count)} bachelor’s programs: ` : "We cover "}
          every public or nonprofit US college that mainly awards bachelor’s degrees, has a campus, and enrolls at least 200
          undergraduates. Community colleges, for-profit colleges, and online-only colleges aren’t included.
        </p>
        {meta && (
          <>
            <Table className="mt-8" caption="What each number describes, and its year" head={["Number", "Source"]}>
              {Object.entries(DATA_LABEL).filter(([key]) => meta.reporting_years[key]).map(([key, label]) => <Row key={key} cells={[label, meta.reporting_years[key]]} />)}
            </Table>
            <p className="mt-3 text-xs text-ink-soft">Data release {meta.data_version}, loaded {day(meta.refreshed_at)}.</p>
          </>
        )}
      </Section>

      <Section id="limits" title="What it can’t tell you">
        <ul className="divide-y divide-rule border-y border-rule">
          <Limit title="Whether you’ll get in">Essays, grades, the classes you took, and what a college needs that year aren’t in any public data. Reach, target, and likely describe past applicants. They aren’t predictions about you.</Limit>
          <Limit title="What you would earn">Pay figures cover past graduates who received federal aid, and miss everyone else. They don’t adjust for how expensive an area is to live in. Small programs often have no figure.</Limit>
          <Limit title="This year’s price">Prices lag by a year or more, and most colleges raise them. The college’s own calculator and your award letter are the real numbers.</Limit>
          <Limit title="How high its scores really are">Where scores are optional, students with higher ones are more likely to send them. That pushes the published range up.</Limit>
          <Limit title="Whether you’d be happy there">Nothing here measures teaching, friends, or how a place feels. Visit if you can, and talk to students.</Limit>
        </ul>
        <p className="mt-6">Found something wrong? <a className="link" href="https://github.com/codysj/College-Explorer/issues">Tell us</a>, with the college’s name.</p>
      </Section>
    </>
  );
}

/** Real numbers from the API, so the example can never drift from what the site shows. */
function WorkedExample({ school, card }: { school: SchoolProfile; card: SchoolCard }) {
  const { costs, admissions } = school;
  const { fit, cost, chance } = card;
  if (!fit || cost.amount === null || costs.tuition_out_of_state === null || costs.tuition_in_state === null || !admissions.act) return null;
  const difference = costs.tuition_out_of_state - costs.tuition_in_state;
  const counted = fit.categories.filter(({ score, weight }) => score !== null && weight > 0);
  const total = counted.reduce((sum, { score, weight }) => sum + score! * weight, 0);
  return (
    <Section
      id="example"
      title="A worked example"
      body={<p>A student from Ohio wants to study nursing. The family earns between $48,000 and $75,000. The student scored 26 on the ACT, and cost matters most.</p>}
      source={<>These are live numbers for <Link className="link" href={schoolHref(school)}>{school.name}</Link>.</>}
    >
      <h3>Price</h3>
      <p className="mt-2">
        Families in that income range pay {money(cost.amount)} a year on average at {school.name}. The student lives in Ohio, so
        nothing is added: the estimate is <Strong>{money(cost.amount)}</Strong>. The same student living in Texas would pay{" "}
        {money(difference)} more in tuition, or {money(cost.amount + difference)}.
      </p>
      <h3 className="mt-8">Chances</h3>
      <p className="mt-2">
        It admits {percent(admissions.admission_rate)} of applicants. The middle half of its students scored {admissions.act.low} to{" "}
        {admissions.act.high} on the ACT, and this student has a 26. Together that makes it: <BandBadge band={chance.band} />
      </p>
      <Table className="mt-8" caption="Fit" head={["Category", "Score", "Share", "Adds"]} numeric>
        {counted.map(({ category, score, weight }) => (
          <Row key={category} numeric cells={[CATEGORY_LABEL[category], Math.round(score!), percent(weight), (score! * weight).toFixed(1)]} />
        ))}
        <Row numeric strong cells={["Total", "", "", total.toFixed(1)]} />
      </Table>
      <p className="mt-4">
        {Math.round(total) === fit.score
          ? <>Rounded, that is a fit of <strong className="font-display text-xl font-bold text-pen">{fit.score}</strong>. Campus isn’t counted, because this student didn’t ask for anything there.</>
          : <>After the cuts described above, that is a fit of <strong className="font-display text-xl font-bold text-pen">{fit.score}</strong>.</>}
      </p>
    </Section>
  );
}

const Strong = ({ children }: { children: ReactNode }) => <strong className="font-semibold">{children}</strong>;

const Limit = ({ title, children }: { title: string; children: ReactNode }) => (
  <li className="py-4"><h3>{title}</h3><p className="mt-1 max-w-[42rem] text-ink-soft">{children}</p></li>
);

function Table({ caption, head, numeric, className, children }: { caption: string; head: string[]; numeric?: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <table className="w-full text-left">
        <caption className="mb-3 text-left font-semibold">{caption}</caption>
        <thead className="border-t border-ink text-xs text-ink-soft">
          <tr>{head.map((label, index) => <th key={label} scope="col" className={`py-2 font-normal ${numeric && index ? "pl-3 text-right" : "pr-4"}`}>{label}</th>)}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Row({ cells: [first, ...rest], numeric, strong }: { cells: ReactNode[]; numeric?: boolean; strong?: boolean }) {
  return (
    <tr className={strong ? "border-t border-ink font-semibold" : "border-t border-rule"}>
      <th scope="row" className={`py-3 pr-4 align-top ${numeric ? "font-medium" : "w-[7rem] font-medium sm:w-[13rem]"}`}>{first}</th>
      {rest.map((cell, index) => <td key={index} className={`py-3 align-top ${numeric ? "pl-3 text-right" : "text-ink-soft"}`}>{cell}</td>)}
    </tr>
  );
}
