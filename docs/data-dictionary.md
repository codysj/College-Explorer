# Data dictionary

Release `scorecard-2026.1`: 1,573 colleges, 364 four-digit programs, 56,021 bachelor's offerings.

## Files

| File | Contents |
| --- | --- |
| `data/seed/schools.csv` | One row per college. Columns are the `schools` table. Lists are `\|` separated, maps are JSON. |
| `data/seed/programs.csv` | `cip4`, `title`, `earnings_national`. |
| `data/seed/school_programs.csv` | `school_id`, `cip4`, `earnings`, `debt`. |
| `data/seed/dataset.json` | `version`, `refreshed_at`, `reporting_years` (group to readable string). |
| `data/reference/majors.json` | Student-facing majors. |
| `data/reference/zip3.csv` | Centroid of each three-digit ZIP prefix. |

An empty cell means **not published** and loads as `NULL`. It is never zero.

```bash
python apps/api/scripts/fetch_scorecard.py            # refresh: fetch, validate, diff, write
python apps/api/scripts/fetch_scorecard.py --check    # the same without writing
python apps/api/scripts/seed_database.py --if-empty   # load, skipping an already loaded version
```

The fetch needs `SCORECARD_API_KEY` (environment or `.env`) and takes about 40 Scorecard requests.
Bump `DATA_VERSION` in the script for each release you commit; `--if-empty` compares it.
Loading replaces the whole corpus in one transaction, so readers see the old data or the new.

## Selection rule

Every institution that is operating, public or private nonprofit, mainly awards bachelor's degrees
(`degrees_awarded.predominant = 3`), is not online-only, and enrolls at least 200 undergraduates.
A school's `id` is its IPEDS `UNITID`.

## Sources

College Scorecard (`api.data.gov`) for everything except four fields from IPEDS and Equity in
Athletics, both read through the Urban Institute Education Data API. Each metric group uses one
fixed year for every school, so a column never mixes vintages. A school missing that year stays
empty. "Year" below is Scorecard's data-year label.

## Schools

| Column | Source field | Year |
| --- | --- | --- |
| `name`, `city`, `state` | `school.name`, `.city`, `.state` | current |
| `nicknames` | `school.alias`, split, cleaned of junk and repeats of the name | current |
| `region` | derived from `state`: Northeast, Southeast, Midwest, Southwest, Mountain, West, Territories | |
| `latitude`, `longitude` | `location.lat`, `.lon` | current |
| `control` | `school.ownership` (1 public, 2 private) | current |
| `setting` | `school.locale` tens digit: city, suburb, town, rural | current |
| `website`, `price_calculator_url` | `school.school_url`, `.price_calculator_url`; `https://` added if absent | current |
| `undergraduates` | `student.size` | 2024 |
| `women_share` | `student.demographics.women` | 2024 |
| `first_generation_share` | `student.demographics.first_generation` | latest only |
| `pell_share` | `aid.pell_grant_rate` | 2024 |
| `race_ethnicity` | `student.demographics.race_ethnicity.*`: white, black, hispanic, asian, american_indian, pacific_islander, two_or_more, international, unknown. Zero shares omitted. | 2024 |
| `admission_rate` | `admissions.admission_rate.overall` | 2024 |
| `open_admission` | `school.open_admissions_policy = 1` | current |
| `test_policy` | `admissions.test_requirements`: 1 required, 2 recommended, 5 considered (test optional), 3 not_considered, other unknown | 2024 |
| `sat_reading_25/75`, `sat_math_25/75` | `admissions.sat_scores.{25th,75th}_percentile.*` | 2023 |
| `act_25/75` | `admissions.act_scores.{25th,75th}_percentile.cumulative` | 2023 |
| `cost_of_attendance` | `cost.attendance.academic_year` | 2024 |
| `tuition_in_state`, `tuition_out_of_state` | `cost.tuition.*` | 2024 |
| `net_price` | `cost.avg_net_price.{public,private}` | 2024 |
| `net_price_0_30k` ... `net_price_110k_plus` | `cost.net_price.{public,private}.by_income_level.*` | 2024 |
| `average_grant` | IPEDS `sfa-ftft`, all grant aid, average among first-year students who got one | 2021 |
| `median_debt` | `aid.median_debt.completers.overall` (federal loans) | 2024 |
| `graduation_rate` | `completion.completion_rate_4yr_150nt` (within six years) | 2024 |
| `graduation_rate_4yr` | `completion.completion_rate_4yr_100nt` | 2024 |
| `retention_rate` | `student.retention_rate.four_year.full_time` | 2024 |
| `median_earnings` | `earnings.10_yrs_after_entry.median` | 2022 |
| `student_faculty_ratio` | IPEDS `student-faculty-ratio` | 2024 |
| `housing` | IPEDS `institutional-characteristics.oncampus_housing` | 2023 |
| `athletics_division` | EADA `ath_classification_name`: `D1`, `D2`, `D3`, `NAIA` | 2021 |
| `research_level` | `school.carnegie_basic`: 15 `very_high`, 16 `high` | current |
| `focus` | `hbcu`, `tribal`, `womens` (Scorecard flags), `religious`, `hispanic_serving` (see caveats) | |
| `religious_affiliation` | `school.religious_affiliation` code, named with IPEDS labels | current |
| `program_mix` | `academics.program_percentage.*`: share of degrees by broad field. Zero shares omitted. | 2024 |

## Programs

From `latest.programs.cip_4_digit`, bachelor's level only (`credential.level = 3`).

- A school offers a program if it awarded it in either reported year, or still publishes outcomes
  for it. The second case matters: UCLA's computer science outcomes sit under 1101 while current
  degrees are counted under 1107. It can also keep a recently closed program listed.
- `earnings`: `earnings.4_yr.overall_median_earnings`, four years after finishing.
- `earnings_national`: `earnings.4_yr.overall_median_earnings_national` for the same program.
- `debt`: `debt.staff_grad_plus.all.eval_inst.median`. Federal Stafford and Grad PLUS loans taken
  at this school. It excludes Parent PLUS, private loans, and debt from a previous college.

## Majors

`majors.json` entries are `{slug, label, family, cip4, synonyms}`. A code belongs to at most one
major. About 0.6% of offerings (small fields such as Science, Technology and Society, Human Biology
or Outdoor Education) belong to none; they still appear on school profiles under their federal title.

## ZIP prefix centroids

Source: US Census Bureau 2024 Gazetteer, ZIP Code Tabulation Areas (public domain),
`https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_Gaz_zcta_national.zip`.
To regenerate, group rows by the first three digits of `GEOID` and take the unweighted mean of
`INTPTLAT` and `INTPTLONG`, rounded to four places.

896 prefixes. Prefixes with no tabulation area (PO box only, single-building, and military codes,
for example 885) are absent: treat distance as unknown for them. The unweighted mean is coarse
where a prefix is large (rural Alaska, Pacific islands).

## Caveats to show or respect

- **Public net price covers in-state students only**, both the average and the income brackets.
- Net price covers students who received federal aid (the brackets) or any grant (the average), not
  every family. Where grants exceed cost the federal figure is negative; it is floored at 0.
- **Earnings and debt cover federal-aid recipients only.** Program figures are suppressed for small
  groups, so most offerings have none.
- **Test scores are of enrolled students who submitted them**, which skews high at test-optional
  schools. About 40% of schools publish none.
- `hispanic_serving` means at least 25% of undergraduates are Hispanic. Scorecard's own flag is
  empty for every school, so this is the enrollment threshold, not the federal designation list.
- Athletics and grant data are from 2021; a school that changed division since shows the old one.
- Admission rate 0 is treated as not published. Open-admission schools often publish no rate.

## Validation

`ingestion/dataset.py` rejects a refresh or load with: values outside their ranges (rates 0 to 1,
SAT 200 to 800, ACT 1 to 36, money non-negative, coordinates inside the US and territories), a low
score above its high or published alone, duplicate or unknown ids, missing required fields, a school
count outside 1,400 to 1,800, or a key column emptier than its limit. A refresh also lists schools
added or removed, and net price, earnings or admission rate moving more than 40%. Read that list
before committing.

## Other tables

`workspaces` holds synced lists keyed by a hash of the sync code (decision D10). `events` holds
usage counts with a daily-rotating visitor hash (decision D13). `datasets` records the loaded release.
