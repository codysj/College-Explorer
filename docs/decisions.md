# Design decisions

Why the product is shaped the way it is. Each entry states the decision, the reason, and what
would change it. Newest context wins over `SPEC.md` and `roadmap.md` where they disagree.

## Who this is for

A US high-school junior or senior, often with a parent beside them, usually on a phone. They
arrive with a few names, a rough budget, and four questions:

1. **What would my family actually pay?** Not the sticker price, and not an average.
2. **Can I get in?** Is my list balanced, or is it all long shots?
3. **Does it pay off for what I want to study?**
4. **What do I do next, and by when?**

Every feature has to help answer one of these. Anything that does not was removed.

## D1. Cover every four-year college, not 92

The corpus is every operating public or nonprofit US college that mainly awards bachelor's
degrees, has a physical campus, and enrolls at least 200 undergraduates: about 1,570 schools. A
search tool that lacks a student's local state college is a demo. Below 200 undergraduates most
outcome fields are privacy-suppressed.

## D2. Personal cost, not net price

Published net price has two traps the first version fell into:

- It averages all families. Colleges report it by income bracket, and the difference at one
  school is often more than $20,000 a year.
- At public universities it covers **in-state students only**. The old engine told a Texan that
  UC San Diego was "within budget" on a Californian's price.

The estimate therefore starts from the net price for the student's income bracket and, for an
out-of-state student at a public university, adds the difference between out-of-state and
in-state tuition. The UI always says which basis it used. The adjustment is conservative: some
schools discount non-resident tuition, which federal data does not capture.

## D3. Reach, target, likely, from published ranges only

Bands come from the admit rate, adjusted by where a student's SAT or ACT falls in the school's
middle-50% range. Being wrong costs a student more in one direction than the other, so the edges
are fixed: a school admitting under 15% is a reach for everyone, one admitting under 40% is never
called likely, and one admitting 80% or more is never called a reach. At a test-optional school a
low score moves the band one step at most, because the student can leave it out. We do not ask
for GPA, because no public dataset reports admitted students' GPAs, so an answer would only look
like it was used. We do not show a percentage chance, because the data cannot support one.

## D4. Majors a student recognizes

Federal program codes split "computer science" across several codes and bury nursing inside
"Health Professions". `data/reference/majors.json` maps about 90 student-facing majors to
four-digit CIP codes, with the synonyms people type. Earnings and debt are shown per program at
each school when published, and compared with the national median for the same program, so a
school is not rewarded just for enrolling more engineers.

## D5. Percentiles instead of hand-set anchors

Ranking v1 scored against constants such as "earnings saturate at $80,000". With a national
corpus, a school's position among all schools is a better yardstick and needs no tuning. Budget,
distance, and admission band stay rule-based because they are about the student, not the corpus.
Ranking stays deterministic; no language model produces or alters a score.

## D6. One search, and it shows its reading of the query

There were three overlapping endpoints: filters, ranking, and "semantic" text search. There is
now one `POST /search`. A phrase such as "nursing in Ohio under 20k" is parsed by a
deterministic grammar into ordinary filters the student can see and remove. Full-text search
matched words but could not understand "under 20k", "small", or "near me". The comparison is
measured in `data/evaluation/`, and it is not a clear win; the visible, removable reading is why it
ships. Words it cannot use are named on the page. "Not in Texas" is one of them: reading a negation
as its opposite was the worst bug found in review, and saying so beats guessing.

Filters live in the page address, so a search can be bookmarked and the back button works. A phrase
that mentions a score or an income does not: it travels in the URL fragment and a POST body, gets no
suggestions while it is typed, and the page keeps only the filters. One gap remains. A search
submitted before the page's script has loaded is an ordinary form, and its address reaches the web
host once.

A visitor who has answered nothing sees the same ranking run on price, graduation, and pay, labeled
"best overall value". Sorting by size led with online universities, and by graduation rate with
schools of 200 students.

## D7. Similar schools by measured features

The first version compared 64-bucket hashes of descriptive text. Similarity now uses size,
selectivity, price, outcomes, setting, and the mix of programs, which are the things people mean
by "similar", and it can say why. The embedding table and pgvector went with it.

## D8. The corpus lives in process; Redis is gone

School data is about 1,570 read-only rows that change when a new federal release is loaded. Every
ranking request needs all of them. The API loads one immutable snapshot from Postgres at startup
and computes over it. Postgres remains the source of truth and holds the only mutable state.
Redis was a second copy of a small table with invalidation to maintain. Numbers are in
`docs/performance.md`.

*Revisit when* the corpus no longer fits comfortably in memory, or data must change without a
restart.

## D9. School ids are federal ids

A school's id is its IPEDS `UNITID`. The first version used row numbers that changed on every
reseed, which would have silently repointed saved lists and shared links at other schools.

## D10. No accounts. A sync code instead

Most users are minors, and the data is sensitive: family income, test scores, aid offers. The
app works with nothing but the browser. A student who wants a second device gets a random
128-bit sync code. The server stores only a hash of it next to the list, so a leaked database
does not contain working codes, and there is no email to lose or breach. The cost is that a lost
code cannot be recovered, which the UI says plainly.

Writes carry the version they were based on, so two devices cannot silently overwrite each other.
When they do collide, the browser merges three ways, using the last copy it exchanged with the
server: a change made on one side wins, a school removed here but edited there is kept, and notes
edited on both keep both texts. If the same field changed on both, this device wins. The merge is a
pure function with its own tests (`apps/web/lib/sync.ts`).

*The alternative* was last-write-wins, which is less code and loses a student's notes the first time
they edit on a phone and a laptop on the same day.

## D11. Share links never reach the server

A shared list is compressed into the URL fragment, the part after `#`, which browsers do not send
to servers. Sharing needs no storage, no expiry, and no access control. Scores, income, notes,
and aid offers are left out of the link. Someone adding schools from a shared list gets them as
"Considering", because the sender's application status is not theirs.

## D12. Award letters are compared in the browser

Comparing aid offers is arithmetic, and the inputs are a family's finances. It runs on the
device, so there is nothing to protect on a server. This replaced two endpoints and the tables
behind them.

## D13. Counting visitors without tracking them

Usage counts are worth having; profiles of teenagers are not. A visitor is a keyed hash of IP
address and browser that changes daily, so visits can be counted within a day but not linked
across days. There are no cookies and no third-party scripts.

The cost is undercounting: thirty identical Chromebooks behind one school address look like one
visitor. An honest undercount is better than an identifier.

## D14. Tests run against the real thing

Playwright used to run against 235 lines of mocked responses, which had drifted from the API
before. The dataset is committed and deterministic, so end-to-end tests now run against the real
API, database, and corpus.

## D15. The page sits in a keyed fragment, and address changes wait a tick

About one slow first visit in 70 lost the server's page: React reported a hydration mismatch and
rebuilt the document, and the questions then stayed on "Loading your answers…" for good. It looked
like a flaky test. Recording what React expected when it gave up showed the same thing every time.
Next hands the layout a page whose code may still be downloading. When that page is the direct child
of a plain element, here `<main>`, React enters the element, pauses, and on the retry looks for
`<main>` inside itself.

So `app/layout.tsx` puts a keyed `<Fragment>` between them, which has no place in the HTML to lose.
With scripts delayed at random, failures went from 21 in 1,443 loads to none in 1,839. A mismatch can
still come from outside, such as an extension that edits the page, so `replaceAddress` in
`lib/utils.ts` waits until Next is listening before it changes the address. A test in
`tests/start.spec.ts` forces that case. The fragment can go once React fixes the retry.
