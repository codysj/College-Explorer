# Tasks

What is left and what was deliberately skipped. Finished work is in git history; the reasoning behind it is
in [docs/decisions.md](docs/decisions.md). The log for the earlier 92-school version is
[archived](docs/archive/tasks-v1-v3.md).

## Next

- [ ] **Deploy it.** Needs the owner's Neon, AWS, and Vercel accounts. Steps: [docs/deployment.md](docs/deployment.md).
- [ ] **Watch five students and two counselors use it** without help. Every open question below is better
      answered by that than by more building.
- [ ] **Measure the deployed app** and replace the laptop figures in [docs/performance.md](docs/performance.md).

## Later, with the reason to start

| Idea | Start when |
| --- | --- |
| Real application deadlines, prefilled | A licensed or public source exists. Common Data Set PDFs are not machine-readable, and a wrong deadline is worse than a blank one. |
| Net price by income for private colleges by program | The Department of Education publishes it. |
| Community college and transfer paths | Students ask. The corpus rule and cost model both change, so it is a project, not a filter. |
| Spanish version | A counselor asks, or traffic shows it. Reasons and labels are written by the API, so both sides need it. |
| Reminders by email | Students return to the list on their own. It would be the first feature that needs an address. |
| Counselor view of several students | A counselor uses share links and says they are not enough. |

## Yearly upkeep

- [ ] Refresh Scorecard data after the Department of Education's release: `fetch_scorecard.py --check`, read the
      diff, then run without `--check` and bump the data version.
- [ ] Update federal loan rates and limits each July (one constant block in `apps/web/lib/offers.ts`).
