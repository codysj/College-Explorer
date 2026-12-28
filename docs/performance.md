# Performance

Measured on one Windows 11 laptop on 2026-12-27, with the load generator, API, and database on the
same machine. They compare designs. They do not predict production, and there is no production to
measure yet; [tasks.md](../tasks.md) says when to replace them.

## Ranking every college for one student

This is the request that matters: it runs on every search, and again each time a slider moves. Both
versions ranked the same 1,573 colleges. The old one queried Postgres and kept answers in Redis. The
new one computes over an in-process snapshot and keeps nothing.

| | Old, with Redis | New |
| --- | ---: | ---: |
| One client, a different student each time, p50 | 194 ms | **22 ms** |
| p95 | 210 ms | **27 ms** |
| Eight clients, different students, p50 | 1,206 ms | **182 ms** |
| p95 | 1,404 ms | **226 ms** |
| Throughput | 7 requests/s | **44 requests/s** |
| Eight clients, one student repeated, p50 | **127 ms** | 172 ms |
| Throughput | **62 requests/s** | 46 requests/s |

- **The cache helped only when the same student asked the same thing twice.** Two students almost
  never share a budget, home, major, score, and priorities, so real requests would rarely match. The
  last two rows are the best case for a cache, and there the old design is still faster.
- **One process is one core.** Eight clients wait in line, which is why p50 rises while throughput
  stays flat. Add processes, or on Lambda add instances, before optimizing the Python.
- The old API used the same data in the same Postgres, a warm Redis, and rate limiting off, from
  commit `65f0816`.

Two things hold the p95 down: percentiles are worked out once at startup, and the snapshot is taken out of Python's garbage collector (`gc.freeze`),
which otherwise rescans it every so often and delays whichever request is unlucky.

## Startup

About 1.3 s to import the application and 1.1 s to read the corpus from Postgres and prepare it. The
snapshot takes about 115 MB. This is the part of a Lambda cold start that the code controls; the
platform's share is unmeasured.

## Pages

A first visit to a production build on a simulated slow phone: 150 ms round trips, 1.6 Mbps, processor
slowed four times, empty cache. Median of five.

| Page | Largest content shown | Layout shift | Downloaded |
| --- | ---: | ---: | ---: |
| Front page | 1.2 s | 0.001 | 348 KB |
| Questions | 2.3 s | 0.000 | 362 KB |
| Explore | 1.0 s | 0.000 | 420 KB |
| A college | 1.3 s | 0.000 | 369 KB |

Google's "good" limits are 2.5 s and 0.1. The first run of this script found shifts of 0.144 on Explore
and 0.147 on the questions, from a prompt and a footer that arrived late; both now have their place in
the server's page.

## Repeat it

```bash
cd apps/web && npm run build && npm start      # then, in a second terminal:
node scripts/page-speed.mjs
```

```bash
python apps/api/scripts/load_test.py --scenario ranked --clients 1 --seconds 12
python apps/api/scripts/load_test.py --scenario ranked --clients 8 --seconds 12
python apps/api/scripts/load_test.py --scenario ranked --clients 8 --seconds 12 --repeat
```

Run one at a time, on an idle machine, against the API without `--reload`. The `ranked-v1` scenario
sends the same students to the old API.
