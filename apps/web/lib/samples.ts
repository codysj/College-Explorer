import type { Income } from "@/types/api";

/*
 * The landing page explains the product with one real college, Ohio State. These are its numbers in
 * data/seed/schools.csv (id 204796, dataset scorecard-2026.1), used only when the API cannot be
 * reached while the page renders.
 */
export const SAMPLE_PRICES = {
  prices: { "0-30k": 4885, "30-48k": 5751, "48-75k": 9807, "75-110k": 20461, "110k+": 27359 } as Record<Income, number | null>,
  sticker: 30305 as number | null,
  outOfStateExtra: 40022 - 13244,
};
