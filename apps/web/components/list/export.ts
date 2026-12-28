import { BAND_LABEL, UNKNOWN } from "@/lib/format";
import { PLAN_LABEL, STATUS_LABEL, TASK_LABEL, TASKS, type ListItem } from "@/lib/workspace";
import type { SchoolCard } from "@/types/api";

export function listCsvRows(list: ListItem[], cards: Map<number, SchoolCard>) {
  return [
    ["College", "City", "State", "Chance", "Estimated cost per year", "Cost is based on", "Fit", "Status", "Application plan", "Deadline", ...TASKS.map((key) => TASK_LABEL[key]), "Notes"],
    ...list.map((item) => {
      const card = cards.get(item.school_id);
      return [
        card?.name ?? item.name,
        card?.city,
        card?.state,
        card ? BAND_LABEL[card.chance.band] : null,
        card ? (card.cost.amount ?? UNKNOWN) : null,
        card && card.cost.amount !== null ? costBasis(card) : null,
        card?.fit?.score,
        STATUS_LABEL[item.status],
        item.plan ? PLAN_LABEL[item.plan] : null,
        item.deadline,
        ...TASKS.map((key) => (item.tasks[key] ? "Done" : "")),
        item.notes,
      ];
    }),
  ];
}

export function costBasis(card: SchoolCard) {
  const basis = card.cost.basis === "income" ? "your income" : "the average aided student";
  return card.cost.out_of_state_added ? `${basis}, out of state` : basis;
}
