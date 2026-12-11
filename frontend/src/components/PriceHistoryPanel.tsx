import { useEffect, useMemo, useState } from 'react';
import { BarChart3, Calendar, Info } from 'lucide-react';
import { useCatalogue } from '../hooks/useCatalogue';
import { getProductObservations } from '../lib/db';
import { computeHistoryStats, type HistoryWindowDays } from '../lib/historyStats';
import { formatINR, formatObservationDate, parseValidDate } from '../lib/validation';
import type { LocalPriceObservation } from '../types';

interface PriceHistoryPanelProps {
  productId: string;
  productName: string;
}

export function PriceHistoryPanel({ productId, productName }: PriceHistoryPanelProps) {
  const { observationVersion } = useCatalogue();
  const [observations, setObservations] = useState<LocalPriceObservation[]>([]);
  const [windowDays, setWindowDays] = useState<HistoryWindowDays>(30);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [mountDate] = useState<Date>(() => new Date());

  useEffect(() => {
    let active = true;
    void getProductObservations(productId).then((rows) => {
      if (active) setObservations(rows.filter(row => row.sourceType === 'verified_retailer' && row.verificationStatus === 'verified'));
    });
    return () => {
      active = false;
    };
  }, [productId, observationVersion]);

  // Use the latest stored valid observation as reference anchor if all observations predate today
  const anchorDate = useMemo(() => {
    const validTimestamps = observations
      .map((o) => parseValidDate(o.observedAt)?.getTime())
      .filter((t): t is number => typeof t === 'number');
    if (validTimestamps.length === 0) return mountDate;
    const maxTs = Math.max(...validTimestamps);
    return maxTs < mountDate.getTime() - 90 * 86400000 ? new Date(maxTs) : mountDate;
  }, [observations, mountDate]);

  const stats = useMemo(
    () => computeHistoryStats(observations, windowDays, anchorDate),
    [observations, windowDays, anchorDate]
  );

  const chartGeometry = useMemo(() => {
    if (stats.points.length === 0) return null;
    const width = 560;
    const height = 160;
    const padX = 24;
    const padY = 20;
    const minP = stats.lowestPrice ?? 0;
    const maxP = stats.highestPrice ?? minP;
    const range = Math.max(1, maxP - minP);

    const coords = stats.points.map((pt, idx) => {
      const x =
        stats.points.length === 1
          ? width / 2
          : padX + (idx / (stats.points.length - 1)) * (width - padX * 2);
      const y = height - padY - ((pt.price - minP) / range) * (height - padY * 2);
      return { ...pt, x, y };
    });

    const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    return { width, height, coords, polyline };
  }, [stats]);

  const inspectedPoint =
    hoveredIdx !== null && stats.points[hoveredIdx]
      ? stats.points[hoveredIdx]
      : stats.points[stats.points.length - 1] ?? null;

  return (
    <section className="rounded-3xl border border-olive-200 bg-white p-6 shadow-luxury-card space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-olive-700 uppercase">
            <BarChart3 className="h-4 w-4 text-terracotta-500" />
            Stored Price History
          </div>
          <h3 className="font-editorial mt-1 text-2xl font-bold text-olive-950">
            Observed INR Timeline for {productName}
          </h3>
        </div>

        <div className="inline-flex rounded-xl border border-olive-200 bg-ivory-100 p-1">
          {([7, 30, 90] as const).map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => {
                setWindowDays(days);
                setHoveredIdx(null);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition price-numeric ${
                windowDays === days
                  ? 'bg-olive-800 text-ivory'
                  : 'text-olive-700 hover:bg-ivory-200'
              }`}
            >
              {days}D
            </button>
          ))}
        </div>
      </div>

      {stats.observationCount === 0 ? (
        <div className="rounded-2xl border border-dashed border-olive-300 bg-ivory-100/70 p-8 text-center">
          <Calendar className="mx-auto h-6 w-6 text-terracotta-500" />
          <p className="font-editorial mt-2 text-xl font-semibold text-olive-900">
            No historical observations in the {windowDays}-day window
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs text-olive-700">
            PriceWise Beauty never generates artificial chart data. Log a manual price observation
            above or import historical records to populate this chart.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-olive-200 bg-ivory-100/70 p-3.5">
              <p className="text-[11px] font-semibold text-olive-700 uppercase">Lowest Recorded</p>
              <p className="price-numeric mt-1 text-xl font-bold text-olive-900">
                {formatINR(stats.lowestPrice)}
              </p>
            </div>
            <div className="rounded-2xl border border-olive-200 bg-ivory-100/70 p-3.5">
              <p className="text-[11px] font-semibold text-olive-700 uppercase">Average Recorded</p>
              <p className="price-numeric mt-1 text-xl font-bold text-olive-900">
                {formatINR(stats.averagePrice)}
              </p>
            </div>
            <div className="rounded-2xl border border-olive-200 bg-ivory-100/70 p-3.5">
              <p className="text-[11px] font-semibold text-olive-700 uppercase">Highest Recorded</p>
              <p className="price-numeric mt-1 text-xl font-bold text-terracotta-700">
                {formatINR(stats.highestPrice)}
              </p>
            </div>
          </div>

          {chartGeometry && (
            <div className="rounded-2xl border border-olive-200/80 bg-ivory-50 p-4">
              {inspectedPoint && (
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-olive-800">
                  <span>
                    Selected: <strong className="price-numeric">{formatINR(inspectedPoint.price)}</strong> on{' '}
                    <strong>{inspectedPoint.retailer}</strong>
                  </span>
                  <span className="price-numeric text-olive-600">
                    {formatObservationDate(inspectedPoint.dateIso)}
                  </span>
                </div>
              )}

              <svg
                viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
                className="h-44 w-full overflow-visible"
                role="img"
                aria-label={`${windowDays}-day price history chart`}
              >
                <line
                  x1="24"
                  y1={chartGeometry.height - 20}
                  x2={chartGeometry.width - 24}
                  y2={chartGeometry.height - 20}
                  stroke="var(--line)"
                  strokeDasharray="4 4"
                />
                {chartGeometry.coords.length >= 2 && (
                  <polyline
                    fill="none"
                    stroke="var(--ink)"
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={chartGeometry.polyline}
                  />
                )}
                {chartGeometry.coords.map((pt, idx) => (
                  <g key={pt.id}>
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={hoveredIdx === idx ? 7 : 5}
                      fill={hoveredIdx === idx ? 'var(--clay)' : 'var(--ink)'}
                      stroke="var(--surface)"
                      strokeWidth="2"
                      className="cursor-pointer transition-all"
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onFocus={() => setHoveredIdx(idx)}
                      tabIndex={0}
                      aria-label={`${formatINR(pt.price)} at ${pt.retailer} on ${formatObservationDate(pt.dateIso)}`}
                    />
                  </g>
                ))}
              </svg>
            </div>
          )}

          <div className="flex items-center gap-2 text-[11px] text-olive-600">
            <Info className="h-3.5 w-3.5 shrink-0 text-terracotta-500" />
            <span>
              Computed strictly from {stats.observationCount} verified in-stock retailer
              observations ending {formatObservationDate(anchorDate)}.
            </span>
          </div>
        </>
      )}
    </section>
  );
}

