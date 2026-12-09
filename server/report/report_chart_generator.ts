import fs from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import type { ChartConfig } from '../sqlGenerator.ts';
import type { ReportChartAsset } from './report_types.ts';

const FONT_DIRS = [
  '/usr/share/fonts/truetype/noto',
  '/usr/share/fonts/truetype/jetbrains-mono',
  '/usr/share/fonts/truetype/dejavu',
].filter((dir) => fs.existsSync(dir));

export interface ChartRenderTheme {
  mode?: 'light' | 'dark';
  primaryHex?: string;
  secondaryHex?: string;
  accentHex?: string;
}

function xmlEscape(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatAxisTick(value: number, isCurrency: boolean): string {
  const prefix = isCurrency ? '$' : '';
  if (Math.abs(value) >= 1_000_000) return `${prefix}${(value / 1_000_000).toFixed(1)}M`;
  if (Math.abs(value) >= 1_000) return `${prefix}${(value / 1_000).toFixed(1)}k`;
  return `${prefix}${Math.round(value).toLocaleString('en-US')}`;
}

function formatShortValue(value: number, isCurrency: boolean): string {
  if (isCurrency) {
    return `$${value.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
  }
  return Number.isInteger(value)
    ? value.toLocaleString('en-US')
    : value.toLocaleString('en-US', { maximumFractionDigits: 1 });
}

interface ChartPalette {
  bg: string;
  border: string;
  titleColor: string;
  subtitleColor: string;
  axisText: string;
  gridLine: string;
  trackBg: string;
  primary: string;
  secondary: string;
  accent: string;
  donutPalette: string[];
  footerBg: string;
  footerText: string;
  pillBg: string;
  pillText: string;
}

function resolveChartPalette(theme?: ChartRenderTheme): ChartPalette {
  const isDark = theme?.mode === 'dark';
  const primary = theme?.primaryHex ?? (isDark ? '#38BDF8' : '#1E3A8A');
  const secondary = theme?.secondaryHex ?? (isDark ? '#818CF8' : '#2563EB');
  const accent = theme?.accentHex ?? '#D97706';

  if (isDark) {
    return {
      bg: '#0F172A',
      border: '#334155',
      titleColor: '#F8FAFC',
      subtitleColor: '#94A3B8',
      axisText: '#CBD5E1',
      gridLine: '#1E293B',
      trackBg: '#1E293B',
      primary,
      secondary,
      accent,
      donutPalette: [primary, secondary, '#10B981', '#F59E0B', '#EC4899', '#06B6D4'],
      footerBg: '#090E1A',
      footerText: '#94A3B8',
      pillBg: '#1E293B',
      pillText: '#93C5FD',
    };
  }

  return {
    bg: '#FFFFFF',
    border: '#CBD5E1',
    titleColor: '#0F172A',
    subtitleColor: '#475569',
    axisText: '#334155',
    gridLine: '#E2E8F0',
    trackBg: '#F1F5F9',
    primary,
    secondary,
    accent,
    donutPalette: [primary, secondary, '#0EA5E9', '#059669', '#D97706', '#7C3AED'],
    footerBg: '#F8FAFC',
    footerText: '#64748B',
    pillBg: '#EFF6FF',
    pillText: '#1D4ED8',
  };
}

function buildBarSvg(
  title: string,
  xLabel: string,
  yLabel: string,
  items: Array<{ label: string; value: number }>,
  isCurrency: boolean,
  pal: ChartPalette,
): string {
  const w = 840;
  const rowH = 34;
  const topPad = 76;
  const botPad = 56;
  const leftPad = 235;
  const rightPad = 115;
  const h = Math.max(290, topPad + items.length * rowH + botPad);
  const plotW = w - leftPad - rightPad;
  const plotH = items.length * rowH;

  const maxVal = Math.max(...items.map((i) => Math.abs(i.value)), 1);
  const meanVal = items.reduce((s, i) => s + i.value, 0) / Math.max(items.length, 1);
  const meanX = leftPad + (Math.max(0, meanVal) / maxVal) * plotW;

  const gridLines = [0, 0.25, 0.5, 0.75, 1]
    .map((t) => {
      const gx = leftPad + t * plotW;
      const tickLabel = formatAxisTick(maxVal * t, isCurrency);
      return `
        <line x1="${gx.toFixed(1)}" y1="${topPad - 4}" x2="${gx.toFixed(1)}" y2="${topPad + plotH}" stroke="${pal.gridLine}" stroke-width="1" stroke-dasharray="${t === 0 ? '' : '3 3'}"/>
        <text x="${gx.toFixed(1)}" y="${topPad + plotH + 16}" text-anchor="middle" font-family="JetBrains Mono, Noto Sans, sans-serif" font-size="10" fill="${pal.subtitleColor}">${xmlEscape(tickLabel)}</text>
      `;
    })
    .join('');

  const bars = items
    .map((item, idx) => {
      const y = topPad + idx * rowH;
      const barW = Math.max(6, (Math.abs(item.value) / maxVal) * plotW);
      const labelTrimmed = item.label.length > 30 ? `${item.label.slice(0, 28)}..` : item.label;
      const fill =
        item.value < 0 ? '#DC2626' : idx === 0 ? pal.primary : idx <= 2 ? pal.secondary : '#64748B';
      const rankLabel = `${idx + 1}.`;
      return `
        <text x="24" y="${y + 18}" font-family="JetBrains Mono, Noto Sans, sans-serif" font-size="10" font-weight="600" fill="${pal.subtitleColor}">${rankLabel}</text>
        <text x="${leftPad - 12}" y="${y + 18}" text-anchor="end" font-family="Noto Sans, sans-serif" font-size="11.5" font-weight="${idx === 0 ? '700' : '500'}" fill="${pal.axisText}">${xmlEscape(labelTrimmed)}</text>
        <rect x="${leftPad}" y="${y + 6}" width="${plotW}" height="18" rx="4" fill="${pal.trackBg}"/>
        <rect x="${leftPad}" y="${y + 6}" width="${barW.toFixed(1)}" height="18" rx="4" fill="${fill}"/>
        <text x="${(leftPad + barW + 10).toFixed(1)}" y="${y + 18.5}" font-family="JetBrains Mono, Noto Sans, sans-serif" font-size="11" font-weight="600" fill="${pal.titleColor}">${xmlEscape(formatShortValue(item.value, isCurrency))}</text>
      `;
    })
    .join('\n');

  const meanBadgeX = Math.max(leftPad + 38, Math.min(w - rightPad - 38, meanX));
  const avgLine =
    meanVal > 0 && items.length >= 3
      ? `
      <line x1="${meanX.toFixed(1)}" y1="${topPad - 8}" x2="${meanX.toFixed(1)}" y2="${topPad + plotH + 2}" stroke="${pal.accent}" stroke-width="1.5" stroke-dasharray="4 3"/>
      <rect x="${(meanBadgeX - 36).toFixed(1)}" y="${topPad - 22}" width="72" height="15" rx="3" fill="${pal.accent}"/>
      <text x="${meanBadgeX.toFixed(1)}" y="${topPad - 11.5}" text-anchor="middle" font-family="JetBrains Mono, Noto Sans, sans-serif" font-size="9" font-weight="700" fill="#FFFFFF">Avg ${xmlEscape(formatAxisTick(meanVal, isCurrency))}</text>
    `
      : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect width="${w}" height="${h}" rx="10" fill="${pal.bg}" stroke="${pal.border}" stroke-width="1.2"/>
    <rect x="0" y="0" width="${w}" height="6" rx="3" fill="${pal.primary}"/>
    <text x="24" y="30" font-family="Noto Sans, sans-serif" font-size="15.5" font-weight="700" fill="${pal.titleColor}">${xmlEscape(title.slice(0, 68))}</text>
    <text x="24" y="48" font-family="Noto Sans, sans-serif" font-size="11" fill="${pal.subtitleColor}">${xmlEscape(yLabel)} (${isCurrency ? 'USD' : 'Count'}) Ranked by ${xmlEscape(xLabel)}</text>
    <rect x="${w - 148}" y="18" width="124" height="22" rx="5" fill="${pal.pillBg}"/>
    <text x="${w - 86}" y="32.5" text-anchor="middle" font-family="JetBrains Mono, Noto Sans, sans-serif" font-size="9.5" font-weight="700" fill="${pal.pillText}">TOP ${items.length} RECORDS</text>
    <line x1="24" y1="58" x2="${w - 24}" y2="58" stroke="${pal.gridLine}" stroke-width="1"/>
    ${gridLines}
    ${bars}
    ${avgLine}
    <rect x="1" y="${h - 28}" width="${w - 2}" height="27" rx="8" fill="${pal.footerBg}"/>
    <text x="24" y="${h - 10}" font-family="Noto Sans, sans-serif" font-size="9.5" fill="${pal.footerText}">Source: Verified Read-Only SQLite Execution · QueryCart Analytics Engine</text>
    <text x="${w - 24}" y="${h - 10}" text-anchor="end" font-family="JetBrains Mono, Noto Sans, sans-serif" font-size="9.5" fill="${pal.footerText}">${xmlEscape(yLabel)} (${isCurrency ? 'USD' : 'Units'})</text>
  </svg>`;
}

function buildLineSvg(
  title: string,
  xLabel: string,
  yLabel: string,
  items: Array<{ label: string; value: number }>,
  isCurrency: boolean,
  pal: ChartPalette,
): string {
  const w = 840;
  const h = 360;
  const leftPad = 82;
  const rightPad = 42;
  const topPad = 82;
  const botPad = 70;
  const plotW = w - leftPad - rightPad;
  const plotH = h - topPad - botPad;
  const rawMax = Math.max(...items.map((i) => i.value), 1);
  const rawMin = Math.min(0, ...items.map((i) => i.value));
  const maxVal = rawMax > 0 ? rawMax * 1.12 : 1;
  const minVal = rawMin < 0 ? rawMin * 1.12 : 0;
  const valSpan = Math.max(maxVal - minVal, 1);
  const meanVal = items.reduce((s, i) => s + i.value, 0) / Math.max(items.length, 1);

  const pts = items.map((item, idx) => {
    const x = items.length === 1 ? leftPad + plotW / 2 : leftPad + (idx / (items.length - 1)) * plotW;
    const y = topPad + plotH - ((item.value - minVal) / valSpan) * plotH;
    return { x, y, ...item };
  });

  const maxPt = pts.reduce((best, p) => (p.value > best.value ? p : best), pts[0]!);

  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((t) => {
      const y = topPad + plotH - t * plotH;
      const tick = formatAxisTick(minVal + valSpan * t, isCurrency);
      return `
        <line x1="${leftPad}" y1="${y.toFixed(1)}" x2="${w - rightPad}" y2="${y.toFixed(1)}" stroke="${pal.gridLine}" stroke-width="${t === 0 ? '1.2' : '1'}" stroke-dasharray="${t === 0 ? '' : '3 3'}"/>
        <text x="${leftPad - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-family="JetBrains Mono, Noto Sans, sans-serif" font-size="10" fill="${pal.subtitleColor}">${xmlEscape(tick)}</text>
      `;
    })
    .join('');

  const avgY = topPad + plotH - ((meanVal - minVal) / valSpan) * plotH;
  const avgLine = `
    <line x1="${leftPad}" y1="${avgY.toFixed(1)}" x2="${w - rightPad}" y2="${avgY.toFixed(1)}" stroke="${pal.accent}" stroke-width="1.3" stroke-dasharray="5 4"/>
    <text x="${w - rightPad}" y="${(avgY - 5).toFixed(1)}" text-anchor="end" font-family="JetBrains Mono, Noto Sans, sans-serif" font-size="9.5" font-weight="600" fill="${pal.accent}">Period Avg: ${xmlEscape(formatShortValue(meanVal, isCurrency))}</text>
  `;

  const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const zeroY = topPad + plotH - ((0 - minVal) / valSpan) * plotH;
  const areaD = `${lineD} L ${pts[pts.length - 1]!.x.toFixed(1)} ${zeroY.toFixed(1)} L ${pts[0]!.x.toFixed(1)} ${zeroY.toFixed(1)} Z`;

  const dots = pts
    .map((p, idx) => {
      const showLabel = pts.length <= 12 || idx === 0 || idx === pts.length - 1 || idx % 2 === 0;
      const isPeak = p === maxPt;
      const showPointVal = pts.length <= 8 || isPeak || idx === pts.length - 1;
      return `
        <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${isPeak ? '6' : '4.2'}" fill="${isPeak ? pal.accent : pal.secondary}" stroke="${pal.bg}" stroke-width="2"/>
        ${showPointVal ? `<text x="${p.x.toFixed(1)}" y="${(p.y - 11).toFixed(1)}" text-anchor="middle" font-family="JetBrains Mono, Noto Sans, sans-serif" font-size="9.5" font-weight="700" fill="${isPeak ? pal.accent : pal.titleColor}">${xmlEscape(formatAxisTick(p.value, isCurrency))}</text>` : ''}
        ${showLabel ? `<text x="${p.x.toFixed(1)}" y="${topPad + plotH + 19}" text-anchor="middle" font-family="JetBrains Mono, Noto Sans, sans-serif" font-size="9.5" fill="${pal.axisText}">${xmlEscape(p.label.slice(0, 10))}</text>` : ''}
      `;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <linearGradient id="lineAreaGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${pal.secondary}" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="${pal.secondary}" stop-opacity="0.02"/>
      </linearGradient>
    </defs>
    <rect width="${w}" height="${h}" rx="10" fill="${pal.bg}" stroke="${pal.border}" stroke-width="1.2"/>
    <rect x="0" y="0" width="${w}" height="6" rx="3" fill="${pal.primary}"/>
    <text x="24" y="30" font-family="Noto Sans, sans-serif" font-size="15.5" font-weight="700" fill="${pal.titleColor}">${xmlEscape(title.slice(0, 68))}</text>
    <text x="24" y="48" font-family="Noto Sans, sans-serif" font-size="11" fill="${pal.subtitleColor}">${xmlEscape(yLabel)} (${isCurrency ? 'USD' : 'Count'}) Trajectory by ${xmlEscape(xLabel)}</text>
    <rect x="${w - 178}" y="18" width="154" height="22" rx="5" fill="${pal.pillBg}"/>
    <text x="${w - 101}" y="32.5" text-anchor="middle" font-family="JetBrains Mono, Noto Sans, sans-serif" font-size="9.5" font-weight="700" fill="${pal.pillText}">PEAK: ${xmlEscape(formatAxisTick(maxPt.value, isCurrency))}</text>
    <line x1="24" y1="58" x2="${w - 24}" y2="58" stroke="${pal.gridLine}" stroke-width="1"/>
    ${grid}
    ${avgLine}
    <path d="${areaD}" fill="url(#lineAreaGrad)"/>
    <path d="${lineD}" fill="none" stroke="${pal.secondary}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
    ${dots}
    <rect x="1" y="${h - 28}" width="${w - 2}" height="27" rx="8" fill="${pal.footerBg}"/>
    <text x="24" y="${h - 10}" font-family="Noto Sans, sans-serif" font-size="9.5" fill="${pal.footerText}">Source: Verified Read-Only SQLite Execution · QueryCart Analytics Engine</text>
    <text x="${w - 24}" y="${h - 10}" text-anchor="end" font-family="JetBrains Mono, Noto Sans, sans-serif" font-size="9.5" fill="${pal.footerText}">${items.length} Periods</text>
  </svg>`;
}

function buildPieSvg(
  title: string,
  yLabel: string,
  items: Array<{ label: string; value: number }>,
  isCurrency: boolean,
  pal: ChartPalette,
): string {
  const w = 840;
  const h = 330;
  const cx = 190;
  const cy = 180;
  const rOuter = 102;
  const rInner = 56;
  const positive = items.filter((i) => i.value > 0).slice(0, 6);
  const total = positive.reduce((s, i) => s + i.value, 0) || 1;

  let angle = -Math.PI / 2;
  const slices: string[] = [];
  const legend: string[] = [];

  positive.forEach((item, idx) => {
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
    const color = pal.donutPalette[idx % pal.donutPalette.length]!;
    if (positive.length === 1) {
      slices.push(
        `<circle cx="${cx}" cy="${cy}" r="${rOuter}" fill="${color}"/><circle cx="${cx}" cy="${cy}" r="${rInner}" fill="${pal.bg}"/>`,
      );
    } else {
      slices.push(
        `<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L ${ix1.toFixed(1)} ${iy1.toFixed(1)} A ${rInner} ${rInner} 0 ${largeArc} 0 ${ix2.toFixed(1)} ${iy2.toFixed(1)} Z" fill="${color}" stroke="${pal.bg}" stroke-width="2"/>`,
      );
    }

    const ly = 84 + idx * 34;
    const barTrackW = 430;
    const shareW = Math.max(4, share * barTrackW);
    legend.push(`
      <rect x="360" y="${ly}" width="12" height="12" rx="3" fill="${color}"/>
      <text x="380" y="${ly + 10}" font-family="Noto Sans, sans-serif" font-size="11.5" font-weight="600" fill="${pal.titleColor}">${xmlEscape(item.label.slice(0, 28))}</text>
      <text x="795" y="${ly + 10}" text-anchor="end" font-family="JetBrains Mono, Noto Sans, sans-serif" font-size="11" font-weight="600" fill="${pal.axisText}">${xmlEscape(formatShortValue(item.value, isCurrency))} (${(share * 100).toFixed(1)}%)</text>
      <rect x="360" y="${ly + 17}" width="${barTrackW}" height="5" rx="2.5" fill="${pal.trackBg}"/>
      <rect x="360" y="${ly + 17}" width="${shareW.toFixed(1)}" height="5" rx="2.5" fill="${color}"/>
    `);

    angle = endAngle;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect width="${w}" height="${h}" rx="10" fill="${pal.bg}" stroke="${pal.border}" stroke-width="1.2"/>
    <rect x="0" y="0" width="${w}" height="6" rx="3" fill="${pal.primary}"/>
    <text x="24" y="30" font-family="Noto Sans, sans-serif" font-size="15.5" font-weight="700" fill="${pal.titleColor}">${xmlEscape(title.slice(0, 68))}</text>
    <text x="24" y="48" font-family="Noto Sans, sans-serif" font-size="11" fill="${pal.subtitleColor}">Proportional Composition by ${xmlEscape(yLabel)}</text>
    <line x1="24" y1="58" x2="${w - 24}" y2="58" stroke="${pal.gridLine}" stroke-width="1"/>
    ${slices.join('\n')}
    <text x="${cx}" y="${cy - 4}" text-anchor="middle" font-family="Noto Sans, sans-serif" font-size="9.5" font-weight="700" fill="${pal.subtitleColor}">TOTAL</text>
    <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-family="JetBrains Mono, Noto Sans, sans-serif" font-size="14" font-weight="700" fill="${pal.titleColor}">${xmlEscape(formatAxisTick(total, isCurrency))}</text>
    ${legend.join('\n')}
    <rect x="1" y="${h - 28}" width="${w - 2}" height="27" rx="8" fill="${pal.footerBg}"/>
    <text x="24" y="${h - 10}" font-family="Noto Sans, sans-serif" font-size="9.5" fill="${pal.footerText}">Source: Verified Read-Only SQLite Execution · QueryCart Analytics Engine</text>
    <text x="${w - 24}" y="${h - 10}" text-anchor="end" font-family="JetBrains Mono, Noto Sans, sans-serif" font-size="9.5" fill="${pal.footerText}">${positive.length} Segments</text>
  </svg>`;
}

export function generateReportChartAsset(params: {
  queryIndex: number;
  question: string;
  chartConfig: ChartConfig;
  rows: Array<Record<string, unknown>>;
  theme?: ChartRenderTheme;
}): ReportChartAsset | null {
  const { queryIndex, question, chartConfig, rows, theme } = params;
  if (chartConfig.type === 'none' || rows.length < 2) {
    return null;
  }

  const sliced = rows.slice(0, 14).map((r) => ({
    label: String(r[chartConfig.xKey] ?? ''),
    value: Number(r[chartConfig.yKey] ?? 0),
  }));

  const xLabel = chartConfig.xKey.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
  const yLabel = chartConfig.yLabel.replace(/\b\w/g, (m) => m.toUpperCase());

  const isCategoryDist =
    /category|segment|status|method/i.test(chartConfig.xKey) &&
    sliced.length >= 2 &&
    sliced.length <= 6 &&
    sliced.every((s) => s.value > 0);

  const chosenType: 'bar' | 'line' | 'pie' =
    chartConfig.type === 'line' ? 'line' : isCategoryDist ? 'pie' : 'bar';

  const pal = resolveChartPalette(theme);

  const svgMarkup =
    chosenType === 'line'
      ? buildLineSvg(question, xLabel, yLabel, sliced, chartConfig.isCurrency, pal)
      : chosenType === 'pie'
        ? buildPieSvg(question, yLabel, sliced, chartConfig.isCurrency, pal)
        : buildBarSvg(question, xLabel, yLabel, sliced, chartConfig.isCurrency, pal);

  const resvg = new Resvg(svgMarkup, {
    fitTo: { mode: 'width', value: 1440 },
    font: {
      fontDirs: FONT_DIRS,
      loadSystemFonts: true,
      defaultFontFamily: 'Noto Sans',
    },
  });
  const pngBuffer = resvg.render().asPng();

  return {
    title: question,
    caption: `Figure ${queryIndex}: ${question} (${yLabel} by ${xLabel})`,
    chartType: chosenType,
    xLabel,
    yLabel,
    svgMarkup,
    pngBase64: pngBuffer.toString('base64'),
  };
}
