# How the ranking works

`RANKING_VERSION = "v2.1"`. The code is `apps/api/services/personal.py` (what a school means for one
student) and `ranking.py` (scores and explanations). There is no machine learning and no language
model: the same answers and the same data always give the same order. Why it is built this way is in
[decisions.md](decisions.md), D2 to D5.

## 1. What the school means for this student

**Cost for one year**, after grants and before loans:

1. Start from the net price for the student's income bracket. Without an income, or if the school
   does not publish that bracket, use its average net price.
2. At a public school outside the student's home state, add out-of-state minus in-state tuition
   (never less than zero). If that difference is unpublished, the cost is unknown.
3. If the 110k+ bracket is published below the school's own average, use the average. It comes from
   a handful of families (29 schools).

Until the student's home state is known, a public school's price is the one for residents, and every
sentence about it says "in-state".

**Chances.** Start from the admission rate, then shift by the better of the student's SAT and ACT
against the school's published 25th to 75th percentile range.

| Admission rate | Starting band | | Score | Shift |
| --- | --- | --- | --- | --- |
| 60% or more, or open admission | likely | | Above the range | one band up |
| 25% to 60% | target | | Inside it, ends included | none |
| under 25% | reach | | Below it | one band down |
| | | | More than 100 SAT or 3 ACT points below | two bands down |

The result is then held inside these limits, because a wrong "likely" can leave a student with nowhere to go:

- Under 15% is always a reach. Under 40% is never likely, whatever the score.
- 80% or more is never a reach. Open admission is always likely.
- Where scores are optional, a low one moves the band one step at most, since it can be left out.
- Schools that do not consider tests ignore scores. No admission rate means unknown.

**Distance** is great-circle miles from the middle of the student's three-digit ZIP area.

**The major** is one or more federal program codes, listed in `data/reference/majors.json`. Schools file
the same subject differently, so a major can also name codes that count when a school reports none of
its own (`also`: Princeton files biology under ecology and molecular biology), and broader codes that
may contain it (`general`: Berkeley reports one business degree, not finance). A broader code never
counts as offering the major. It is reported as unclear.

## 2. Six category scores, 0 to 100

"Percentile" is the share of schools in the dataset a school does better than, with ties at the
midpoint. A component applies only if the student's answers call for it.

| Category | Component (weight inside the category) |
| --- | --- |
| Cost | Price (.65), price ÷ graduation rate (.35), low debt (.35, if wanted) |
| Academics | Graduation (.40), retention (.20), student-faculty ratio (.10, or .35 if small classes are wanted), four-year graduation (.35, if wanted), and one of: range of majors (.25, undecided) or standing in the student's field (.35) |
| Outcomes | Graduates' earnings in the chosen major (.60) and school earnings (.40). School earnings alone if undecided |
| Admissions | Chance band against the student's strategy |
| Location | Chosen regions, distance limit, or closeness to home |
| Campus | Setting, size, public or private, housing, Division I, research, in equal parts. Only what was asked for |

- **Price** with a budget: 70 at the budget, rising to 100 at half of it. Just over the budget is 60,
  falling to 0 at one and a half times. Without a budget: the percentile among prices on the same basis.
- **Price ÷ graduation rate** is a percentile too. It keeps cheap schools that few finish from winning on price.
- **Major earnings**: 50 + 150 × (school ÷ national median for the same program − 1), from 0 to 100.
- **Standing in the field**: the average of two percentiles, the field's share of degrees and its
  estimated number of students, so neither tiny specialists nor huge generalists win by default.
- **Admissions**: likely / target / reach score 80 / 100 / 40 for a balanced list, 100 / 60 / 15 for
  safer, 50 / 85 / 100 for ambitious. Below the score range costs 25. Above the range at a likely
  school costs 15 unless the list is "safer".
- **Distance limit**: 100 at home down to 75 at the limit, then 60 falling to 0 at twice the limit.
- **Closeness to home**, when no region or limit is given: 200 ÷ (200 + miles). With only a state:
  80 in state, 40 in the same region, 10 elsewhere.
- **Setting and size**: 100 for a match, 40 for one step away (suburb for city), 0 beyond.

## 3. The fit score

`fit = Σ weight × category score ÷ Σ weight`, over the categories that apply. Weights are the
student's 0 to 4 answers (default: cost 3, academics 3, outcomes 2, admissions 2, location 2,
campus 1). All zeros means all equal.

**Missing data counts as 50, the middle.** A gap can cost a school its lead but never puts it behind.
Without this, a school that publishes only its one good number would win. `coverage` is the
share of the weight backed by published data, returned with every score.

The fit is then multiplied for facts that strength elsewhere does not make up for:

| Fact | Factor |
| --- | ---: |
| Federal data shows no degree in the chosen major | 0.50 |
| It shows only a broader degree that may contain the major | 0.85 |
| Cost over 1.5 × budget | 0.75 |
| Outside the chosen regions, or past 1.5 × the distance limit | 0.75 |
| Scores below the range at a reach school, or two bands below it at one admitting under 80% (unless "ambitious") | 0.75 |
| Undecided, and the school teaches fewer than 8 of our majors | 0.75 |
| Commuter college more than 60 miles away, or out of state | 0.75 |
| Admits under 15% (unless "ambitious") | 0.85 |
| Under 40% graduate within six years | 0.85 |
| Opposite setting to the one asked for (city against town or rural) | 0.85 |
| Latter-day Saints school | 0.85 |
| More than 500 miles from home, with no region or limit given | 0.90 |

The cost, distance, and setting factors are skipped when the student gave that category no weight.
A **commuter college** has no housing, or its cost of attendance is under $9,000 above tuition.
The published price then assumes living at home. Schools with tuition under $1,000, such as the
service academies, are exempt unless they have no housing. Latter-day Saints schools publish the
price for church members, and federal data has no figure for anyone else.

Order: fit, then coverage, then school id.

## 4. Reasons and tradeoffs

Each component worth mentioning (65 or more, or 35 or less) becomes one sentence with its numbers.
The most influential are kept, by weight × distance from 50: at most three reasons, one per
category, and two tradeoffs. The facts in the table above come first among tradeoffs. Cost,
academics, and outcomes are listed before the rest. A price the student would not really
pay (commuter, church member) is never given as a reason.

## 5. Similar schools

A weighted root mean square of differences: subjects (2), selectivity (1.5), graduation (1.5),
size (1, log), earnings (1), price (.75), setting (.75), public or private (.75). Numbers are in
standard deviations, capped at 3. Subjects use the angle between the two schools' shares of degrees.
Historically Black, women's, and tribal colleges count a shared mission (1). Missing features are left
out and the rest rescaled, but a school missing over 30% of the weight is not suggested, nor
is anything past a distance of 1.25.

A reason is given only for a feature within 0.35 standard deviations, and for selectivity only within
10 points of admission rate. If none is that close, the reason says the schools are close overall.

"Cheaper" means at least 15% and $2,000 less, "easier to get into" at least 10 points more
admitted, and "higher graduation" at least 5 points more.

## 6. What this cannot see

- **Earnings are not adjusted for local cost of living.** Schools in low-wage states, such as
  Mississippi, score lower on outcomes than their graduates' buying power would justify.
- Earnings cover students who received federal aid. Major earnings are four years after finishing;
  school earnings are ten years after starting. Small programs are noisy or unpublished.
- Net price averages a whole income bracket. It misses merit aid, special circumstances, and tuition
  reciprocity between states. Profiles carry a link to the
  school's own price calculator, which asks for more.
- Test ranges cover only students who submitted scores, which at test-optional schools pushes them up.
- Essays, grades, and course difficulty are not in federal data, so the bands cannot reflect them.
- The weights and factors above are judgment, not fitted to outcomes. They were set by reading the lists
  for the student profiles in `apps/api/tests/test_ranking.py`, whose top fives are now tests.
