import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import type { ReactNode } from "react";

import { CompareButton, SaveButton } from "@/components/list-actions";
import { Admission } from "@/components/school/admission";
import { DATA_LABEL, describeSchool, firstYear, headlineFacts, outOfTen, PLACE } from "@/components/school/describe";
import { RateRow, Section, TickKey } from "@/components/school/parts";
import { PersonalProvider, Summary } from "@/components/school/personal";
import { Price } from "@/components/school/price";
import { Programs } from "@/components/school/programs";
import { SectionNav } from "@/components/school/section-nav";
import { Similar } from "@/components/school/similar";
import { Stat } from "@/components/ui/data";
import { Term } from "@/components/ui/term";
import { ApiError, getMeta, getSchool, getSimilarSchools, searchSchools } from "@/lib/api";
import { count, money, percent, schoolHref, schoolIdFromParam, STATE_NAME, UNKNOWN } from "@/lib/format";
import type { SchoolProfile } from "@/types/api";

/*
 * One cached page per college, the same for everyone: built on the first visit, refreshed hourly, and
 * readable without JavaScript. PersonalProvider adds the student's own numbers in the browser.
 */
export const revalidate = 3600;
// None at build time, so building the app never needs the API.
export const generateStaticParams = () => [];

type Props = { params: Promise<{ id: string }> };

async function load(id: number | null) {
  if (id === null) notFound();
  return getSchool(id).catch((error) => {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const school = await load(schoolIdFromParam((await params).id));
  const facts = headlineFacts(school).map(({ value, label }) => `${value} ${label}`).join("; ");
  const title = `${school.name}: price, admission, and pay`;
  const description = `${school.name} in ${school.city}, ${STATE_NAME[school.state]}. ${facts}${facts && ". "}See what your family would pay and what each major earns.`;
  const url = schoolHref(school);
  return { title, description, alternates: { canonical: url }, openGraph: { title, description, url, type: "website" } };
}

const SECTIONS = [
  { id: "price", label: "Price" },
  { id: "admission", label: "Getting in" },
  { id: "programs", label: "Majors and pay" },
  { id: "finishing", label: "Finishing" },
  { id: "students", label: "Students" },
  { id: "campus", label: "Campus" },
  { id: "similar", label: "Similar colleges" },
];

export default async function SchoolPage({ params }: Props) {
  const param = (await params).id;
  const school = await load(schoolIdFromParam(param));
  // An old slug, a typo, or a bare id all end up at one address.
  if (`/schools/${param}` !== schoolHref(school)) permanentRedirect(schoolHref(school));

  const id = school.school_id;
  const orNull = <T,>(promise: Promise<T>) => promise.catch(() => null);
  const [meta, similar, general] = await Promise.all([
    orNull(getMeta()),
    orNull(getSimilarSchools(id, "overall", 5)),
    orNull(searchSchools({ filters: { school_ids: [id] } }, { shared: true })),
  ]);
  const { admissions, costs, outcomes, students, campus, national, reporting_years: years } = school;
  const mix = womenAndMen(students.women_share);
  const majors = Object.fromEntries((meta?.majors ?? []).map(({ slug, label }) => [slug, label]));
  const offered = Object.fromEntries(school.programs.flatMap(({ major }) => (major && majors[major] ? [[major, majors[major]]] : [])));

  return (
    <PersonalProvider schoolId={id}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredData(school) }} />
      <div className="wrap grid gap-x-16 gap-y-8 pb-10 pt-8 md:pb-14 md:pt-12 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div>
          <h1>{school.name}</h1>
          <p className="mt-2 text-ink-soft">{school.city}, {STATE_NAME[school.state]}</p>
          <p className="mt-4 max-w-[34rem] text-lg">{describeSchool(school)}</p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <SaveButton school={school} size="md" />
            <CompareButton school={school} size="md" />
            {school.website && (
              <a href={school.website} target="_blank" rel="noopener noreferrer" className="link inline-flex min-h-touch items-center gap-1.5 px-1 font-semibold">
                Its website<ExternalLink aria-hidden className="size-4" /><span className="sr-only"> (opens a new tab)</span>
              </a>
            )}
          </div>
        </div>
        <Summary school={{ state: school.state, control: school.control, national, admissions, costs, outcomes }} />
      </div>

      <SectionNav sections={SECTIONS} />

      <Section
        id="price"
        title="What would you pay?"
        body={<p>Families pay different prices for the same college. These are <Term k="net_price">net prices</Term>: what is left after grants and scholarships, for students who got federal aid.</p>}
        source={source(years.cost)}
      >
        <Price costs={costs} control={school.control} state={school.state} national={national} grantYear={firstYear(years.average_grant)} />
      </Section>

      <Section
        id="admission"
        title="Could you get in?"
        body={<p>Colleges look at far more than a score, and no public data covers grades or essays. So we say <Term k="bands">reach, target, or likely</Term> and not a percentage.</p>}
        source={source(years.admissions && `${years.admissions}. Scores: ${years.test_scores}`)}
      >
        <Admission admissions={admissions} national={national} general={general?.results[0]?.chance ?? null} />
      </Section>

      <Section
        id="programs"
        title="What do people study, and what do they earn?"
        body={
          <>
            <p>Pay is what the middle graduate of a bachelor’s program earned four years after finishing, before tax.</p>
            <p>It counts only graduates who received federal aid and were working. Programs with few of them aren’t published.</p>
          </>
        }
        source={source(years.programs)}
      >
        <Stat
          label="Everyone who started here, ten years on"
          value={money(outcomes.median_earnings)}
          context={`National median ${money(national.median_earnings)}. ${firstYear(years.earnings)} data. Counts students who received federal aid, including those who left without a degree.`}
          className="mb-8 max-w-md"
        />
        <Programs programs={school.programs} majors={offered} />
      </Section>

      <Section
        id="finishing"
        title="Do students finish?"
        body={
          <>
            <p>Leaving early can mean debt without the degree to pay it off.</p>
            <p>These follow full-time students who started college here. Someone who transferred and finished elsewhere counts as not finishing.</p>
          </>
        }
        source={source(years.completion)}
      >
        {outcomes.graduation_rate !== null && (
          <p className="mb-5 text-lg">{sentence(outOfTen(outcomes.graduation_rate))} students who start here earn a degree here.</p>
        )}
        <p className="flex justify-between pb-2 text-xs text-ink-soft"><TickKey>national median</TickKey></p>
        <ul className="border-t border-ink">
          <RateRow label="Finish within six years" note="The rate most colleges quote" rate={outcomes.graduation_rate} national={national.graduation_rate} />
          <RateRow label="Finish within four years" note="Extra years cost extra tuition" rate={outcomes.graduation_rate_4yr} national={national.graduation_rate_4yr} />
          <RateRow label="Come back for year two" note="First-years who return the next fall" rate={outcomes.retention_rate} national={national.retention_rate} />
        </ul>
      </Section>

      <Section id="students" title="Who goes here?" source={source(years.students)}>
        <div className="grid grid-cols-2 gap-x-8 gap-y-6">
          <Stat label="Undergraduates" value={count(students.undergraduates)} context={students.size && { small: "A small college: under 3,000", medium: "A mid-sized college: 3,000 to 10,000", large: "A large college: over 10,000" }[students.size]} />
          <Stat label="Women and men" value={mix.value} context={mix.context} />
          <Stat label="First in their family at college" value={percent(students.first_generation_share)} context="Neither parent went to college" />
          <Stat label={<>Get a <Term k="pell">Pell Grant</Term></>} value={percent(costs.pell_share)} context="A sign of how many students come from lower-income families" />
        </div>
        <Ethnicity shares={students.race_ethnicity} />
        <Focus campus={campus} />
      </Section>

      <Section id="campus" title="What is campus like?" source={source(years.student_faculty_ratio && `Students per professor: ${years.student_faculty_ratio}. Housing: ${years.housing}. Sports: ${years.athletics}`)}>
        <dl className="border-t border-ink">
          <Fact label="Setting">{school.setting ? sentence(PLACE[school.setting]) : UNKNOWN}<Note>{school.city}, {STATE_NAME[school.state]}</Note></Fact>
          <Fact label="Housing">{campus.housing === null ? UNKNOWN : campus.housing ? "Has on-campus housing" : "No on-campus housing"}{campus.housing === false && <Note>Students live at home or rent nearby</Note>}</Fact>
          <Fact label="Students per professor">
            {campus.student_faculty_ratio === null ? UNKNOWN : count(campus.student_faculty_ratio)}
            <Note>National median {count(national.student_faculty_ratio)}. Lower usually means smaller classes.</Note>
          </Fact>
          <Fact label="Sports">{campus.athletics_division ? DIVISION[campus.athletics_division] ?? campus.athletics_division : UNKNOWN}</Fact>
          <Fact label="Research">
            {campus.research_level ? { very_high: "Very high research activity", high: "High research activity" }[campus.research_level] : "Not a major research university"}
            <Note>{campus.research_level ? "Professors run large research programs, and some take on undergraduates" : "The focus is more likely to be on teaching"}</Note>
          </Fact>
        </dl>
      </Section>

      <Section
        id="similar"
        title="Similar colleges"
        body={<p>Matched on size, how hard it is to get in, price, results, setting, and what people study. Average prices at public colleges are for residents of that state.</p>}
      >
        <Similar schoolId={id} initial={similar?.results ?? null} />
      </Section>

      <div className="border-t border-rule">
        <div className="wrap pt-6">
          <details className="max-w-[46rem] text-sm">
            <summary className="inline-block min-h-touch py-3 font-semibold">Where each number comes from, and its year</summary>
            <dl className="border-t border-rule">
              {Object.entries(DATA_LABEL).filter(([key]) => years[key]).map(([key, label]) => (
                <div key={key} className="grid gap-x-4 border-b border-rule py-2 sm:grid-cols-[12rem_1fr]">
                  <dt className="font-medium">{label}</dt><dd className="text-ink-soft">{years[key]}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-ink-soft">
              Published by the US Department of Education. <Link className="link" href="/methodology">How we use it</Link>.
            </p>
          </details>
        </div>
      </div>
    </PersonalProvider>
  );
}

const sentence = (text: string) => text[0].toUpperCase() + text.slice(1);
const source = (text?: string) => text && `Source: ${text}.`;

function womenAndMen(share: number | null) {
  if (share === null) return { value: null };
  const women = Math.round(share * 100);
  if (women === 0 || women === 100) return { value: women ? "All women" : "All men" };
  return { value: `${women}% women`, context: `${100 - women}% men` };
}

const DIVISION: Record<string, string> = {
  D1: "NCAA Division I", D2: "NCAA Division II", D3: "NCAA Division III", NAIA: "NAIA, a league of mostly smaller colleges",
};

const ETHNICITY: Record<string, string> = {
  white: "White", black: "Black", hispanic: "Hispanic", asian: "Asian", two_or_more: "Two or more races",
  international: "International students", american_indian: "American Indian or Alaska Native",
  pacific_islander: "Native Hawaiian or Pacific Islander", unknown: "Not reported",
};

function Ethnicity({ shares }: { shares: Record<string, number> }) {
  // Largest first, with students whose answer is missing at the end.
  const rows = Object.entries(shares).filter(([, share]) => share > 0)
    .sort(([a, x], [b, y]) => Number(a === "unknown") - Number(b === "unknown") || y - x);
  if (!rows.length) return null;
  return (
    <div className="mt-10">
      <h3>Race and ethnicity</h3>
      <p className="mt-1 text-sm text-ink-soft">As students reported it. The government counts international students as a group of their own.</p>
      <ul className="mt-3 border-t border-ink">
        {rows.map(([key, share]) => (
          <li key={key} className="grid min-h-[40px] grid-cols-[minmax(0,1fr)_3.5rem] items-center gap-x-4 border-b border-rule py-1.5 text-sm sm:grid-cols-[15rem_minmax(0,1fr)_3.5rem]">
            <span>{ETHNICITY[key] ?? key}</span>
            <span aria-hidden className="order-last col-span-2 h-[5px] sm:order-none sm:col-span-1"><span className="block h-full rounded-r-sm bg-line" style={{ width: `${share * 100}%` }} /></span>
            <span className="text-right font-semibold tabular-nums">{share < 0.001 ? "<0.1%" : percent(share)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Focus({ campus }: { campus: SchoolProfile["campus"] }) {
  const lines: ReactNode[] = [
    campus.focus.includes("hbcu") && <Term key="hbcu" k="hbcu">Historically Black college or university</Term>,
    campus.focus.includes("tribal") && "Tribal college",
    campus.focus.includes("womens") && "Women’s college",
    campus.focus.includes("hispanic_serving") && "25% or more Hispanic students",
    campus.religious_affiliation && `Religious affiliation: ${campus.religious_affiliation}`,
  ].filter(Boolean);
  if (!lines.length) return null;
  return (
    <div className="mt-10">
      <h3>Its community</h3>
      <ul className="mt-2 list-disc space-y-1 pl-5">{lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
    </div>
  );
}

const Note = ({ children }: { children: ReactNode }) => <span className="block text-sm font-normal text-ink-soft">{children}</span>;

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-8 border-b border-rule py-4 sm:grid-cols-[13rem_1fr]">
      <dt className="text-sm text-ink-soft sm:pt-0.5">{label}</dt>
      <dd className="font-semibold">{children}</dd>
    </div>
  );
}

/** For search engines: https://schema.org/CollegeOrUniversity */
function structuredData({ name, nicknames, website, city, state, latitude, longitude }: SchoolProfile) {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "CollegeOrUniversity",
    name,
    alternateName: nicknames.length ? nicknames : undefined,
    url: website ?? undefined,
    address: { "@type": "PostalAddress", addressLocality: city, addressRegion: state, addressCountry: "US" },
    geo: latitude === null || longitude === null ? undefined : { "@type": "GeoCoordinates", latitude, longitude },
  }).replace(/</g, "\\u003c");
}
