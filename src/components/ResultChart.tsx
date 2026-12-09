import React, { useState } from 'react';

export interface ChartDatum {
  label: string;
  value: number;
  secondaryValue?: number;
  secondaryLabel?: string;
  lowerBound?: number | null;
  upperBound?: number | null;
  isAnomaly?: boolean;
  isEstimate?: boolean;
}

export interface ResultChartProps {
  title: string;
  type: 'line' | 'bar' | 'pie' | 'histogram' | 'scatter' | 'forecast' | 'anomaly';
  data: ChartDatum[];
  isCurrency?: boolean;
  valueLabel?: string;
  secondaryLabel?: string;
  height?: number;
  onSelectPoint?: (datum: ChartDatum) => void;
}

function formatMetric(value: number, isCurrency: boolean): string {
  if (isCurrency) {
    return `$${value.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return value.toLocaleString('en-US');
}

function formatCompactAxis(value: number, isCurrency: boolean): string {
  const prefix = isCurrency ? '$' : '';
  if (Math.abs(value) >= 1_000_000) return `${prefix}${(value / 1_000_000).toFixed(1)}M`;
  if (Math.abs(value) >= 1_000) return `${prefix}${(value / 1_000).toFixed(1)}k`;
  return `${prefix}${Math.round(value).toLocaleString('en-US')}`;
}

export const ResultChart: React.FC<ResultChartProps> = ({
  title,
  type,
  data,
  isCurrency = false,
  valueLabel = 'Value',
  secondaryLabel = 'X',
  height = 250,
  onSelectPoint,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (data.length === 0) return null;

  // 1. Horizontal Bar Chart
  if (type === 'bar') {
    const maxVal = Math.max(...data.map((d) => Math.abs(d.value)), 1);
    return (
      <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 backdrop-blur-sm">
        <div className="flex items-baseline justify-between gap-4 mb-4">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 capitalize">{valueLabel}</span>
        </div>
        <div className="space-y-3">
          {data.map((item, idx) => {
            const pct = Math.max(2, Math.round((Math.abs(item.value) / maxVal) * 1000) / 10);
            const isHovered = hoveredIdx === idx;
            const isNeg = item.value < 0;
            return (
              <div
                key={`${item.label}-${idx}`}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => onSelectPoint?.(item)}
                className={onSelectPoint ? 'cursor-pointer rounded-md p-1 -m-1 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors' : ''}
              >
                <div className="flex items-center justify-between gap-3 text-xs mb-1">
                  <span className="font-medium text-slate-800 dark:text-slate-200 truncate" title={item.label}>
                    {item.label}
                  </span>
                  <span className="font-mono text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap shrink-0">
                    {formatMetric(item.value, isCurrency)}
                    {item.secondaryLabel ? (
                      <span className="text-slate-400 dark:text-slate-500 ml-1.5">· {item.secondaryLabel}</span>
                    ) : null}
                  </span>
                </div>
                <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
                  <div
                    className={`h-full rounded-sm transition-all duration-150 ${
                      isNeg
                        ? 'bg-rose-500'
                        : isHovered
                          ? 'bg-gradient-to-r from-blue-500 to-violet-500'
                          : 'bg-gradient-to-r from-blue-600 to-indigo-500'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // 2. Pie / Donut Chart
  if (type === 'pie') {
    const positive = data.filter((d) => d.value > 0).slice(0, 7);
    const total = positive.reduce((s, d) => s + d.value, 0) || 1;
    const colors = ['#3b82f6', '#8b5cf6', '#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#6366f1'];
    let angle = -Math.PI / 2;
    const cx = 110;
    const cy = 110;
    const rOuter = 88;
    const rInner = 48;

    return (
      <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 backdrop-blur-sm">
        <div className="flex items-baseline justify-between gap-4 mb-4">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 capitalize">{valueLabel}</span>
        </div>
        <div className="flex flex-col sm:flex-row items-center gap-6">
          <svg viewBox="0 0 220 220" className="w-48 h-48 shrink-0" role="img" aria-label={title}>
            {positive.length === 1 && positive[0] ? (
              <g
                onMouseEnter={() => setHoveredIdx(0)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => onSelectPoint?.(positive[0]!)}
                className="cursor-pointer"
              >
                <circle cx={cx} cy={cy} r={rOuter} fill={colors[0]} />
                <circle cx={cx} cy={cy} r={rInner} fill="currentColor" className="text-white dark:text-slate-900" />
              </g>
            ) : (
              positive.map((item, idx) => {
                const share = item.value / total;
                const sweep = share * Math.PI * 2;
                const endAngle = angle + sweep;
                const x1 = cx + rOuter * Math.cos(angle);
                const y1 = cy + rOuter * Math.sin(angle);
                const x2 = cx + rOuter * Math.cos(endAngle);
                const y2 = cy + rOuter * Math.sin(endAngle);
                const ix1 = cx + rInner * Math.cos(endAngle);
                const iy1 = cy + rInner * Math.sin(endAngle);
                const ix2 = cx + rInner * Math.cos(angle);
                const iy2 = cy + rInner * Math.sin(angle);
                const largeArc = sweep > Math.PI ? 1 : 0;
                const dPath = `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L ${ix1.toFixed(1)} ${iy1.toFixed(1)} A ${rInner} ${rInner} 0 ${largeArc} 0 ${ix2.toFixed(1)} ${iy2.toFixed(1)} Z`;
                angle = endAngle;
                return (
                  <path
                    key={item.label}
                    d={dPath}
                    fill={colors[idx % colors.length]}
                    opacity={hoveredIdx === null || hoveredIdx === idx ? 1 : 0.45}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    onClick={() => onSelectPoint?.(item)}
                    className="cursor-pointer transition-opacity duration-150"
                  />
                );
              })
            )}
          </svg>
          <div className="flex-1 w-full space-y-2">
            {positive.map((item, idx) => {
              const pct = ((item.value / total) * 100).toFixed(1);
              return (
                <div
                  key={item.label}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => onSelectPoint?.(item)}
                  className={`flex items-center justify-between gap-3 text-xs py-1 px-2 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                    onSelectPoint ? 'cursor-pointer' : ''
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: colors[idx % colors.length] }}
                    />
                    <span className="truncate text-slate-700 dark:text-slate-200">{item.label}</span>
                  </div>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                    {formatMetric(item.value, isCurrency)} · {pct}%
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // 3. Histogram (5 bins over numeric values)
  if (type === 'histogram') {
    const vals = data.map((d) => d.value);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const binCount = Math.min(6, Math.max(3, Math.ceil(Math.sqrt(vals.length))));
    const span = Math.max(1, max - min);
    const binSize = span / binCount;
    const bins = Array.from({ length: binCount }, (_, idx) => {
      const lo = min + idx * binSize;
      const hi = lo + binSize;
      const count = vals.filter((v) => (idx === binCount - 1 ? v >= lo && v <= hi : v >= lo && v < hi)).length;
      return {
        label: `${formatCompactAxis(lo, isCurrency)} – ${formatCompactAxis(hi, isCurrency)}`,
        count,
      };
    });
    const maxCount = Math.max(...bins.map((b) => b.count), 1);

    return (
      <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 backdrop-blur-sm">
        <div className="flex items-baseline justify-between gap-4 mb-4">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">Distribution Histogram</span>
        </div>
        <div className="grid grid-cols-6 gap-2 items-end h-44 pt-4">
          {bins.map((b, i) => {
            const hPct = Math.max(6, Math.round((b.count / maxCount) * 100));
            return (
              <div key={i} className="flex flex-col items-center justify-end h-full gap-1.5">
                <span className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {b.count}
                </span>
                <div
                  className="w-full bg-gradient-to-t from-blue-600 to-violet-500 rounded-t-sm"
                  style={{ height: `${hPct}%` }}
                />
                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 text-center truncate w-full">
                  {b.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // 4. Scatter Plot
  if (type === 'scatter') {
    const svgW = 680;
    const svgH = height;
    const padL = 62;
    const padR = 24;
    const padT = 20;
    const padB = 36;
    const plotW = svgW - padL - padR;
    const plotH = svgH - padT - padB;
    const xVals = data.map((d, idx) => d.secondaryValue ?? idx + 1);
    const yVals = data.map((d) => d.value);
    const maxX = Math.max(...xVals, 1);
    const minX = Math.min(...xVals, 0);
    const maxY = Math.max(...yVals, 1);

    return (
      <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 backdrop-blur-sm">
        <div className="flex items-center justify-between gap-4 mb-3">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {hoveredIdx !== null
              ? `${data[hoveredIdx]!.label}: ${formatMetric(data[hoveredIdx]!.value, isCurrency)}`
              : `${secondaryLabel} vs. ${valueLabel}`}
          </span>
        </div>
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto" role="img" aria-label={title}>
          <line x1={padL} y1={padT + plotH} x2={svgW - padR} y2={padT + plotH} stroke="#334155" strokeOpacity="0.45" />
          <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#334155" strokeOpacity="0.45" />
          {data.map((d, idx) => {
            const xv = d.secondaryValue ?? idx + 1;
            const px = padL + ((xv - minX) / Math.max(1, maxX - minX)) * plotW;
            const py = padT + plotH - (d.value / maxY) * plotH;
            return (
              <circle
                key={`${d.label}-${idx}`}
                cx={px}
                cy={py}
                r={hoveredIdx === idx ? 7 : 5}
                fill={hoveredIdx === idx ? '#a855f7' : '#3b82f6'}
                fillOpacity="0.85"
                stroke="#ffffff"
                strokeWidth="1.2"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              />
            );
          })}
        </svg>
      </div>
    );
  }

  // 5. Line, Forecast (with Confidence Band), & Anomaly Charts
  const svgW = 680;
  const svgH = height;
  const padLeft = 62;
  const padRight = 22;
  const padTop = 20;
  const padBottom = 36;
  const plotW = svgW - padLeft - padRight;
  const plotH = svgH - padTop - padBottom;

  const maxCandidate = Math.max(
    ...data.map((d) => Math.max(d.value, d.upperBound ?? 0, d.secondaryValue ?? 0)),
    1,
  );

  const points = data.map((d, idx) => {
    const x = data.length === 1 ? padLeft + plotW / 2 : padLeft + (idx / (data.length - 1)) * plotW;
    const y = padTop + plotH - (d.value / maxCandidate) * plotH;
    const ySec =
      d.secondaryValue !== undefined
        ? padTop + plotH - (d.secondaryValue / maxCandidate) * plotH
        : null;
    const yLow =
      d.lowerBound !== null && d.lowerBound !== undefined
        ? padTop + plotH - (d.lowerBound / maxCandidate) * plotH
        : null;
    const yHigh =
      d.upperBound !== null && d.upperBound !== undefined
        ? padTop + plotH - (d.upperBound / maxCandidate) * plotH
        : null;
    return { x, y, ySec, yLow, yHigh, ...d };
  });

  const actualPts = points.filter((p) => !p.isEstimate);
  const estimatePts = points.filter((p) => p.isEstimate);
  const forecastSeriesPts =
    actualPts.length > 0 && estimatePts.length > 0
      ? [actualPts[actualPts.length - 1]!, ...estimatePts]
      : estimatePts;

  const actualLinePath = actualPts
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const actualAreaPath =
    actualPts.length > 0
      ? `${actualLinePath} L ${actualPts[actualPts.length - 1]!.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${actualPts[0]!.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const forecastLinePath = forecastSeriesPts
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const bandPoints = points.filter((p) => p.yLow !== null && p.yHigh !== null);
  const bandAreaPath =
    bandPoints.length >= 2
      ? `${bandPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yHigh!.toFixed(1)}`).join(' ')} ${[
          ...bandPoints,
        ]
          .reverse()
          .map((p) => `L ${p.x.toFixed(1)} ${p.yLow!.toFixed(1)}`)
          .join(' ')} Z`
      : '';

  const rollingLinePath = points
    .filter((p) => p.ySec !== null)
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.ySec!.toFixed(1)}`)
    .join(' ');

  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const activePoint = hoveredIdx !== null ? points[hoveredIdx] : null;

  return (
    <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 backdrop-blur-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-3 min-h-6">
        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
        <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
          {activePoint ? (
            <span>
              {activePoint.label}:{' '}
              <strong className="text-slate-900 dark:text-white">
                {formatMetric(activePoint.value, isCurrency)}
              </strong>
              {activePoint.isEstimate ? ' (Estimate)' : ''}
              {activePoint.isAnomaly ? ' · Anomaly' : ''}
              {activePoint.secondaryLabel ? ` · ${activePoint.secondaryLabel}` : ''}
            </span>
          ) : (
            <span className="font-sans text-slate-500 dark:text-slate-400 capitalize">
              Hover point for {valueLabel}
            </span>
          )}
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto min-w-[460px]" role="img" aria-label={title}>
          <defs>
            <linearGradient id="qcLineGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {ticks.map((t) => {
            const yPos = padTop + plotH - t * plotH;
            const val = maxCandidate * t;
            return (
              <g key={t}>
                <line
                  x1={padLeft}
                  y1={yPos}
                  x2={svgW - padRight}
                  y2={yPos}
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800"
                  strokeDasharray={t === 0 ? undefined : '3 3'}
                />
                <text
                  x={padLeft - 8}
                  y={yPos + 4}
                  textAnchor="end"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                >
                  {formatCompactAxis(val, isCurrency)}
                </text>
              </g>
            );
          })}

          {bandAreaPath && <path d={bandAreaPath} fill="#8b5cf6" fillOpacity="0.18" />}
          {actualAreaPath && <path d={actualAreaPath} fill="url(#qcLineGrad)" />}
          {rollingLinePath && (
            <path d={rollingLinePath} fill="none" stroke="#94a3b8" strokeWidth="1.5" strokeDasharray="4 4" />
          )}
          {actualLinePath && (
            <path
              d={actualLinePath}
              fill="none"
              stroke="#3b82f6"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {forecastLinePath && (
            <path
              d={forecastLinePath}
              fill="none"
              stroke="#a855f7"
              strokeWidth="2.5"
              strokeDasharray="6 4"
              strokeLinecap="round"
            />
          )}

          {points.map((pt, idx) => {
            const step = data.length > 16 ? Math.ceil(data.length / 8) : 1;
            const showLabel = idx === 0 || idx === data.length - 1 || idx % step === 0;
            const isHovered = hoveredIdx === idx;
            const dotColor = pt.isAnomaly ? '#f43f5e' : pt.isEstimate ? '#a855f7' : '#3b82f6';
            return (
              <g
                key={`${pt.label}-${idx}`}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => onSelectPoint?.(data[idx]!)}
                className="cursor-pointer"
              >
                <circle cx={pt.x} cy={pt.y} r="12" fill="transparent" />
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={pt.isAnomaly ? 5.5 : isHovered ? 5.5 : 3.5}
                  fill={dotColor}
                  stroke="#ffffff"
                  strokeWidth="1.5"
                />
                {showLabel && (
                  <text
                    x={pt.x}
                    y={svgH - 10}
                    textAnchor="middle"
                    className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                  >
                    {pt.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

export default ResultChart;
