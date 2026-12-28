/** One plain sentence each, two at most. Rendered by components/ui/term.tsx. */
export const GLOSSARY = {
  net_price: {
    term: "Net price",
    text: "What a year costs after grants and scholarships are taken off. It is the number to compare between colleges.",
  },
  sticker_price: {
    term: "Sticker price",
    text: "The full published cost of a year: tuition, housing, food, and books, before any aid. Many families pay less.",
  },
  cost_of_attendance: {
    term: "Cost of attendance",
    text: "The college’s own estimate of one full year: tuition, fees, housing, food, books, and getting around.",
  },
  fafsa: {
    term: "FAFSA",
    text: "The free federal form that decides your grants, work-study, and federal loans. Nearly every college uses it.",
  },
  css_profile: {
    term: "CSS Profile",
    text: "A second, longer aid form that some colleges, mostly private ones, require before giving their own money.",
  },
  grant: {
    term: "Grant",
    text: "Money for college that you do not pay back. Scholarships work the same way.",
  },
  loan: {
    term: "Loan",
    text: "Money you borrow and pay back with interest. It shows up on aid letters, but it does not make college cheaper.",
  },
  pell: {
    term: "Pell Grant",
    text: "The main federal grant for students from lower-income families. You apply with the FAFSA and never pay it back.",
  },
  work_study: {
    term: "Work-study",
    text: "A part-time campus job paid by the hour. You get the money as you earn it, not as a discount on the bill.",
  },
  parent_plus: {
    term: "Parent PLUS loan",
    text: "A federal loan a parent takes out for a child’s college costs. The parent owes it, not the student.",
  },
  early_decision: {
    term: "Early decision",
    text: "Apply early to one college and promise to go if you get in. You cannot compare aid offers first.",
  },
  early_action: {
    term: "Early action",
    text: "Apply early and hear back early, with no promise to go.",
  },
  restrictive_early_action: {
    term: "Restrictive early action",
    text: "Early action that limits where else you can apply early. It is still not a promise to go.",
  },
  regular_decision: {
    term: "Regular decision",
    text: "The standard round. Deadlines are usually around January, and answers come by about April 1.",
  },
  rolling: {
    term: "Rolling admission",
    text: "The college reads applications as they arrive until the class is full, so earlier is better.",
  },
  test_optional: {
    term: "Test optional",
    text: "You choose whether to send SAT or ACT scores. A score inside or above the college’s range usually helps.",
  },
  admit_rate: {
    term: "Admit rate",
    text: "The share of applicants who were offered a place. It describes everyone who applied, not your own odds.",
  },
  middle_half: {
    term: "Middle half",
    text: "Half of the students who sent scores landed in this range. A quarter scored lower and a quarter higher.",
  },
  bands: {
    term: "Reach, target, likely",
    text: "How hard a college is to get into for you, from its admit rate and test score range. It is a guide, not a promise.",
  },
  fit: {
    term: "Fit score",
    text: "How well a college matches your answers, from 0 to 100. It is not a ranking of quality or your chance of getting in.",
  },
  graduation_rate: {
    term: "Graduation rate",
    text: "The share of full-time students who finish a degree at the same college within six years.",
  },
  retention_rate: {
    term: "Come back for year two",
    text: "The share of first-year students who return the next fall. A low number is worth asking about.",
  },
  in_state: {
    term: "In-state tuition",
    text: "The lower price public colleges charge residents of their own state.",
  },
  hbcu: {
    term: "HBCU",
    text: "A historically Black college or university, founded to educate Black Americans and open to everyone.",
  },
} as const;

export type GlossaryKey = keyof typeof GLOSSARY;
