"""Measure latency and throughput of the read path against a running API.

    python apps/api/scripts/load_test.py --base-url http://127.0.0.1:8000 --seconds 15 --clients 16

Every ranked request comes from a different made-up student, because that is what real traffic
looks like: two students rarely share a budget, home, major, and priorities. --repeat sends one
student over and over instead, which is the best case for any response cache.

Closed loop: each client waits for its answer before asking again, so throughput and latency
describe the same moment. Run it from the same machine as the API and it measures the API, not
the network. Rate limiting only covers write endpoints, so it does not interfere.
"""

import argparse
import asyncio
import random
import statistics
import time

import httpx

STATES = ["CA", "TX", "NY", "OH", "FL", "GA", "WA", "MT", "MS", "MA"]
ZIP3 = {"CA": "941", "TX": "787", "NY": "100", "OH": "432", "FL": "331", "GA": "303", "WA": "981", "MT": "598", "MS": "392", "MA": "021"}
MAJORS = ["computer-science", "nursing", "psychology", "biology", "mechanical-engineering", None]
INCOMES = ["0-30k", "30-48k", "48-75k", "75-110k", "110k+"]


def ranked(rng: random.Random) -> tuple[str, str, dict]:
    state = rng.choice(STATES)
    student = {
        "home_state": state,
        "home_zip3": ZIP3[state],
        "major": rng.choice(MAJORS),
        "income": rng.choice(INCOMES),
        "max_annual_cost": rng.randrange(8_000, 60_000, 500),
        "sat": rng.randrange(900, 1600, 10),
        "weights": {key: rng.randint(0, 4) for key in ("cost", "academics", "outcomes", "admissions", "location", "campus")},
    }
    return "POST", "/search", {"student": student, "filters": {}, "page": rng.randint(1, 3)}


def ranked_v1(rng: random.Random) -> tuple[str, str, dict]:
    """The same student in the pre-v2 API's terms, for the before/after comparison."""
    student = ranked(rng)[2]["student"]
    return "POST", "/rankings", {
        "preferences": {
            "intended_major": {"computer-science": "Computer Science", "nursing": "Health Professions"}.get(student["major"] or "", "Biology"),
            "home_state": student["home_state"],
            "max_annual_cost": student["max_annual_cost"],
            "weights": {key: value / 4 for key, value in student["weights"].items()},
            "constraints": {"preferred_states": [student["home_state"]]},
        },
        "filters": {"page": rng.randint(1, 3), "page_size": 20},
    }


SCENARIOS = {"ranked": ranked, "ranked-v1": ranked_v1}


async def client_loop(http: httpx.AsyncClient, make, rng: random.Random, repeat: bool, deadline: float, out: list, errors: list) -> None:
    fixed = make(random.Random(0))
    while time.perf_counter() < deadline:
        method, path, body = fixed if repeat else make(rng)
        started = time.perf_counter()
        try:
            response = await http.request(method, path, json=body)
            ok = response.status_code == 200
        except httpx.HTTPError:
            ok = False
        (out if ok else errors).append((time.perf_counter() - started) * 1000)


async def run(args: argparse.Namespace) -> None:
    make, samples, errors = SCENARIOS[args.scenario], [], []
    limits = httpx.Limits(max_connections=args.clients)
    async with httpx.AsyncClient(base_url=args.base_url, limits=limits, timeout=30) as http:
        await asyncio.gather(*(http.request(*make(random.Random(n))[:2], json=make(random.Random(n))[2]) for n in range(args.clients)))
        started = time.perf_counter()
        await asyncio.gather(*(
            client_loop(http, make, random.Random(1000 + n), args.repeat, started + args.seconds, samples, errors)
            for n in range(args.clients)
        ))
        elapsed = time.perf_counter() - started
    if not samples:
        raise SystemExit(f"No successful responses ({len(errors)} errors).")
    cuts = statistics.quantiles(samples, n=100)
    print(
        f"{args.scenario}{' repeat' if args.repeat else ''} clients={args.clients} n={len(samples)} errors={len(errors)} "
        f"rps={len(samples) / elapsed:.0f} p50={cuts[49]:.0f}ms p95={cuts[94]:.0f}ms p99={cuts[98]:.0f}ms max={max(samples):.0f}ms"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--scenario", choices=SCENARIOS, default="ranked")
    parser.add_argument("--seconds", type=float, default=15)
    parser.add_argument("--clients", type=int, default=16)
    parser.add_argument("--repeat", action="store_true", help="Send one identical request, the best case for a cache.")
    asyncio.run(run(parser.parse_args()))
