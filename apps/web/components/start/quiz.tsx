"use client";

import { ArrowLeft, Check } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useReorderAnimation, useSearch } from "@/components/explore/hooks";
import { Button, LinkButton } from "@/components/ui/button";
import { ChipGroup, NumberInput, optionsFrom, SegmentedControl, Select } from "@/components/ui/form";
import { FitMark } from "@/components/ui/fit-mark";
import { Loading, Skeleton } from "@/components/ui/states";
import { Term } from "@/components/ui/term";
import { toast } from "@/components/ui/toast";
import { track } from "@/lib/api";
import {
  CONTROL_LABEL, count, INCOME_LABEL, money, REGIONS, SETTING_LABEL, SIZE_LABEL, STATE_NAME, STRATEGY_LABEL, WANT_LABEL,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { getWorkspace, setStudent, updateWorkspace, useHydrated, useWorkspaceValue } from "@/lib/workspace";
import type { Income, Major, Meta, SearchFilters, SearchResponse, StudentProfile } from "@/types/api";

import { MajorPicker } from "./major-picker";
import { answer, answersFor, DEFAULT_WEIGHTS, STEPS, type StepKey } from "./student";
import { WeightSliders } from "./weight-sliders";
import { ZipInput } from "./zip-input";

/*
 * /start          the overview of what has been answered, or the first question for a newcomer
 * ?step=money     one group of questions
 * &back=explore…  opened from there to change one thing, so finishing goes back there
 */

const COUNTED_KEY = "college-explorer:quiz-counted";

const isStep = (value: string | null): value is StepKey => STEPS.some(({ key }) => key === value);

/** Only places in this app that link here, so a crafted link cannot send anyone elsewhere. */
const safeBack = (value: string | null) =>
  value === "answers" ? "/start" : value && /^explore(\?|$)/.test(value) ? `/${value}` : null;

export function Quiz({ meta }: { meta: Meta | null }) {
  const params = useSearchParams();
  const hydrated = useHydrated();
  const student = useWorkspaceValue((ws) => ws.student);
  const step = params.get("step");
  const majorLabel = useCallback((slug: string) => meta?.majors.find((major) => major.slug === slug)?.label ?? slug.replaceAll("-", " "), [meta]);

  const starting = hydrated && !isStep(step) && student === null;
  useEffect(() => {
    // The first question gets its own address, so Back returns to it and not to the overview.
    if (starting) window.history.replaceState(null, "", "/start?step=major");
  }, [starting]);

  if (!hydrated || starting) {
    return (
      <Loading label="Loading your answers…" className="max-w-xl space-y-5">
        <Skeleton className="h-11 w-full" /><Skeleton className="h-10 w-4/5" /><Skeleton className="h-72 w-full" />
      </Loading>
    );
  }
  if (!isStep(step)) return <Overview student={student} majorLabel={majorLabel} />;
  return <Step step={step} back={params.get("back")} student={student} meta={meta} majorLabel={majorLabel} />;
}

/** Counts a finished set of questions once per browser, however often they are gone through again. */
function countOnce() {
  try {
    if (localStorage.getItem(COUNTED_KEY)) return;
    localStorage.setItem(COUNTED_KEY, "1");
  } catch {
    // Storage is blocked: count it, since there is no way to know.
  }
  track("quiz_completed");
}

/* ---------- One group of questions ---------- */

function Step({ step, back, student, meta, majorLabel }: {
  step: StepKey; back: string | null; student: StudentProfile | null; meta: Meta | null; majorLabel: (slug: string) => string;
}) {
  const router = useRouter();
  const index = STEPS.findIndex(({ key }) => key === step);
  const last = index === STEPS.length - 1;
  const returnTo = safeBack(back);
  const heading = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const answered = answersFor(step, student, majorLabel).length > 0;
  const hrefFor = (key: StepKey) => `/start?step=${key}${returnTo ? `&back=${encodeURIComponent(back!)}` : ""}`;

  // Start each group at its question, for eyes and for screen readers. Not on arrival.
  const arrived = useRef(step);
  useEffect(() => {
    if (arrived.current === step) return;
    arrived.current = step;
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }, [step]);

  function next() {
    const wrong = form.current?.querySelector<HTMLElement>("[data-invalid=true]");
    if (wrong) {
      // Enter submits without leaving the box, and leaving it is what shows the message.
      wrong.blur();
      return wrong.focus();
    }
    if (returnTo) return router.push(returnTo);
    if (!last) return window.history.pushState(null, "", hrefFor(STEPS[index + 1].key));
    // Saving the sliders, even untouched, is what marks the questions as finished.
    answer({ weights: { ...DEFAULT_WEIGHTS, ...getWorkspace().student?.weights } });
    countOnce();
    router.push("/explore");
  }

  const live = useLiveCount(step, student, majorLabel);

  return (
    <div className="grid items-start gap-x-16 lg:grid-cols-[minmax(0,36rem)_minmax(0,1fr)]">
      <form ref={form} noValidate onSubmit={(event) => { event.preventDefault(); next(); }}>
        <StepNav current={index} student={student} majorLabel={majorLabel} hrefFor={hrefFor} />
        <h1 ref={heading} tabIndex={-1} className="mt-6 text-2xl outline-none md:text-3xl">{STEPS[index].title}</h1>
        {index === 0 && !returnTo && (
          <p className="mt-2 text-ink-soft">Six short groups, about two minutes. Skip anything you like: it is left out of your score, not guessed.</p>
        )}
        {/* Room under whatever has focus, so the bar that stays at the bottom never covers it. */}
        <div className="mt-6 space-y-7 max-md:[@media(min-height:500px)]:[&_:is(a,button,input,select)]:scroll-mb-28">
          {step === "major" && <MajorStep majors={meta?.majors ?? []} student={student} />}
          {step === "home" && <HomeStep student={student} />}
          {step === "money" && <MoneyStep student={student} />}
          {step === "scores" && <ScoresStep student={student} />}
          {step === "campus" && <CampusStep student={student} />}
          {step === "priorities" && <PrioritiesStep student={student} hrefFor={hrefFor} />}
        </div>

        <div className="z-20 -mx-4 mt-8 border-t border-rule bg-paper px-4 py-3 max-md:[@media(min-height:500px)]:sticky max-md:[@media(min-height:500px)]:bottom-[calc(3.75rem+env(safe-area-inset-bottom))] sm:-mx-6 sm:px-6 md:mx-0 md:px-0 md:py-5">
          <p role="status" className="mb-2.5 min-h-5 text-sm md:mb-4">{live}</p>
          <div className="flex gap-3">
            {index > 0 && !returnTo && (
              <Button onClick={() => window.history.pushState(null, "", hrefFor(STEPS[index - 1].key))}><ArrowLeft aria-hidden className="size-4" />Back</Button>
            )}
            <Button type="submit" variant={returnTo || last || answered ? "primary" : "secondary"} className="flex-1 md:min-w-44 md:flex-none">
              {returnTo ? "Done" : last ? "See my colleges" : answered ? "Next" : "Skip for now"}
            </Button>
          </div>
        </div>
      </form>
      <aside aria-label="Your matches so far" className="mt-10 lg:sticky lg:top-24 lg:mt-0 lg:border-l lg:border-rule lg:pl-10">
        <TopThree student={student} />
      </aside>
    </div>
  );
}

/** Six bars that show progress and jump to any group. */
function StepNav({ current, student, majorLabel, hrefFor }: { current: number; student: StudentProfile | null; majorLabel: (slug: string) => string; hrefFor: (key: StepKey) => string }) {
  return (
    <nav aria-label="Question groups">
      <p className="text-sm text-ink-soft md:hidden">{current + 1} of {STEPS.length}: <span className="font-semibold text-ink">{STEPS[current].name}</span></p>
      <ol className="flex gap-1.5">
        {STEPS.map(({ key, name }, index) => {
          const done = answersFor(key, student, majorLabel).length > 0;
          return (
            <li key={key} className="flex-1">
              <Link
                href={hrefFor(key)}
                aria-current={index === current ? "step" : undefined}
                className="group flex min-h-touch flex-col justify-center gap-1.5 md:justify-start"
              >
                <span className={cn("h-1 rounded-full", index === current ? "bg-pen" : done ? "bg-ink-soft" : "bg-rule group-hover:bg-line")} />
                <span className={cn("flex items-center gap-1 text-xs font-semibold max-md:sr-only", index === current ? "text-pen" : "text-ink-soft")}>
                  {name}{done && <Check aria-label="answered" strokeWidth={3} className="size-3" />}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/* ---------- The questions ---------- */

type StepProps = { student: StudentProfile | null };

const MajorStep = ({ majors, student }: StepProps & { majors: Major[] }) => (
  <div>
    <MajorPicker majors={majors} value={student?.major ?? null} none="Not sure yet" onChange={(major) => answer({ major })} />
    <p className="mt-3 text-sm text-ink-soft">With a major, we can compare what its graduates earn at each college. Most students change their mind, and so can you.</p>
  </div>
);

type Reach = "any" | "near" | "regions";

function HomeStep({ student }: StepProps) {
  const [reach, setReach] = useState<Reach>(student?.max_distance_miles ? "near" : student?.regions?.length ? "regions" : "any");
  return (
    <>
      <div className="grid items-start gap-5 sm:grid-cols-2">
        <ZipInput />
        <Select
          label="Home state" hint="Public colleges charge residents less."
          value={student?.home_state ?? ""}
          onChange={(event) => answer({ home_state: event.target.value || null })}
        >
          <option value="">Choose a state</option>
          {Object.entries(STATE_NAME).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </Select>
      </div>
      <SegmentedControl<Reach>
        legend="How far would you go?"
        options={[{ value: "any", label: "Anywhere" }, { value: "near", label: "Near home" }, { value: "regions", label: "Certain regions" }]}
        value={reach}
        onChange={(value) => {
          setReach(value);
          answer({ max_distance_miles: value === "near" ? 250 : null, regions: [] });
        }}
      />
      {reach === "near" && (
        <div>
          <Select label="Farthest you would go" value={student?.max_distance_miles ?? 250} onChange={(event) => answer({ max_distance_miles: Number(event.target.value) })}>
            {[[50, "50 miles: about an hour’s drive"], [100, "100 miles: about two hours"], [250, "250 miles: about four hours"], [500, "500 miles: a day’s drive"], [1000, "1,000 miles: a short flight"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
          {!student?.home_zip3 && <p className="mt-2 text-sm font-semibold text-reach">Add your ZIP code above so we can measure it.</p>}
        </div>
      )}
      {reach === "regions" && (
        <ChipGroup legend="Which regions?" options={REGIONS.map((value) => ({ value, label: value }))} value={student?.regions ?? []} onChange={(regions) => answer({ regions })} />
      )}
    </>
  );
}

function MoneyStep({ student }: StepProps) {
  return (
    <>
      <p className="border-l-4 border-pen bg-wash px-4 py-3 text-sm">
        The same college can cost one family $20,000 a year more than another, and income is why. Your answers stay on this device.
        Each search sends them to work out your price, and we never save or log them. The one exception is <strong className="font-semibold">sync</strong>: turn
        it on and they are stored with your list.
      </p>
      <IncomeChoice value={student?.income ?? null} onChange={(income) => answer({ income })} />
      <NumberInput
        label="Most your family could pay for a year" prefix="$" suffix="a year" placeholder="20,000" className="max-w-xs"
        hint="From savings, income, and loans together. A rough number is fine."
        value={student?.max_annual_cost ?? null}
        onValue={(value) => answer({ max_annual_cost: value === null ? null : Math.min(value, 200_000) })}
      />
    </>
  );
}

/** One of five brackets, or none. Rows, because the ranges are too long for a segmented control. */
function IncomeChoice({ value, onChange }: { value: Income | null; onChange: (income: Income | null) => void }) {
  const options: [Income | null, string][] = [...optionsFrom(INCOME_LABEL).map(({ value: income, label }): [Income, string] => [income, label]), [null, "Skip this one"]];
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-semibold">Family income in a year, before taxes</legend>
      <div className="divide-y divide-rule overflow-hidden rounded border border-line">
        {options.map(([income, label]) => {
          const checked = income === value;
          return (
            <label
              key={label}
              className={cn(
                "relative flex min-h-touch cursor-pointer items-center justify-between gap-3 px-3 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-pen",
                checked && income ? "bg-pen-tint font-semibold text-pen" : income ? "hover:bg-wash" : "text-ink-soft hover:bg-wash",
              )}
            >
              <input type="radio" name="income" className="absolute inset-0 cursor-pointer opacity-0" checked={checked} onChange={() => onChange(income)} />
              {label}
              {checked && <Check aria-hidden strokeWidth={3} className="size-4" />}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function ScoresStep({ student }: StepProps) {
  return (
    <>
      <div className="grid max-w-md grid-cols-2 items-start gap-5">
        <ScoreInput test="SAT" low={400} high={1600} saved={student?.sat ?? null} onScore={(sat) => answer({ sat })} />
        <ScoreInput test="ACT" low={1} high={36} saved={student?.act ?? null} onScore={(act) => answer({ act })} />
      </div>
      <div className="space-y-3 text-sm text-ink-soft">
        <p>One is enough. With both, we use whichever looks better at each college. With neither, we go by each college’s <Term k="admit_rate">admit rate</Term> alone.</p>
        <p>We don’t ask for your GPA. Colleges don’t publish the GPAs of the students they admit, so there would be nothing to compare it with.</p>
      </div>
    </>
  );
}

/** Holds what was typed, and saves it only when it is a real score. */
function ScoreInput({ test, low, high, saved, onScore }: { test: string; low: number; high: number; saved: number | null; onScore: (score: number | null) => void }) {
  const [typed, setTyped] = useState(saved);
  const [left, setLeft] = useState(false);
  const valid = typed === null || (typed >= low && typed <= high);
  return (
    <NumberInput
      label={`${test} score`}
      hint={`${low} to ${high}`}
      data-invalid={!valid}
      error={!valid && (left || typed > high) ? `${test} scores run from ${low} to ${high}.` : undefined}
      value={typed}
      onValue={(value) => {
        setTyped(value);
        setLeft(false);
        onScore(value !== null && value >= low && value <= high ? value : null);
      }}
      onBlurCapture={() => setLeft(true)}
    />
  );
}

const CampusStep = ({ student }: StepProps) => (
  <>
    <ChipGroup legend="Undergraduates" hint="Pick as many as you like, here and below." options={optionsFrom(SIZE_LABEL)} value={student?.sizes ?? []} onChange={(sizes) => answer({ sizes })} />
    <ChipGroup legend="Setting" options={optionsFrom(SETTING_LABEL)} value={student?.settings ?? []} onChange={(settings) => answer({ settings })} />
    <ChipGroup legend="Public or private" options={optionsFrom(CONTROL_LABEL)} value={student?.controls ?? []} onChange={(controls) => answer({ controls })} />
    <ChipGroup legend="Things you want" options={optionsFrom(WANT_LABEL)} value={student?.wants ?? []} onChange={(wants) => answer({ wants })} />
  </>
);

const PrioritiesStep = ({ student, hrefFor }: StepProps & { hrefFor: (key: StepKey) => string }) => (
  <>
    <p className="text-ink-soft">These start in the middle. Move the ones you feel strongly about. You can change them any time and watch the list reorder.</p>
    <WeightSliders hints stepHref={hrefFor} className="grid gap-x-8 gap-y-3 sm:grid-cols-2" />
    <SegmentedControl
      legend="What kind of list do you want?" options={optionsFrom(STRATEGY_LABEL)}
      value={student?.strategy ?? "balanced"} onChange={(strategy) => answer({ strategy })}
    />
  </>
);

/* ---------- What the answers do, as they are given ---------- */

/** The question each group can answer with one real number. Null when there is nothing to count yet. */
function countFor(step: StepKey, student: StudentProfile | null, majorLabel: (slug: string) => string): { filters: SearchFilters; say: (total: string) => string } | null {
  const s = student ?? {};
  if (step === "major" && s.major) return { filters: { major: s.major }, say: (n) => `${n} colleges offer ${majorLabel(s.major!)}.` };
  if (step === "home") {
    if (s.max_distance_miles && s.home_zip3) return { filters: { max_distance_miles: s.max_distance_miles }, say: (n) => `${n} colleges are within ${s.max_distance_miles} miles of home.` };
    if (s.regions?.length) return { filters: { regions: s.regions }, say: (n) => `${n} colleges are in ${s.regions!.length === 1 ? "that region" : "those regions"}.` };
    if (s.home_state) return { filters: { states: [s.home_state] }, say: (n) => `${n} colleges are in ${STATE_NAME[s.home_state!]}.` };
  }
  if (step === "money" && (s.income || s.max_annual_cost)) {
    const budget = s.max_annual_cost || 20_000;
    return { filters: { max_cost: budget }, say: (n) => `${n} colleges would cost ${s.income ? "a family with your income" : "the average family"} under ${money(budget)} a year.` };
  }
  if (step === "scores" && (s.sat || s.act)) return { filters: { chances: ["likely"] }, say: (n) => `With your score, ${n} colleges are likely for you.` };
  if (step === "campus" && (s.sizes?.length || s.settings?.length || s.controls?.length)) {
    return { filters: { sizes: s.sizes, settings: s.settings, controls: s.controls }, say: (n) => `${n} colleges are like that.` };
  }
  return null;
}

function useLiveCount(step: StepKey, student: StudentProfile | null, majorLabel: (slug: string) => string): string {
  const question = countFor(step, student, majorLabel);
  const { data, loading } = useSearch(question && { filters: question.filters, student, sort: "size", page_size: 1 });
  const [said, setSaid] = useState({ step, text: "" });
  // The last answer stays until the next is ready, but never on another group's screen.
  const text = question && data && !loading ? question.say(count(data.total)) : question && said.step === step ? said.text : "";
  if (said.step !== step || said.text !== text) setSaid({ step, text });
  return text;
}

function TopThree({ student }: { student: StudentProfile | null }) {
  const { data, error } = useSearch(student && { student, sort: "fit", page_size: 3 });
  return (
    <>
      <h2 className="text-lg md:text-lg">Your best fits so far</h2>
      {!student || error || !data
        ? <p className="mt-3 max-w-prose text-sm text-ink-soft">{error ? "We can’t rank colleges right now. Your answers are still being saved." : "Answer anything and three colleges appear here. They change as you go."}</p>
        : <TopRows schools={data.results} />}
    </>
  );
}

function TopRows({ schools }: { schools: SearchResponse["results"] }) {
  const list = useRef<HTMLOListElement>(null);
  useReorderAnimation(list, schools);
  return (
    <ol ref={list} className="mt-3 border-t border-ink">
      {schools.map((school) => (
        <li key={school.school_id} data-row={school.school_id} className="flex items-center justify-between gap-4 border-b border-rule bg-paper py-3.5">
          <span className="min-w-0">
            <span className="block font-semibold leading-snug">{school.name}</span>
            <span className="block text-sm text-ink-soft">{school.city}, {school.state}</span>
          </span>
          {school.fit && <FitMark fit={school.fit} />}
        </li>
      ))}
    </ol>
  );
}

/* ---------- The overview ---------- */

function Overview({ student, majorLabel }: { student: StudentProfile | null; majorLabel: (slug: string) => string }) {
  const groups = useMemo(() => STEPS.map((step) => ({ ...step, answers: answersFor(step.key, student, majorLabel) })), [student, majorLabel]);
  const finished = Boolean(student?.weights);
  const nextUp = groups.find(({ answers }) => answers.length === 0);

  function clear() {
    const before = getWorkspace().student;
    updateWorkspace((ws) => setStudent(ws, null));
    toast("Your answers are cleared", { undo: () => updateWorkspace((ws) => setStudent(ws, before)) });
  }

  return (
    <div className="max-w-3xl">
      <h1>Your answers</h1>
      <p className="mt-2 text-ink-soft">Everything here shapes your prices, your chances, and your ranking. Blank ones are left out, not guessed.</p>
      <dl className="mt-6 border-t border-ink">
        {groups.map(({ key, name, answers }) => (
          <Group key={key} name={name} href={`/start?step=${key}&back=answers`} given={answers.length > 0}>{answers.length ? answers.join(" · ") : "Not answered"}</Group>
        ))}
      </dl>
      <div className="mt-6 flex flex-wrap gap-3">
        <LinkButton href="/explore" variant={finished || !nextUp ? "primary" : "secondary"} className={finished || !nextUp ? "" : "order-1"}>See my colleges</LinkButton>
        {!finished && nextUp && <LinkButton href={`/start?step=${nextUp.key}`} variant="primary">Keep going: {nextUp.name.toLowerCase()}</LinkButton>}
        <Button variant="quiet" className="order-2 text-reach" onClick={clear}>Clear my answers</Button>
      </div>
    </div>
  );
}

const Group = ({ name, href, given, children }: { name: string; href: string; given: boolean; children: ReactNode }) => (
  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 border-b border-rule py-2 sm:grid-cols-[8rem_minmax(0,1fr)_auto]">
    <dt className="font-semibold max-sm:pt-1.5">{name}</dt>
    <dd className={cn("max-sm:row-start-2 max-sm:pb-1.5", !given && "text-ink-soft")}>{children}</dd>
    <dd className="max-sm:row-span-2 max-sm:row-start-1 max-sm:col-start-2">
      <Link href={href} className="link inline-flex min-h-touch items-center font-semibold">{given ? "Change" : "Answer"}<span className="sr-only"> {name.toLowerCase()}</span></Link>
    </dd>
  </div>
);
