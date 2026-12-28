import type { Band, Category, Control, Focus, Income, Region, Setting, Size, SchoolCard, Strategy, StudentProfile, TestPolicy, Want } from "@/types/api";

/** What every missing value reads as. Never 0, never a bare dash. */
export const UNKNOWN = "Not published";

type Maybe = number | null | undefined;

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

const orUnknown = (value: Maybe, format: (value: number) => string) =>
  value === null || value === undefined || !Number.isFinite(value) ? UNKNOWN : format(value);

export const money = (value: Maybe) => orUnknown(value, (v) => usd.format(v));
/** $23,418 becomes $23k. For chips and axis labels, not for prices someone will act on. */
export const moneyShort = (value: Maybe) =>
  orUnknown(value, (v) => (Math.abs(v) < 1000 ? usd.format(v) : `$${whole.format(v / 1000)}k`));
export const count = (value: Maybe) => orUnknown(value, (v) => whole.format(v));
/** Takes a 0 to 1 rate. Rates under 1% keep a decimal so they never read as 0%. */
export const percent = (rate: Maybe) =>
  orUnknown(rate, (r) => `${r > 0 && r < 0.01 ? (r * 100).toFixed(1) : Math.round(r * 100)}%`);
export const miles = (value: Maybe) => orUnknown(value, (v) => `${whole.format(v)}\u00a0mi`);

/** "2027-01-05" to "Jan 5, 2027". Read as a calendar day, so it cannot shift with the time zone. */
export function day(iso: string | null | undefined, style: "short" | "long" = "short") {
  if (!iso) return null;
  const date = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", {
    month: style, day: "numeric", year: "numeric", weekday: style === "long" ? "long" : undefined, timeZone: "UTC",
  }).format(date);
}

/** Whole days from today (local) to an ISO date. Negative when it has passed. */
export function daysUntil(iso: string, now = new Date()) {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) - today) / 86_400_000);
}

/** The name is decoration: the page reads the leading digits, so an id alone also works. */
export const schoolHref = (school: { school_id: number; slug?: string }) =>
  `/schools/${school.school_id}${school.slug ? `-${school.slug}` : ""}`;

/** "110662-university-of-california-los-angeles" to 110662. Null when it is not an id. */
export function schoolIdFromParam(param: string) {
  const match = /^(\d{1,9})(?:-|$)/.exec(param);
  return match ? Number(match[1]) : null;
}

export const BAND_LABEL: Record<Band, string> = {
  likely: "Likely", target: "Target", reach: "Reach", unknown: "Not enough data",
};
export const CATEGORY_LABEL: Record<Category, string> = {
  cost: "Cost", academics: "Academics", outcomes: "Outcomes",
  admissions: "Admissions", location: "Location", campus: "Campus",
};
export const IMPORTANCE_LABEL = ["Not at all", "A little", "Somewhat", "A lot", "Most of all"] as const;
export const INCOME_LABEL: Record<Income, string> = {
  "0-30k": "Under $30,000", "30-48k": "$30,000 to $48,000", "48-75k": "$48,000 to $75,000",
  "75-110k": "$75,000 to $110,000", "110k+": "Over $110,000",
};
export const INCOMES = Object.keys(INCOME_LABEL) as Income[];
export const CONTROL_LABEL: Record<Control, string> = { public: "Public", private: "Private nonprofit" };
export const SETTING_LABEL: Record<Setting, string> = { city: "City", suburb: "Suburb", town: "Town", rural: "Rural" };
export const SIZE_LABEL: Record<Size, string> = {
  small: "Under 3,000 students", medium: "3,000 to 10,000", large: "Over 10,000",
};
export const REGIONS: Region[] = ["Northeast", "Southeast", "Midwest", "Southwest", "Mountain", "West", "Territories"];
export const WANT_LABEL: Record<Want, string> = {
  small_classes: "Small classes", housing: "Campus housing", division_1: "Division I sports",
  research: "Strong research", graduates_on_time: "Most students graduate on time", low_debt: "Low student debt",
};
export const FOCUS_LABEL: Record<Focus, string> = {
  hbcu: "Historically Black (HBCU)", hispanic_serving: "Hispanic-serving", tribal: "Tribal college",
  womens: "Women’s college", religious: "Religious affiliation",
};
export const STRATEGY_LABEL: Record<Strategy, string> = {
  safer: "Mostly likely schools", balanced: "A balanced mix", ambitious: "More reaches",
};
export const TEST_POLICY_LABEL: Record<TestPolicy, string> = {
  required: "Test scores required", recommended: "Test scores recommended", considered: "Test optional",
  not_considered: "Test scores not considered", unknown: UNKNOWN,
};
export const STATE_NAME: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
  DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  AS: "American Samoa", FM: "Federated States of Micronesia", GU: "Guam", MH: "Marshall Islands",
  MP: "Northern Mariana Islands", PR: "Puerto Rico", PW: "Palau", VI: "U.S. Virgin Islands",
};

type PricedCard = Pick<SchoolCard, "cost" | "control">;

/** A public college publishes its price for residents, and this student has not said where home is. */
export const residentsOnly = ({ cost, control }: PricedCard, student: StudentProfile | null) =>
  control === "public" && !cost.out_of_state_added && !student?.home_state;

/**
 * What the price is based on, in the fewest words that are still true (docs/decisions.md D2). The
 * caveat is the part that changes how to read the number, so it stays when space is short.
 */
export function priceBasis({ cost, control }: PricedCard, student: StudentProfile | null): { text: string; caveat?: string } {
  const personal = cost.basis === "income";
  if (cost.out_of_state_added) {
    return { text: personal ? "with out-of-state tuition" : "average, out-of-state", caveat: "out-of-state price" };
  }
  if (residentsOnly({ cost, control }, student)) {
    return { text: personal ? "your income, in-state" : "in-state average", caveat: "in-state price" };
  }
  if (personal) return { text: "for your income" };
  return { text: "average family", caveat: student?.income ? "average price" : undefined };
}
