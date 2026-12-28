# Results

Measured 2026-12-27 on data version `scorecard-2026.1` (1,573 schools). RP@10, with 95% bootstrap
intervals. What these numbers do and do not show is in [README.md](README.md).

The held-out column predates a set of interpreter fixes for negation ("not in Texas") and for numbers
that are not prices ("SAT under 1100"). The development set was run again after them and did not move.
The held-out set was not, so that it stays scored once.

| Method | Development (33) | Held out (16) |
| --- | ---: | ---: |
| Interpreter | 0.59 (0.44 to 0.73) | **0.54 (0.35 to 0.72)** |
| Full text: name, place, type, three largest fields | 0.52 (0.39 to 0.66) | 0.38 (0.21 to 0.56) |
| Full text: the same plus every program title | 0.38 (0.26 to 0.52) | 0.26 (0.13 to 0.40) |
| Interpreter minus the better full text | +0.07 (-0.14 to +0.27) | +0.16 (-0.11 to +0.42) |

**The interpreter scored higher on both sets, but neither difference is statistically clear.** Both
intervals include zero.

Where they differ is more informative than the average:

| Category | Queries (dev / held out) | Interpreter | Full text |
| --- | ---: | ---: | ---: |
| World knowledge ("Ivy League", "Bay Area") | 3 / 1 | 1.00 / 0.00 | 0.14 / 0.00 |
| Numbers ("cheap", "highly selective") | 3 / 2 | 0.63 / 0.85 | 0.10 / 0.15 |
| Exact words ("private universities in Illinois") | 9 / 4 | 0.44 / 0.75 | 0.64 / 0.23 |
| State names | 5 / 4 | 0.63 / 0.49 | 0.48 / 0.54 |
| Synonyms | 7 / 3 | 0.43 / 0.43 | 0.32 / 0.33 |
| A subject plus explicit filters | 6 / 2 | 0.70 / 0.30 | 1.00 / 0.85 |

- The interpreter wins where the words are not in any document: numbers, groups, nicknames.
- It loses on bare subjects ("education programs", "biology"), where the label asks for schools
  that specialize and the interpreter lists every school offering the major by size.
- It scores zero on athletic divisions, conferences, and class size. It has no filter for them, and
  tells the student so instead of guessing.

The interpreter ships because it shows each reading as a chip the student can remove, answers
in a few milliseconds, and needs no index. These queries are too few
to show whether it finds better schools than full text or somewhat worse ones.
