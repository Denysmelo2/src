// "Rate history" on the store page (handover 18/12/2026): a line per
// source over 90 days or since June, the best rate seen, and whether today
// is a good time to buy. Plain SVG, no chart library. Percentages and
// points per £1 never share an axis: points get their own small chart.
//
// The numbers come from store_rate_history (migrations 0064, 0065) through
// hooks/useStoreRateHistory.js (called by the page, passed as `history`);
// the sums live in lib/rateHistory.js.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LineChart as LineChartIcon, TrendingUp, Clock, Zap } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { trackEvent } from '@/lib/observability';
import {
  RANGES,
  bestSeen,
  bestSeenLine,
  boostLine,
  formatDay,
  formatRate,
  hasChanges,
  pickLines,
  rangeStart,
  routeSourceKeys,
  sliceFrom,
  sourceLabel,
  todayVsBest,
  daysBefore,
  historyFootnote,
} from '@/lib/rateHistory';

// Categorical slots, defined in index.css for the light and dark themes
// (validated with the dataviz palette check, 18/12/2026).
const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)'];


/** Every day from `from` to `to`, inclusive. */
function dayList(from, to) {
  const out = [];
  for (let d = from; d <= to; d = daysBefore(d, -1)) out.push(d);
  return out;
}

function niceMax(v) {
  if (!(v > 0)) return 1;
  const raw = v * 1.1;
  const step = raw <= 5 ? 1 : raw <= 10 ? 2 : raw <= 25 ? 5 : raw <= 50 ? 10 : 25;
  return Math.ceil(raw / step) * step;
}

/**
 * One chart: step lines on a shared x (days) and one y axis for `lines`
 * (all in one unit). Hover or touch shows the day and every line's value.
 */
function HistoryChart({ lines, days, colorOf, label, height = 160 }) {
  const W = 600;
  const H = height;
  const wrap = useRef(null);
  const [hover, setHover] = useState(null);

  const yMax = niceMax(Math.max(...lines.flatMap((l) => l.points.map((p) => p.rate))));
  const n = days.length;
  const x = (i) => (n <= 1 ? W / 2 : (i / (n - 1)) * W);
  const y = (v) => H - (v / yMax) * H;
  const index = useMemo(() => new Map(days.map((d, i) => [d, i])), [days]);

  const path = (pts) => {
    let d = '';
    let prev = null;
    for (const p of pts) {
      const i = index.get(p.day);
      if (i === undefined) continue;
      const px = x(i);
      const py = y(p.rate);
      if (prev === null || i !== prev.i + 1) d += `M${px},${py}`;
      else d += `H${px}V${py}`;
      prev = { i };
    }
    return d;
  };

  const valueOn = (line, day) => line.points.find((p) => p.day === day) || null;

  const onMove = (e) => {
    const box = wrap.current?.getBoundingClientRect();
    if (!box || n === 0) return;
    const f = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    setHover(Math.round(f * (n - 1)));
  };

  const hoverDay = hover === null ? null : days[hover];
  const ticks = [0, yMax / 2, yMax];

  return (
    <figure className="space-y-1">
      <figcaption className="text-xs font-medium text-muted-foreground">{label}</figcaption>
      <div className="flex gap-2">
        <div className="relative w-12 shrink-0 text-[10px] text-muted-foreground" style={{ height: H }} aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: `${(1 - t / yMax) * 100}%` }}>
              {lines[0].unit === 'points' ? String(Math.round(t * 10) / 10) : `${Math.round(t * 10) / 10}%`}
            </span>
          ))}
        </div>
        <div
          ref={wrap}
          className="relative flex-1 select-none"
          style={{ height: H, touchAction: 'pan-y' }}
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHover(null)}
          role="img"
          aria-label={`${label}: ${lines.map((l) => sourceLabel(l)).join(', ')}`}
        >
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
            {ticks.map((t) => (
              <line key={t} x1="0" x2={W} y1={y(t)} y2={y(t)} stroke="hsl(var(--border))" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            ))}
            {lines.map((l) => (
              <path
                key={l.key}
                d={path(l.points)}
                fill="none"
                stroke={colorOf(l)}
                strokeWidth="2"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          {hoverDay && (
            <>
              <div
                className="pointer-events-none absolute top-0 bottom-0 w-px bg-muted-foreground/60"
                style={{ left: `${(x(hover) / W) * 100}%` }}
              />
              {lines.map((l) => {
                const v = valueOn(l, hoverDay);
                if (!v) return null;
                return (
                  <span
                    key={l.key}
                    className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card"
                    style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(v.rate) / H) * 100}%`, background: colorOf(l) }}
                  />
                );
              })}
              <div
                className={cn(
                  'pointer-events-none absolute top-1 z-10 rounded-md border bg-popover px-2 py-1.5 text-xs text-popover-foreground shadow-md',
                  hover > n / 2 ? '-translate-x-full -ml-2' : 'ml-2'
                )}
                style={{ left: `${(x(hover) / W) * 100}%` }}
              >
                <div className="font-semibold">{formatDay(hoverDay)}</div>
                {lines.map((l) => {
                  const v = valueOn(l, hoverDay);
                  return (
                    <div key={l.key} className="flex items-center gap-1.5 whitespace-nowrap">
                      <span className="inline-block h-2 w-2 rounded-full" style={{ background: colorOf(l) }} />
                      {sourceLabel(l)}: {v ? formatRate(v.rate, l) : '—'}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
      <div className="ml-14 flex justify-between text-[10px] text-muted-foreground" aria-hidden="true">
        <span>{formatDay(days[0])}</span>
        <span>{formatDay(days[n - 1])}</span>
      </div>
    </figure>
  );
}

/** `routes`: today's strategies for this store (lib/strategies.js), best first. */
export function RateHistory({ store, routes, history }) {
  // The page reads the history once (hooks/useStoreRateHistory) and shares
  // it with the rate alert box (its suggested level).
  const { sources, today, firstPhotoDay, loading, failed } = history;
  // Every rate is photographed once a day since 0067; before the first
  // photo only boosts were recorded.
  const footnote = historyFootnote(firstPhotoDay);
  const [range, setRange] = useState('90d');

  const loaded = !loading && !failed;
  const sentView = useRef(null);
  useEffect(() => {
    if (loaded && store?.id && sentView.current !== store.id) {
      sentView.current = store.id;
      trackEvent('rate_history_view', { store_id: store.id });
    }
  }, [loaded, store?.id]);

  // The lines are chosen once, on the whole history, so a line keeps its
  // colour when the period changes.
  const lines = useMemo(() => pickLines(sources, routeSourceKeys(routes)), [sources, routes]);
  const colorOf = useMemo(() => {
    const map = new Map(lines.map((l, i) => [l.key, SERIES[i % SERIES.length]]));
    return (l) => map.get(l.key);
  }, [lines]);

  if (loading) {
    return <p className="text-sm text-muted-foreground">Loading rate history…</p>;
  }
  if (failed || sources.length === 0) return null;

  const title = (
    <CardTitle className="text-lg flex items-center gap-2">
      <LineChartIcon className="w-5 h-5 text-primary" />
      Rate history
    </CardTitle>
  );

  if (!hasChanges(sources)) {
    return (
      <Card>
        <CardHeader className="pb-2">{title}</CardHeader>
        <CardContent className="space-y-2">
          <p className="text-sm">No rate changes recorded since June.</p>
          <p className="text-xs text-muted-foreground">{footnote}</p>
        </CardContent>
      </Card>
    );
  }

  const from = rangeStart(range, today);
  const shown = sliceFrom(lines, from);
  const days = dayList(from, today);
  const pct = shown.filter((l) => l.unit === 'pct');
  const pts = shown.filter((l) => l.unit === 'points');
  const best = bestSeen(sliceFrom(sources, from));
  const verdict = todayVsBest(sources, today);
  const boosts = boostLine(sources, today);

  const pick = (id) => {
    if (id === range) return;
    setRange(id);
    trackEvent('rate_history_range', { store_id: store.id, range: id });
  };

  return (
    <Card>
      <CardHeader className="pb-2 flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        {title}
        <div className="flex gap-1" role="group" aria-label="Period">
          {RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => pick(r.id)}
              aria-pressed={range === r.id}
              className={cn(
                'text-xs font-semibold px-3 py-1.5 rounded-lg border transition-colors',
                range === r.id ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:text-foreground'
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5 text-sm">
          {verdict && (
            <p className="flex items-start gap-2">
              {verdict.kind === 'good' ? (
                <TrendingUp className="w-4 h-4 mt-0.5 shrink-0 text-primary" />
              ) : (
                <Clock className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground" />
              )}
              <span>{verdict.text}</span>
            </p>
          )}
          {boosts && (
            <p className="flex items-start gap-2 text-muted-foreground">
              <Zap className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{boosts}</span>
            </p>
          )}
          {best && <p className="font-medium">{bestSeenLine(best)}</p>}
        </div>

        {pct.length > 0 && <HistoryChart lines={pct} days={days} colorOf={colorOf} label="Cashback and gift cards (%)" />}
        {pts.length > 0 && (
          <HistoryChart lines={pts} days={days} colorOf={colorOf} label="Points per £1" height={pct.length ? 100 : 160} />
        )}

        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {shown.map((l) => {
            const last = l.points[l.points.length - 1];
            return (
              <li key={l.key} className="flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-4 rounded-full" style={{ background: colorOf(l) }} />
                <span className="font-medium">{sourceLabel(l)}</span>
                <span className="text-muted-foreground">
                  {last.day === today ? `today ${formatRate(last.rate, l)}` : `${formatRate(last.rate, l)} on ${formatDay(last.day)}`}
                </span>
              </li>
            );
          })}
        </ul>

        <details className="text-xs">
          <summary className="cursor-pointer text-primary font-medium">See the numbers</summary>
          <table className="mt-2 w-full text-left">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 pr-2 font-medium">Source</th>
                <th className="py-1 pr-2 font-medium">Latest</th>
                <th className="py-1 pr-2 font-medium">Highest</th>
                <th className="py-1 font-medium">Lowest</th>
              </tr>
            </thead>
            <tbody>
              {sliceFrom(sources, from).map((s) => {
                const rates = s.points.map((p) => p.rate);
                const last = s.points[s.points.length - 1];
                return (
                  <tr key={s.key} className="border-t">
                    <td className="py-1 pr-2">{sourceLabel(s)}</td>
                    <td className="py-1 pr-2">
                      {formatRate(last.rate, s)}
                      {last.day !== today && <span className="text-muted-foreground"> ({formatDay(last.day)})</span>}
                    </td>
                    <td className="py-1 pr-2">{formatRate(Math.max(...rates), s)}</td>
                    <td className="py-1">{formatRate(Math.min(...rates), s)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </details>

        <p className="text-[11px] text-muted-foreground">{footnote}</p>
      </CardContent>
    </Card>
  );
}
