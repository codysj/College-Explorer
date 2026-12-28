"use client";

import { geoAlbersUsa } from "d3-geo";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";

import { SaveButton } from "@/components/list-actions";
import { BandBadge } from "@/components/ui/data";
import { FitMark } from "@/components/ui/fit-mark";
import { IconButton, LinkButton } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/states";
import { BAND_LABEL, count, money, percent, schoolHref } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useWorkspaceValue } from "@/lib/workspace";
import type { Band, MapPoint, SearchResponse, StudentProfile } from "@/types/api";

import { useSearch } from "./hooks";
import { priceBasis } from "./results";
import { LAND, MAP_HEIGHT, MAP_WIDTH, STATE_BORDERS } from "./us-outline";

const project = geoAlbersUsa().scale(1300).translate([487.5, 305]);
const RATIO = MAP_HEIGHT / MAP_WIDTH;
const CLOSEST = 60;
const BANDS: Band[] = ["likely", "target", "reach", "unknown"];
const DOT: Record<Band, string> = { likely: "fill-likely", target: "fill-target", reach: "fill-reach", unknown: "fill-line" };
const SWATCH: Record<Band, string> = { likely: "bg-likely", target: "bg-target", reach: "bg-reach", unknown: "bg-line" };

type Placed = MapPoint & { x: number; y: number };
/** The part of the map in view. The height follows from the width. */
type Box = { x: number; y: number; w: number };

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const inside = ({ x, y, w }: Box): Box => {
  const width = clamp(w, CLOSEST, MAP_WIDTH);
  return { x: clamp(x, 0, MAP_WIDTH - width), y: clamp(y, 0, (MAP_WIDTH - width) * RATIO), w: width };
};

/** The whole country, or closer when every match is in one part of it. */
function frame(points: Placed[]): Box {
  if (!points.length) return { x: 0, y: 0, w: MAP_WIDTH };
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const w = Math.max(right - left, (bottom - top) / RATIO, 80) * 1.3;
  if (w > MAP_WIDTH * 0.75) return { x: 0, y: 0, w: MAP_WIDTH };
  return inside({ x: (left + right - w) / 2, y: (top + bottom - w * RATIO) / 2, w });
}

const Dots = memo(function Dots({ points, unit, saved }: { points: Placed[]; unit: number; saved: number[] }) {
  const radius = (points.length > 600 ? 3.5 : points.length > 150 ? 4.5 : 6) * unit;
  return (
    // Best matches are drawn last, on top.
    <g strokeWidth={unit}>
      {points.toReversed().map(({ school_id, x, y, band }) => {
        const mine = saved.includes(school_id);
        return <circle key={school_id} cx={x} cy={y} r={mine ? radius * 1.4 : radius} strokeWidth={mine ? unit * 2.5 : unit} className={cn(DOT[band], mine ? "stroke-pen" : "stroke-paper")} />;
      })}
    </g>
  );
});

export default function CollegeMap({ points, total, home, student }: {
  points: MapPoint[];
  total: number;
  home: SearchResponse["home"];
  student: StudentProfile | null;
}) {
  const placed = useMemo<Placed[]>(
    () => points.flatMap((point) => {
      const at = project([point.longitude, point.latitude]);
      return at ? [{ ...point, x: at[0], y: at[1] }] : [];
    }),
    [points],
  );
  const fitted = useMemo(() => frame(placed), [placed]);
  const [moved, setMoved] = useState<Box | null>(null);
  const [picked, setPicked] = useState(0);
  const [hovered, setHovered] = useState<Placed | null>(null);
  const [shown, setShown] = useState(placed);
  if (shown !== placed) {
    // A new search: start again from its own view and its best match.
    setShown(placed);
    setMoved(null);
    setPicked(0);
    setHovered(null);
  }
  const box = moved ?? fitted;
  const current = placed[picked] as Placed | undefined;
  const savedList = useWorkspaceValue((ws) => ws.list);
  const saved = useMemo(() => savedList.map((item) => item.school_id), [savedList]);

  const svg = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(MAP_WIDTH);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width || MAP_WIDTH));
    observer.observe(svg.current!);
    return () => observer.disconnect();
  }, []);
  /** Map units in one screen pixel, so dots keep their size at every zoom. */
  const unit = box.w / width;

  const zoom = (factor: number) => {
    const w = clamp(box.w * factor, CLOSEST, MAP_WIDTH);
    const visible = current && current.x > box.x && current.x < box.x + box.w && current.y > box.y && current.y < box.y + box.w * RATIO;
    const center = visible ? current : { x: box.x + box.w / 2, y: box.y + (box.w * RATIO) / 2 };
    setMoved(inside({ x: center.x - w / 2, y: center.y - (w * RATIO) / 2, w }));
  };

  /** Steps through the matches in order, bringing the next one into view. */
  const step = (by: number) => {
    const next = (picked + by + placed.length) % placed.length;
    const { x, y } = placed[next];
    setPicked(next);
    if (x < box.x || x > box.x + box.w || y < box.y || y > box.y + box.w * RATIO) {
      setMoved(inside({ x: x - box.w / 2, y: y - (box.w * RATIO) / 2, w: box.w }));
    }
  };

  const nearest = (event: PointerEvent, within: number) => {
    const rect = svg.current!.getBoundingClientRect();
    const x = box.x + (event.clientX - rect.left) * unit;
    const y = box.y + (event.clientY - rect.top) * unit;
    let best = -1;
    let closest = within * unit;
    placed.forEach((point, index) => {
      const away = Math.hypot(point.x - x, point.y - y);
      if (away < closest) [best, closest] = [index, away];
    });
    return best;
  };

  const drag = useRef<{ x: number; y: number; from: Box; moved: boolean } | null>(null);
  const onPointerMove = (event: PointerEvent) => {
    const start = drag.current;
    if (!start) {
      if (event.pointerType === "mouse") setHovered(placed[nearest(event, 12)] ?? null);
      return;
    }
    const [dx, dy] = [event.clientX - start.x, event.clientY - start.y];
    if (!start.moved && Math.hypot(dx, dy) < 5) return;
    start.moved = true;
    setHovered(null);
    if (start.from.w < MAP_WIDTH) setMoved(inside({ ...start.from, x: start.from.x - dx * unit, y: start.from.y - dy * unit }));
  };
  const onPointerUp = (event: PointerEvent) => {
    const start = drag.current;
    drag.current = null;
    if (!start || start.moved) return;
    const index = nearest(event, event.pointerType === "mouse" ? 14 : 24);
    if (index >= 0) setPicked(index);
  };

  const homeAt = home && project([home.longitude, home.latitude]);
  const missing = total - placed.length;
  const tally = (band: Band) => placed.filter((point) => point.band === band).length;

  return (
    <div className="grid gap-x-8 gap-y-5 border-t border-ink pt-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="min-w-0">
        <div className="relative">
          <svg
            ref={svg}
            role="img"
            aria-label={`Map of ${count(placed.length)} colleges. The buttons beside it step through them one at a time.`}
            viewBox={`${box.x} ${box.y} ${box.w} ${box.w * RATIO}`}
            // Until it is moved by hand, a finger on the map still scrolls the page.
            style={{ touchAction: moved && box.w < MAP_WIDTH ? "none" : "pan-y" }}
            className="block aspect-[975/610] w-full cursor-pointer select-none"
            onPointerDown={(event) => {
              drag.current = { x: event.clientX, y: event.clientY, from: box, moved: false };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => { drag.current = null; }}
            onPointerLeave={() => setHovered(null)}
          >
            <path d={LAND} className="fill-wash stroke-line" strokeWidth={unit * 0.75} />
            <path d={STATE_BORDERS} className="fill-transparent stroke-rule" strokeWidth={unit} />
            <Dots points={placed} unit={unit} saved={saved} />
            {current && <circle cx={current.x} cy={current.y} r={9 * unit} strokeWidth={3 * unit} className="fill-transparent stroke-pen" />}
            {homeAt && (
              <g transform={`translate(${homeAt[0]} ${homeAt[1]}) scale(${unit})`}>
                {/* Stands above the spot, so a college close to home is not hidden under it. */}
                <path d="M0 0V-9M-8-16L0-24L8-16M-5.5-18V-9H5.5V-18" className="fill-paper stroke-pen" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
                <text x={13} y={-12} className="fill-pen stroke-paper font-sans text-xs font-bold" strokeWidth={4} paintOrder="stroke">Home</text>
              </g>
            )}
          </svg>
          {hovered && (
            <p
              aria-hidden
              className="pointer-events-none absolute z-10 w-max max-w-56 -translate-x-1/2 -translate-y-full rounded border border-rule bg-paper px-2.5 py-1.5 text-sm shadow-float"
              style={{ left: clamp((hovered.x - box.x) / unit, 112, width - 112), top: Math.max(56, (hovered.y - box.y) / unit - 12) }}
            >
              <span className="block font-semibold leading-snug">{hovered.name}</span>
              <span className="text-ink-soft">{BAND_LABEL[hovered.band]}{hovered.fit !== null && ` · Fit ${hovered.fit}`}</span>
            </p>
          )}
          <div className="absolute right-0 top-0 flex flex-col rounded border border-rule bg-paper">
            <IconButton label="Zoom in" disabled={box.w <= CLOSEST} onClick={() => zoom(0.5)}><ZoomIn aria-hidden className="size-5" /></IconButton>
            <IconButton label="Zoom out" disabled={box.w >= MAP_WIDTH} onClick={() => zoom(2)}><ZoomOut aria-hidden className="size-5" /></IconButton>
          </div>
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {BANDS.filter(tally).map((band) => (
            <li key={band} className="flex items-center gap-2"><i aria-hidden className={cn("size-2.5 rounded-full", SWATCH[band])} />{BAND_LABEL[band]} <span className="tabular-nums text-ink-soft">{count(tally(band))}</span></li>
          ))}
        </ul>
        {missing > 0 && (
          <p className="mt-2 text-sm text-ink-soft">
            {count(missing)} {missing === 1 ? "college isn’t" : "colleges aren’t"} on the map, which covers the 50 states and DC but not Puerto Rico, Guam, or the US Virgin Islands.
          </p>
        )}
      </div>
      {current && <PointCard point={current} position={picked + 1} of={placed.length} onStep={step} student={student} />}
    </div>
  );
}

/** The chosen college, with buttons to walk through the rest by keyboard, touch, or screen reader. */
function PointCard({ point, position, of, onStep, student }: { point: Placed; position: number; of: number; onStep: (by: number) => void; student: StudentProfile | null }) {
  const { data } = useSearch({ filters: { school_ids: [point.school_id] }, student, page_size: 1 });
  const school = data?.results.find((result) => result.school_id === point.school_id);
  return (
    <section aria-label="Chosen college" className="lg:border-l lg:border-rule lg:pl-8">
      <div className="flex items-center justify-between border-b border-rule pb-1">
        <p className="text-sm tabular-nums text-ink-soft">{count(position)} of {count(of)}</p>
        <div className="-mr-3 flex">
          <IconButton label="Previous college" disabled={of < 2} onClick={() => onStep(-1)}><ChevronLeft aria-hidden className="size-5" /></IconButton>
          <IconButton label="Next college" disabled={of < 2} onClick={() => onStep(1)}><ChevronRight aria-hidden className="size-5" /></IconButton>
        </div>
      </div>
      <div aria-live="polite" className="min-h-48 pt-4">
        <h3 className="font-semibold">{point.name}</h3>
        {school ? (
          <>
            <p className="text-sm text-ink-soft">{school.city}, {school.state}</p>
            <p className="mt-3"><strong className="font-display text-xl tabular-nums">{money(school.cost.amount)}</strong>{school.cost.amount !== null && <span className="text-sm text-ink-soft"> a year, {priceBasis(school, student).text}</span>}</p>
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"><BandBadge band={school.chance.band} />{school.graduation_rate !== null && <span>{percent(school.graduation_rate)} graduate</span>}</p>
            {school.fit && <FitMark fit={school.fit} className="mt-4" />}
          </>
        ) : (
          <div className="mt-2 space-y-3"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-7 w-2/3" /><Skeleton className="h-6 w-1/2" /></div>
        )}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <LinkButton href={schoolHref(school ?? point)} variant="primary" size="sm">See this college</LinkButton>
        <SaveButton school={point} />
      </div>
    </section>
  );
}
