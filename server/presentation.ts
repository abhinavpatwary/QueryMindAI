import fs from 'node:fs';
import JSZip from 'jszip';
import PDFDocument from 'pdfkit';
import { Type } from '@google/genai';
import { getDashboardMetrics, openReadOnlyDb, resolveSampleDbId, type SampleDbId } from './db.ts';
import { generateGeminiJson, isGeminiConfigured } from './geminiClient.ts';
import { generateReportChartAsset } from './report/report_chart_generator.ts';
import type { GeneratedReportDocument, PptTemplateId } from './report/report_types.ts';
import { openStateDb, recordAuditEvent, resolveWorkspaceId, type PresentationRecord } from './workspaceDb.ts';

export interface PresentationTableData {
  headers: string[];
  rows: string[][];
}

export interface PresentationSlide {
  id: string;
  slideNumber: number;
  kind:
    | 'title'
    | 'executive_summary'
    | 'business_context'
    | 'kpis'
    | 'trends'
    | 'regional'
    | 'products'
    | 'customers'
    | 'query_analysis'
    | 'discoveries'
    | 'recommendations'
    | 'conclusion';
  title: string;
  subtitle: string;
  bullets: string[];
  metrics?: Array<{ label: string; value: string }>;
  tableData?: PresentationTableData;
  chartPngBase64?: string;
  chartCaption?: string;
  speakerNotes: string;
}

export interface GeneratedPresentation {
  id?: number;
  workspaceId: string;
  templateId?: PptTemplateId;
  title: string;
  subtitle: string;
  prompt: string;
  dbId: SampleDbId;
  slides: PresentationSlide[];
  createdAt: string;
}

export interface PptTemplateMeta {
  id: PptTemplateId;
  name: string;
  tagline: string;
  isDarkSlideCanvas: boolean;
  majorFont: string;
  minorFont: string;
  coverBgHex: string;
  slideBgHex: string;
  headerBgHex: string;
  cardBgHex: string;
  cardBorderHex: string;
  primaryAccentHex: string;
  secondaryAccentHex: string;
  titleTextHex: string;
  bodyTextHex: string;
  mutedTextHex: string;
  tableHeaderHex: string;
  zebraRowHex: string;
}

export const PPT_TEMPLATES: Record<PptTemplateId, PptTemplateMeta> = {
  executive_navy: {
    id: 'executive_navy',
    name: 'Executive Boardroom',
    tagline: 'Deep Navy cover, crisp white slides, royal blue & amber accents',
    isDarkSlideCanvas: false,
    majorFont: 'Calibri',
    minorFont: 'Calibri',
    coverBgHex: '0B132B',
    slideBgHex: 'FFFFFF',
    headerBgHex: '0F172A',
    cardBgHex: 'F8FAFC',
    cardBorderHex: 'CBD5E1',
    primaryAccentHex: '1D4ED8',
    secondaryAccentHex: 'D97706',
    titleTextHex: '0F172A',
    bodyTextHex: '1E293B',
    mutedTextHex: '64748B',
    tableHeaderHex: '0F172A',
    zebraRowHex: 'F1F5F9',
  },
  midnight_saas: {
    id: 'midnight_saas',
    name: 'Midnight Tech SaaS',
    tagline: 'Obsidian keynote canvas with electric indigo & cyan highlights',
    isDarkSlideCanvas: true,
    majorFont: 'Segoe UI',
    minorFont: 'Segoe UI',
    coverBgHex: '060A16',
    slideBgHex: '0B1120',
    headerBgHex: '060A16',
    cardBgHex: '111827',
    cardBorderHex: '334155',
    primaryAccentHex: '38BDF8',
    secondaryAccentHex: '818CF8',
    titleTextHex: 'F8FAFC',
    bodyTextHex: 'E2E8F0',
    mutedTextHex: '94A3B8',
    tableHeaderHex: '1E293B',
    zebraRowHex: '0F172A',
  },
  mckinsey_editorial: {
    id: 'mckinsey_editorial',
    name: 'Editorial Consulting',
    tagline: 'Warm ivory canvas, classic serif headlines & crimson-navy authority',
    isDarkSlideCanvas: false,
    majorFont: 'Georgia',
    minorFont: 'Calibri',
    coverBgHex: '1C1917',
    slideBgHex: 'FAF8F5',
    headerBgHex: '292524',
    cardBgHex: 'FFFFFF',
    cardBorderHex: 'D6D3D1',
    primaryAccentHex: '991B1B',
    secondaryAccentHex: '1E3A8A',
    titleTextHex: '1C1917',
    bodyTextHex: '292524',
    mutedTextHex: '57534E',
    tableHeaderHex: '1C1917',
    zebraRowHex: 'F5F5F4',
  },
  emerald_growth: {
    id: 'emerald_growth',
    name: 'Emerald Growth & Ops',
    tagline: 'Deep forest executive cover, crisp emerald & teal performance layout',
    isDarkSlideCanvas: false,
    majorFont: 'Calibri',
    minorFont: 'Calibri',
    coverBgHex: '064E3B',
    slideBgHex: 'FFFFFF',
    headerBgHex: '064E3B',
    cardBgHex: 'ECFDF5',
    cardBorderHex: 'A7F3D0',
    primaryAccentHex: '059669',
    secondaryAccentHex: '0D9488',
    titleTextHex: '064E3B',
    bodyTextHex: '1E293B',
    mutedTextHex: '475569',
    tableHeaderHex: '064E3B',
    zebraRowHex: 'F0FDF4',
  },
};

export function resolvePptTemplateId(raw?: string | null): PptTemplateId {
  if (raw === 'midnight_saas' || raw === 'mckinsey_editorial' || raw === 'emerald_growth') {
    return raw;
  }
  return 'executive_navy';
}

export function listPptTemplates(): PptTemplateMeta[] {
  return Object.values(PPT_TEMPLATES);
}

function nowUtc(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function xmlEscape(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function chartThemeForTemplate(tpl: PptTemplateMeta) {
  return {
    mode: tpl.isDarkSlideCanvas ? ('dark' as const) : ('light' as const),
    primaryHex: `#${tpl.primaryAccentHex}`,
    secondaryHex: `#${tpl.secondaryAccentHex}`,
  };
}

function getPngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (!width || !height) return null;
  return { width, height };
}

function formatDeckStatVal(value: number, isCurrency: boolean): string {
  if (!Number.isFinite(value)) return '—';
  if (isCurrency) {
    return `$${value.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  }
  return value.toLocaleString('en-US', { maximumFractionDigits: 1 });
}

export async function generatePresentationDeck(params: {
  workspaceId: string;
  dbId: SampleDbId;
  prompt: string;
  authorName?: string;
  useAi?: boolean;
  templateId?: PptTemplateId;
}): Promise<GeneratedPresentation> {
  const wsId = resolveWorkspaceId(params.workspaceId);
  const templateId = resolvePptTemplateId(params.templateId);
  const tpl = PPT_TEMPLATES[templateId];
  const chartTheme = chartThemeForTemplate(tpl);

  const metrics = getDashboardMetrics(params.dbId);
  const db = openReadOnlyDb(params.dbId);

  let topCustomers: Array<{ customer: string; segment: string; revenue: number; orders: number }> = [];
  let decliningSkus: Array<{ product: string; rev24: number; rev25: number }> = [];
  try {
    topCustomers = db
      .prepare(
        `SELECT c.name AS customer, c.segment, ROUND(SUM(o.total_amount), 2) AS revenue, COUNT(o.id) AS orders
         FROM orders o JOIN customers c ON c.id = o.customer_id
         WHERE o.status != 'cancelled'
         GROUP BY c.id, c.name, c.segment
         ORDER BY revenue DESC LIMIT 6`,
      )
      .all() as typeof topCustomers;

    decliningSkus = db
      .prepare(
        `SELECT p.name AS product,
           ROUND(SUM(CASE WHEN strftime('%Y', o.order_date) = '2024' THEN oi.line_total ELSE 0 END), 2) AS rev24,
           ROUND(SUM(CASE WHEN strftime('%Y', o.order_date) = '2025' THEN oi.line_total ELSE 0 END), 2) AS rev25
         FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
         WHERE o.status != 'cancelled'
         GROUP BY p.id, p.name
         HAVING rev24 > 0 AND rev25 < rev24
         ORDER BY (rev25 - rev24) ASC LIMIT 5`,
      )
      .all() as typeof decliningSkus;
  } finally {
    db.close();
  }

  const trendChart = generateReportChartAsset({
    queryIndex: 1,
    question: 'Monthly Revenue Trajectory',
    chartConfig: { type: 'line', xKey: 'month', yKey: 'revenue', yLabel: 'Revenue', isCurrency: true },
    rows: metrics.monthlyRevenue.slice(-12),
    theme: chartTheme,
  });
  const regionChart = generateReportChartAsset({
    queryIndex: 2,
    question: 'Revenue by Region',
    chartConfig: { type: 'bar', xKey: 'region', yKey: 'revenue', yLabel: 'Revenue', isCurrency: true },
    rows: metrics.revenueByRegion,
    theme: chartTheme,
  });
  const productChart = generateReportChartAsset({
    queryIndex: 3,
    question: 'Top Products by Revenue',
    chartConfig: { type: 'bar', xKey: 'product', yKey: 'revenue', yLabel: 'Revenue', isCurrency: true },
    rows: metrics.topProducts.slice(0, 6),
    theme: chartTheme,
  });

  const topRegion = metrics.revenueByRegion[0];
  const topCategory = metrics.revenueByCategory[0];
  const topProd = metrics.topProducts[0];
  const topCust = topCustomers[0];
  const latestMonth = metrics.monthlyRevenue[metrics.monthlyRevenue.length - 1];

  const deckTitle =
    params.prompt.trim().length > 10
      ? params.prompt.trim().slice(0, 80)
      : `Executive Sales Performance Deck (${metrics.dbLabel})`;
  const subtitle = `Prepared for Leadership · ${metrics.dbLabel} · ${params.authorName || 'QueryCart AI'}`;

  let execSummaryBullets = [
    `Cumulative net revenue reached $${metrics.kpis.totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 2 })} across ${metrics.kpis.totalOrders.toLocaleString('en-US')} active orders.`,
    `Average order value stood at $${metrics.kpis.averageOrderValue.toLocaleString('en-US', { minimumFractionDigits: 2 })} across ${metrics.kpis.totalCustomers} customer accounts.`,
    topRegion
      ? `${topRegion.region} leads global territory sales ($${topRegion.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}).`
      : 'Regional breakdown across all territories evaluated.',
    topCategory
      ? `${topCategory.category} is the #1 product category ($${topCategory.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}).`
      : 'Product category contribution ranked.',
  ];

  let recBullets = [
    topRegion
      ? `Scale targeted retention & fulfillment capacity in ${topRegion.region} while auditing lower-share territories.`
      : 'Optimize regional allocation.',
    decliningSkus.length > 0
      ? `Review pricing & bundling on declining SKUs (${decliningSkus.slice(0, 2).map((d) => d.product).join(', ')}) where 2025 revenue trailed 2024.`
      : 'Maintain top-performing catalog availability.',
    topCust
      ? `Expand VIP loyalty perks for high-LTV buyers led by ${topCust.customer} ($${topCust.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}).`
      : 'Prioritize repeat-customer retention.',
  ];

  if (params.useAi && isGeminiConfigured()) {
    try {
      const aiRes = await generateGeminiJson<{
        execSummaryBullets: string[];
        recBullets: string[];
      }>({
        systemInstruction:
          'Generate crisp management slide bullets strictly backed by the provided real SQLite numbers. Never invent metrics.',
        prompt: JSON.stringify({
          prompt: params.prompt,
          kpis: metrics.kpis,
          topRegion,
          topCategory,
          topProd,
          decliningSkus,
        }),
        schema: {
          type: Type.OBJECT,
          properties: {
            execSummaryBullets: { type: Type.ARRAY, items: { type: Type.STRING } },
            recBullets: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['execSummaryBullets', 'recBullets'],
        },
      });
      if (aiRes.data.execSummaryBullets?.length >= 2) execSummaryBullets = aiRes.data.execSummaryBullets;
      if (aiRes.data.recBullets?.length >= 2) recBullets = aiRes.data.recBullets;
    } catch {
      // Keep verified deterministic bullets
    }
  }

  const slides: PresentationSlide[] = [
    {
      id: 's-1',
      slideNumber: 1,
      kind: 'title',
      title: deckTitle,
      subtitle,
      bullets: [
        `Dataset: ${metrics.dbLabel}`,
        `Template: ${tpl.name}`,
        `Generated: ${nowUtc()}`,
        'Evidence Source: Read-only AST-verified SQLite analytics',
      ],
      speakerNotes: 'Introduce management briefing scope, active database, and verified SQL foundation.',
    },
    {
      id: 's-2',
      slideNumber: 2,
      kind: 'executive_summary',
      title: 'Executive Summary',
      subtitle: 'Headline Commercial & Operational Takeaways',
      bullets: execSummaryBullets,
      metrics: [
        { label: 'Total Net Revenue', value: `$${metrics.kpis.totalRevenue.toLocaleString('en-US', { maximumFractionDigits: 0 })}` },
        { label: 'Active Orders', value: metrics.kpis.totalOrders.toLocaleString('en-US') },
        { label: 'Customer Base', value: metrics.kpis.totalCustomers.toLocaleString('en-US') },
        { label: 'Avg Order Value', value: `$${metrics.kpis.averageOrderValue.toFixed(2)}` },
      ],
      speakerNotes: 'Highlight cumulative net revenue, order scale, and leading segment drivers.',
    },
    {
      id: 's-3',
      slideNumber: 3,
      kind: 'business_context',
      title: 'Business Context & Analytical Scope',
      subtitle: 'Relational Data Coverage & Verification Methodology',
      bullets: [
        `Analyzed ${metrics.kpis.totalOrders.toLocaleString('en-US')} non-cancelled orders across 5 geographic territories and ${metrics.revenueByCategory.length} product categories.`,
        'Revenue and order totals exclude cancelled orders per workspace convention.',
        'Every chart, metric card, and table links directly to AST-validated SQL aggregations.',
      ],
      tableData: {
        headers: ['Category', 'Revenue ($)', 'Units Sold'],
        rows: metrics.revenueByCategory.map((c) => [
          c.category,
          `$${c.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
          c.units.toLocaleString('en-US'),
        ]),
      },
      speakerNotes: 'Clarify analytical perimeter and category revenue baseline.',
    },
    {
      id: 's-4',
      slideNumber: 4,
      kind: 'kpis',
      title: 'Commercial KPI Scorecard',
      subtitle: 'Core Verified Financial & Customer Health Metrics',
      bullets: [
        latestMonth
          ? `Latest closed month (${latestMonth.month}) delivered $${latestMonth.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })} across ${latestMonth.orders} orders.`
          : 'Monthly volume consolidated cleanly.',
        topRegion
          ? `${topRegion.region} holds #1 territorial share at $${topRegion.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}.`
          : 'Territorial share verified.',
        topCategory
          ? `${topCategory.category} anchors merchandise performance ($${topCategory.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}).`
          : 'Category contribution verified.',
      ],
      metrics: [
        { label: 'Total Revenue', value: `$${metrics.kpis.totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}` },
        { label: 'Total Orders', value: metrics.kpis.totalOrders.toLocaleString('en-US') },
        { label: 'Customers', value: metrics.kpis.totalCustomers.toLocaleString('en-US') },
        { label: 'Avg Order Value', value: `$${metrics.kpis.averageOrderValue.toLocaleString('en-US', { minimumFractionDigits: 2 })}` },
      ],
      speakerNotes: 'Walk stakeholders through top-line KPIs before diving into trends.',
    },
    {
      id: 's-5',
      slideNumber: 5,
      kind: 'trends',
      title: 'Revenue & Order Trajectory',
      subtitle: 'Chronological Monthly Momentum',
      bullets: metrics.monthlyRevenue
        .slice(-5)
        .map((m) => `${m.month}: $${m.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${m.orders} orders)`),
      chartPngBase64: trendChart?.pngBase64,
      chartCaption: trendChart?.caption,
      speakerNotes: 'Call out seasonal inflection points and Q4 holiday peak volume.',
    },
    {
      id: 's-6',
      slideNumber: 6,
      kind: 'regional',
      title: 'Regional Performance Comparison',
      subtitle: 'Revenue Distribution Across All 5 Geographic Territories',
      bullets: metrics.revenueByRegion.map(
        (r) => `${r.region}: $${r.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${r.orders} orders)`,
      ),
      chartPngBase64: regionChart?.pngBase64,
      chartCaption: regionChart?.caption,
      speakerNotes: 'Contrast top territories against developing regions.',
    },
    {
      id: 's-7',
      slideNumber: 7,
      kind: 'products',
      title: 'Product & Merchandise Leaders',
      subtitle: 'Top Revenue SKUs and Unit Velocity',
      bullets: metrics.topProducts.slice(0, 5).map(
        (p) => `${p.product} (${p.category}): $${p.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })} · ${p.unitsSold} units`,
      ),
      chartPngBase64: productChart?.pngBase64,
      chartCaption: productChart?.caption,
      speakerNotes: 'Review top SKUs and inventory readiness.',
    },
    {
      id: 's-8',
      slideNumber: 8,
      kind: 'customers',
      title: 'High-Value Customer Accounts',
      subtitle: 'Top Accounts by Cumulative Net Revenue',
      bullets: topCustomers.map(
        (c) => `${c.customer} (${c.segment}): $${c.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${c.orders} orders)`,
      ),
      tableData: {
        headers: ['Customer', 'Segment', 'Orders', 'Total Revenue'],
        rows: topCustomers.map((c) => [
          c.customer,
          c.segment,
          String(c.orders),
          `$${c.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        ]),
      },
      speakerNotes: 'Discuss VIP & Enterprise concentration and retention priorities.',
    },
    {
      id: 's-9',
      slideNumber: 9,
      kind: 'discoveries',
      title: 'Key Discoveries & Risk Signals',
      subtitle: 'Year-over-Year SKU Shifts & Concentration Analysis',
      bullets:
        decliningSkus.length > 0
          ? decliningSkus.map(
              (d) =>
                `${d.product}: shifted from $${d.rev24.toLocaleString('en-US')} (2024) to $${d.rev25.toLocaleString('en-US')} (2025).`,
            )
          : ['No material SKU year-over-year revenue declines detected in the active snapshot.'],
      tableData:
        decliningSkus.length > 0
          ? {
              headers: ['Product', '2024 Revenue', '2025 Revenue', 'YoY Delta'],
              rows: decliningSkus.map((d) => [
                d.product,
                `$${d.rev24.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
                `$${d.rev25.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
                `$${(d.rev25 - d.rev24).toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
              ]),
            }
          : undefined,
      speakerNotes: 'Highlight underperforming SKUs needing commercial intervention.',
    },
    {
      id: 's-10',
      slideNumber: 10,
      kind: 'recommendations',
      title: 'Strategic Action Recommendations',
      subtitle: 'Prioritized Evidence-Backed Initiatives',
      bullets: recBullets,
      speakerNotes: 'Assign owners and timelines to top strategic actions.',
    },
    {
      id: 's-11',
      slideNumber: 11,
      kind: 'conclusion',
      title: 'Conclusion & Governance Roadmap',
      subtitle: 'Ongoing Monitoring, Automation & Forecast Validation',
      bullets: [
        'Activate proactive Monitoring Rules in QueryCart AI to alert on >15% regional drops.',
        'Schedule weekly automated executive PDF/PPTX briefings via Automation Builder.',
        'Re-validate forecast intervals once next month’s actual orders close.',
      ],
      speakerNotes: 'Close executive briefing and invite Q&A.',
    },
  ];

  return persistPresentationDeck({
    workspaceId: wsId,
    templateId,
    title: deckTitle,
    subtitle,
    prompt: params.prompt,
    dbId: params.dbId,
    slides,
    auditAction: 'PRESENTATION_GENERATED',
  });
}

export async function generatePresentationFromReport(params: {
  report: GeneratedReportDocument;
  workspaceId: string;
  templateId?: PptTemplateId;
}): Promise<GeneratedPresentation> {
  const wsId = resolveWorkspaceId(params.workspaceId);
  const templateId = resolvePptTemplateId(params.templateId);
  const tpl = PPT_TEMPLATES[templateId];
  const chartTheme = chartThemeForTemplate(tpl);
  const { report } = params;

  const execMetrics: Array<{ label: string; value: string }> = report.executiveKpis
    ? [
        {
          label: 'Total Revenue',
          value: `$${report.executiveKpis.totalRevenue.toLocaleString('en-US', { maximumFractionDigits: 0 })}`,
        },
        {
          label: 'Total Orders',
          value: report.executiveKpis.totalOrders.toLocaleString('en-US'),
        },
        {
          label: 'Customers',
          value: report.executiveKpis.totalCustomers.toLocaleString('en-US'),
        },
        {
          label: 'Avg Order Value',
          value: `$${report.executiveKpis.averageOrderValue.toFixed(2)}`,
        },
      ]
    : [
        { label: 'Queries Analyzed', value: String(report.querySections.length) },
        { label: 'Database', value: report.dbId },
      ];

  const slides: PresentationSlide[] = [];
  let slideCounter = 1;

  // Slide 1: Executive Cover
  slides.push({
    id: `rep-s-${slideCounter}`,
    slideNumber: slideCounter++,
    kind: 'title',
    title: report.title,
    subtitle: `${report.projectName} · Prepared by ${report.authorName} (${report.organizationName})`,
    bullets: [
      `Template: ${tpl.name}`,
      `Dataset: ${report.dbLabel}`,
      `Analytical Scope: ${report.querySections.length} verified SQL analyses`,
      `Date: ${report.generatedDate}`,
    ],
    speakerNotes: `Executive briefing generated directly from official report "${report.title}".`,
  });

  // Slide 2: Executive Summary + KPI Cards
  slides.push({
    id: `rep-s-${slideCounter}`,
    slideNumber: slideCounter++,
    kind: 'executive_summary',
    title: 'Executive Summary & Headline KPIs',
    subtitle: `${report.organizationName || 'QueryCart'} · ${report.dbLabel}`,
    bullets: [
      report.executiveSummary,
      ...(report.keyFindings.slice(0, 2)),
    ].filter(Boolean),
    metrics: execMetrics,
    speakerNotes: report.executiveSummary,
  });

  // Slide 3: Methodology & Scope
  slides.push({
    id: `rep-s-${slideCounter}`,
    slideNumber: slideCounter++,
    kind: 'business_context',
    title: 'Analytical Scope & Verification Protocol',
    subtitle: 'Data Integrity, Table Coverage & Read-Only SQL Guarantees',
    bullets: [
      report.introduction,
      report.methodology,
    ].filter(Boolean),
    tableData: {
      headers: ['Table', 'Verified Rows', 'Primary Key / Key Columns'],
      rows: report.schemaTables.slice(0, 6).map((t) => [
        t.name,
        t.rowCount.toLocaleString('en-US'),
        t.columns.slice(0, 4).map((c) => c.name).join(', '),
      ]),
    },
    speakerNotes: report.datasetDescription,
  });

  // Slides 4..N: Each selected query analysis (with re-themed high-DPI chart + formatted table)
  const visibleQueries = report.querySections.filter(
    (qs) => !report.removedSections.includes(`query_${qs.queryId}`),
  );

  for (const qs of visibleQueries.slice(0, 8)) {
    const themedChart =
      qs.includeChart && qs.rawRows?.length >= 2
        ? generateReportChartAsset({
            queryIndex: qs.orderIndex,
            question: qs.question,
            chartConfig: qs.chartConfig,
            rows: qs.rawRows,
            theme: chartTheme,
          })
        : qs.chart;

    const tableCols = qs.table.columns.slice(0, 4);
    const tableData: PresentationTableData | undefined =
      qs.includeTable && qs.table.summaryRows.length > 0 && tableCols.length > 0
        ? {
            headers: tableCols.map((c) => c.label),
            rows: qs.table.summaryRows.slice(0, 6).map((r) => tableCols.map((c) => r[c.key] ?? '—')),
          }
        : undefined;

    const statsMetrics: Array<{ label: string; value: string }> | undefined = qs.statsSummary
      ? [
          {
            label: `Total ${qs.statsSummary.measureLabel.slice(0, 14)}`,
            value: formatDeckStatVal(qs.statsSummary.totalSum, qs.statsSummary.isCurrency),
          },
          {
            label: 'Mean',
            value: formatDeckStatVal(qs.statsSummary.meanValue, qs.statsSummary.isCurrency),
          },
          {
            label: 'Median',
            value: formatDeckStatVal(qs.statsSummary.medianValue, qs.statsSummary.isCurrency),
          },
          {
            label: 'Top-3 Share',
            value: `${qs.statsSummary.topThreeSharePct.toFixed(1)}%`,
          },
        ]
      : undefined;

    slides.push({
      id: `rep-s-${slideCounter}`,
      slideNumber: slideCounter++,
      kind: 'query_analysis',
      title: qs.question,
      subtitle: `Analysis #${qs.orderIndex} · Tables: ${qs.tablesUsed.join(', ')} · ${qs.rowCount} rows`,
      bullets: [
        qs.interpretation,
        ...qs.observations.slice(0, 3),
      ],
      metrics: statsMetrics,
      chartPngBase64: qs.includeChart ? themedChart?.pngBase64 : undefined,
      chartCaption: themedChart?.caption,
      tableData: qs.includeChart && themedChart ? undefined : tableData,
      speakerNotes: `${qs.simpleExplanation} ${qs.technicalExplanation}`,
    });

    if (
      qs.includeChart &&
      themedChart &&
      qs.includeTable &&
      tableData &&
      visibleQueries.length <= 5
    ) {
      slides.push({
        id: `rep-s-${slideCounter}`,
        slideNumber: slideCounter++,
        kind: 'query_analysis',
        title: `${qs.question} — Data Breakdown`,
        subtitle: `Verified Tabular Evidence · Top ${tableData.rows.length} of ${qs.rowCount} rows`,
        bullets: qs.observations.slice(0, 4),
        tableData,
        speakerNotes: `Detailed underlying table for Analysis #${qs.orderIndex}: ${qs.table.sourceRef}`,
      });
    }
  }

  // Consolidated Key Findings Slide
  slides.push({
    id: `rep-s-${slideCounter}`,
    slideNumber: slideCounter++,
    kind: 'discoveries',
    title: 'Consolidated Key Findings',
    subtitle: 'Cross-Query Empirical Observations',
    bullets: report.keyFindings.slice(0, 6),
    speakerNotes: 'Summarize quantitative evidence surfaced across all executed queries.',
  });

  // Strategic Recommendations Slide
  slides.push({
    id: `rep-s-${slideCounter}`,
    slideNumber: slideCounter++,
    kind: 'recommendations',
    title: 'Strategic Business Recommendations',
    subtitle: 'Evidence-Backed Initiatives & Expected Impact',
    bullets: report.recommendations.slice(0, 4).map(
      (r) => `${r.recommendation} — Impact: ${r.benefit} (Evidence: ${r.evidence})`,
    ),
    speakerNotes: 'Review action owners, expected commercial benefit, and analytical limitations.',
  });

  // Final Conclusion Slide
  slides.push({
    id: `rep-s-${slideCounter}`,
    slideNumber: slideCounter++,
    kind: 'conclusion',
    title: 'Conclusion & Governance',
    subtitle: `${report.organizationName} · End of Briefing`,
    bullets: [
      report.conclusion,
      'All metrics trace directly to AST-validated read-only SQLite execution.',
      'Exported via QueryCart AI Presentation Studio.',
    ],
    speakerNotes: report.conclusion,
  });

  return persistPresentationDeck({
    workspaceId: wsId,
    templateId,
    title: `${report.title} (Deck)`,
    subtitle: `${report.projectName} · ${tpl.name} · ${report.authorName}`,
    prompt: `Converted from Report: ${report.title}`,
    dbId: report.dbId,
    slides,
    auditAction: 'REPORT_CONVERTED_TO_PPTX',
  });
}

function persistPresentationDeck(params: {
  workspaceId: string;
  templateId: PptTemplateId;
  title: string;
  subtitle: string;
  prompt: string;
  dbId: SampleDbId;
  slides: PresentationSlide[];
  auditAction: string;
}): GeneratedPresentation {
  const dbState = openStateDb();
  try {
    const ts = nowUtc();
    const info = dbState
      .prepare(
        `INSERT INTO generated_presentations (workspace_id, template_id, title, subtitle, prompt, db_id, slides_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        params.workspaceId,
        params.templateId,
        params.title,
        params.subtitle,
        params.prompt,
        params.dbId,
        JSON.stringify(params.slides),
        ts,
      );

    recordAuditEvent({
      workspaceId: params.workspaceId,
      action: params.auditAction,
      resourceType: 'presentation',
      resourceId: String(info.lastInsertRowid),
      detail: `${params.title} [${params.templateId}] (${params.slides.length} slides)`,
    });

    return {
      id: Number(info.lastInsertRowid),
      workspaceId: params.workspaceId,
      templateId: params.templateId,
      title: params.title,
      subtitle: params.subtitle,
      prompt: params.prompt,
      dbId: params.dbId,
      slides: params.slides,
      createdAt: ts,
    };
  } finally {
    dbState.close();
  }
}

export function listPresentations(workspaceId: string): GeneratedPresentation[] {
  const db = openStateDb();
  try {
    const rows = db
      .prepare('SELECT * FROM generated_presentations WHERE workspace_id = ? ORDER BY id DESC LIMIT 30')
      .all(resolveWorkspaceId(workspaceId)) as Array<Record<string, unknown>>;
    return rows.map((r) => {
      let parsedSlides: PresentationSlide[] = [];
      try {
        const raw = JSON.parse(String(r.slides_json ?? '[]'));
        if (Array.isArray(raw)) parsedSlides = raw as PresentationSlide[];
      } catch {
        parsedSlides = [];
      }
      return {
        id: Number(r.id),
        workspaceId: String(r.workspace_id),
        templateId: resolvePptTemplateId(typeof r.template_id === 'string' ? r.template_id : undefined),
        title: String(r.title),
        subtitle: String(r.subtitle ?? ''),
        prompt: String(r.prompt ?? ''),
        dbId: resolveSampleDbId(String(r.db_id ?? 'retail_2025')),
        slides: parsedSlides,
        createdAt: String(r.created_at),
      };
    });
  } finally {
    db.close();
  }
}

function registerDeckPdfFonts(doc: PDFKit.PDFDocument) {
  let sans = 'Helvetica';
  let sansBold = 'Helvetica-Bold';
  let serifBold = 'Times-Bold';
  let monoBold = 'Courier-Bold';
  const candidates: Array<[string, string, (n: string) => void]> = [
    ['NotoSans-Regular', '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf', (n) => (sans = n)],
    ['NotoSans-Bold', '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf', (n) => (sansBold = n)],
    ['NotoSerif-Bold', '/usr/share/fonts/truetype/noto/NotoSerif-Bold.ttf', (n) => (serifBold = n)],
    ['JetBrainsMono-SemiBold', '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-SemiBold.ttf', (n) => (monoBold = n)],
  ];
  for (const [name, fp, setter] of candidates) {
    if (fs.existsSync(fp)) {
      doc.registerFont(name, fp);
      setter(name);
    }
  }
  return { sans, sansBold, serifBold, monoBold };
}

export async function exportPresentationPdf(deck: GeneratedPresentation): Promise<Buffer> {
  const tpl = PPT_TEMPLATES[resolvePptTemplateId(deck.templateId)];

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: [960, 540],
      margins: { top: 44, bottom: 40, left: 52, right: 52 },
    });
    const fonts = registerDeckPdfFonts(doc);
    const titleFont = tpl.majorFont === 'Georgia' ? fonts.serifBold : fonts.sansBold;
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    deck.slides.forEach((slide, idx) => {
      if (idx > 0) doc.addPage({ size: [960, 540], margins: { top: 44, bottom: 40, left: 52, right: 52 } });

      if (slide.kind === 'title' || idx === 0) {
        doc.rect(0, 0, 960, 540).fill(`#${tpl.coverBgHex}`);
        doc.rect(0, 0, 18, 540).fill(`#${tpl.primaryAccentHex}`);
        doc.rect(0, 526, 960, 14).fill(`#${tpl.secondaryAccentHex}`);

        doc
          .fillColor(`#${tpl.primaryAccentHex}`)
          .font(fonts.monoBold)
          .fontSize(11)
          .text(`${tpl.name.toUpperCase()}  ·  EXECUTIVE ANALYTICS DECK`, 58, 92);

        doc
          .fillColor('#FFFFFF')
          .font(titleFont)
          .fontSize(30)
          .text(slide.title, 58, 128, { width: 830, lineGap: 4 });

        doc
          .fillColor('#CBD5E1')
          .font(fonts.sans)
          .fontSize(14)
          .text(slide.subtitle, 58, Math.min(doc.y + 18, 310), { width: 820 });

        const metaY = 395;
        slide.bullets.slice(0, 4).forEach((b, bIdx) => {
          const bx = 58 + (bIdx % 2) * 425;
          const by = metaY + Math.floor(bIdx / 2) * 42;
          doc.roundedRect(bx, by, 405, 34, 5).fill('#1E293B');
          doc.fillColor('#E2E8F0').font(fonts.sans).fontSize(10).text(b, bx + 12, by + 11, { width: 380 });
        });
        return;
      }

      // Standard / Content slide canvas
      doc.rect(0, 0, 960, 540).fill(`#${tpl.slideBgHex}`);
      doc.rect(0, 0, 960, 86).fill(`#${tpl.headerBgHex}`);
      doc.rect(0, 86, 960, 4).fill(`#${tpl.primaryAccentHex}`);

      doc
        .fillColor(`#${tpl.primaryAccentHex}`)
        .font(fonts.monoBold)
        .fontSize(9.5)
        .text(`SLIDE ${slide.slideNumber} / ${deck.slides.length}  ·  ${slide.kind.replace(/_/g, ' ').toUpperCase()}`, 52, 20);
      const pdfHeaderTitleSize = slide.title.length > 68 ? 15.5 : slide.title.length > 48 ? 17.5 : 20;
      doc
        .fillColor('#FFFFFF')
        .font(titleFont)
        .fontSize(pdfHeaderTitleSize)
        .text(slide.title.slice(0, 108), 52, 38, { width: 856, ellipsis: true });

      doc
        .fillColor(`#${tpl.mutedTextHex}`)
        .font(fonts.sans)
        .fontSize(11)
        .text(slide.subtitle, 52, 102, { width: 856 });

      let y = 128;
      if (slide.metrics && slide.metrics.length > 0) {
        const boxW = 202;
        slide.metrics.slice(0, 4).forEach((m, mIdx) => {
          const x = 52 + mIdx * 218;
          doc.roundedRect(x, y, boxW, 70, 6).fillAndStroke(`#${tpl.cardBgHex}`, `#${tpl.cardBorderHex}`);
          doc.rect(x, y, boxW, 4).fill(`#${tpl.primaryAccentHex}`);
          doc
            .fillColor(`#${tpl.mutedTextHex}`)
            .font(fonts.sansBold)
            .fontSize(9)
            .text(m.label.toUpperCase(), x + 12, y + 13, { width: boxW - 24, lineBreak: false });
          doc
            .fillColor(`#${tpl.primaryAccentHex}`)
            .font(fonts.monoBold)
            .fontSize(16.5)
            .text(m.value, x + 12, y + 34, { width: boxW - 24, lineBreak: false });
        });
        y += 88;
      }

      const rightTopY = y;
      const rightAvailH = Math.max(180, 474 - rightTopY);
      const hasChart = Boolean(slide.chartPngBase64);
      const hasTable = !hasChart && Boolean(slide.tableData && slide.tableData.rows.length > 0);
      const textWidth = hasChart || hasTable ? 390 : 856;

      doc.fillColor(`#${tpl.bodyTextHex}`).font(fonts.sans).fontSize(11);
      for (const bullet of slide.bullets.slice(0, 6)) {
        if (y > 468) break;
        doc.text(`▪  ${bullet}`, 52, y, { width: textWidth, lineGap: 3.2 });
        y = doc.y + 8;
      }

      if (hasChart && slide.chartPngBase64) {
        try {
          const imgBuf = Buffer.from(slide.chartPngBase64, 'base64');
          const dims = getPngDimensions(imgBuf);
          const frameW = 440;
          const innerMaxW = frameW - 20;
          const innerMaxH = rightAvailH - 36;
          let drawW = innerMaxW;
          let drawH = innerMaxH;
          if (dims) {
            const scale = Math.min(innerMaxW / dims.width, innerMaxH / dims.height);
            drawW = Math.round(dims.width * scale);
            drawH = Math.round(dims.height * scale);
          }
          doc.roundedRect(468, rightTopY, frameW, rightAvailH, 6).fillAndStroke(`#${tpl.cardBgHex}`, `#${tpl.cardBorderHex}`);
          const drawX = 468 + (frameW - drawW) / 2;
          const drawY = rightTopY + Math.max(10, (innerMaxH - drawH) / 2 + 4);
          doc.image(imgBuf, drawX, drawY, { width: drawW, height: drawH });
          if (slide.chartCaption) {
            doc
              .fillColor(`#${tpl.mutedTextHex}`)
              .font(fonts.sans)
              .fontSize(8)
              .text(slide.chartCaption, 478, rightTopY + rightAvailH - 22, { width: 420, align: 'center', lineBreak: false });
          }
        } catch {
          // Ignore chart decode issue
        }
      } else if (hasTable && slide.tableData) {
        const tx = 468;
        const tw = 440;
        const cols = slide.tableData.headers.slice(0, 4);
        const colW = tw / Math.max(cols.length, 1);
        let ty = rightTopY;

        doc.rect(tx, ty, tw, 24).fill(`#${tpl.tableHeaderHex}`);
        doc.fillColor('#FFFFFF').font(fonts.sansBold).fontSize(8.5);
        cols.forEach((h, hi) => {
          doc.text(h.slice(0, 18), tx + hi * colW + 6, ty + 7, { width: colW - 12, lineBreak: false });
        });
        ty += 24;

        slide.tableData.rows.slice(0, 7).forEach((row, rIdx) => {
          doc.rect(tx, ty, tw, 24).fill(rIdx % 2 === 1 ? `#${tpl.zebraRowHex}` : `#${tpl.slideBgHex}`);
          doc.fillColor(`#${tpl.bodyTextHex}`).font(fonts.sans).fontSize(8.5);
          cols.forEach((_, ci) => {
            const val = String(row[ci] ?? '—').slice(0, 20);
            const isNum = /^[$+\-\d,.\s%]+$/.test(val);
            doc.text(val, tx + ci * colW + 6, ty + 7, {
              width: colW - 12,
              align: isNum && ci > 0 ? 'right' : 'left',
              lineBreak: false,
            });
          });
          ty += 24;
        });
      }

      doc
        .strokeColor(`#${tpl.cardBorderHex}`)
        .lineWidth(0.6)
        .moveTo(52, 496)
        .lineTo(908, 496)
        .stroke();
      doc
        .fillColor(`#${tpl.mutedTextHex}`)
        .font(fonts.sans)
        .fontSize(8.5)
        .text(`${deck.title.slice(0, 62)}  ·  ${tpl.name}`, 52, 506);
      doc
        .font(fonts.monoBold)
        .fontSize(8.5)
        .text(`${slide.slideNumber} / ${deck.slides.length}`, 820, 506, { width: 88, align: 'right' });
    });

    doc.end();
  });
}

function buildPptxTableXml(
  shapeId: number,
  tableData: PresentationTableData,
  tpl: PptTemplateMeta,
  x: number,
  y: number,
  cx: number,
  cy: number,
): string {
  const headers = tableData.headers.slice(0, 4);
  const rows = tableData.rows.slice(0, 7);
  const colW = Math.floor(cx / Math.max(headers.length, 1));
  const rowH = Math.min(440000, Math.floor(cy / (rows.length + 1)));
  const actualCy = rowH * (rows.length + 1);

  const gridCols = headers.map(() => `<a:gridCol w="${colW}"/>`).join('');

  const headerCells = headers
    .map(
      (h, hIdx) => `<a:tc>
      <a:txBody><a:bodyPr wrap="square" anchor="ctr"/><a:lstStyle/>
        <a:p><a:pPr algn="${hIdx > 0 && /rev|order|unit|amount|value|delta|total|2024|2025|row/i.test(h) ? 'r' : 'l'}"/><a:r><a:rPr lang="en-US" sz="1100" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:latin typeface="${tpl.minorFont}"/></a:rPr><a:t>${xmlEscape(h)}</a:t></a:r></a:p>
      </a:txBody>
      <a:tcPr marL="91440" marR="91440" marT="54864" marB="54864" anchor="ctr"><a:solidFill><a:srgbClr val="${tpl.tableHeaderHex}"/></a:solidFill></a:tcPr>
    </a:tc>`,
    )
    .join('');

  const dataRowsXml = rows
    .map((row, rIdx) => {
      const bg = rIdx % 2 === 1 ? tpl.zebraRowHex : tpl.slideBgHex;
      const cells = headers
        .map((_, cIdx) => {
          const val = String(row[cIdx] ?? '—');
          const isNumericCell = cIdx > 0 && /^[$+\-\d,.\s%]+$/.test(val);
          return `<a:tc>
          <a:txBody><a:bodyPr wrap="square" anchor="ctr"/><a:lstStyle/>
            <a:p><a:pPr algn="${isNumericCell ? 'r' : 'l'}"/><a:r><a:rPr lang="en-US" sz="1050"><a:solidFill><a:srgbClr val="${tpl.bodyTextHex}"/></a:solidFill><a:latin typeface="${tpl.minorFont}"/></a:rPr><a:t>${xmlEscape(val)}</a:t></a:r></a:p>
          </a:txBody>
          <a:tcPr marL="91440" marR="91440" marT="45720" marB="45720" anchor="ctr"><a:solidFill><a:srgbClr val="${bg}"/></a:solidFill>
            <a:lnB w="6350"><a:solidFill><a:srgbClr val="${tpl.cardBorderHex}"/></a:solidFill></a:lnB>
          </a:tcPr>
        </a:tc>`;
        })
        .join('');
      return `<a:tr h="${rowH}">${cells}</a:tr>`;
    })
    .join('');

  return `<p:graphicFrame>
    <p:nvGraphicFramePr>
      <p:cNvPr id="${shapeId}" name="DataTable"/>
      <p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr>
      <p:nvPr/>
    </p:nvGraphicFramePr>
    <p:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${actualCy}"/></p:xfrm>
    <a:graphic>
      <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">
        <a:tbl>
          <a:tblPr firstRow="1" bandRow="1"/>
          <a:tblGrid>${gridCols}</a:tblGrid>
          <a:tr h="${rowH}">${headerCells}</a:tr>
          ${dataRowsXml}
        </a:tbl>
      </a:graphicData>
    </a:graphic>
  </p:graphicFrame>`;
}

function buildPptxRect(params: {
  id: number;
  name: string;
  prst?: 'rect' | 'roundRect';
  x: number;
  y: number;
  cx: number;
  cy: number;
  fillHex: string;
  borderHex?: string;
  anchor?: 't' | 'ctr';
  textParagraphsXml?: string;
}): string {
  const { id, name, prst = 'rect', x, y, cx, cy, fillHex, borderHex, anchor = 'ctr', textParagraphsXml } = params;
  const ln = borderHex
    ? `<a:ln w="9525"><a:solidFill><a:srgbClr val="${borderHex}"/></a:solidFill></a:ln>`
    : '<a:ln><a:noFill/></a:ln>';
  const txBody = textParagraphsXml
    ? `<p:txBody><a:bodyPr wrap="square" anchor="${anchor}" lIns="137160" rIns="137160" tIns="114300" bIns="91440"/><a:lstStyle/>${textParagraphsXml}</p:txBody>`
    : '';
  return `<p:sp>
    <p:nvSpPr><p:cNvPr id="${id}" name="${xmlEscape(name)}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
    <p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${fillHex}"/></a:solidFill>${ln}</p:spPr>
    ${txBody}
  </p:sp>`;
}

function buildPptxTextBox(params: {
  id: number;
  name: string;
  x: number;
  y: number;
  cx: number;
  cy: number;
  anchor?: 't' | 'ctr';
  paragraphsXml: string;
}): string {
  return `<p:sp>
    <p:nvSpPr><p:cNvPr id="${params.id}" name="${xmlEscape(params.name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
    <p:spPr><a:xfrm><a:off x="${params.x}" y="${params.y}"/><a:ext cx="${params.cx}" cy="${params.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>
    <p:txBody><a:bodyPr wrap="square" anchor="${params.anchor ?? 't'}" lIns="72000" rIns="72000" tIns="36000" bIns="36000"/><a:lstStyle/>${params.paragraphsXml}</p:txBody>
  </p:sp>`;
}

export async function exportPresentationPptx(deck: GeneratedPresentation): Promise<Buffer> {
  // Premium multi-template OpenXML Presentation (.pptx) built cleanly with JSZip
  const tpl = PPT_TEMPLATES[resolvePptTemplateId(deck.templateId)];
  const zip = new JSZip();
  const slideCount = deck.slides.length;

  const imageMediaFiles: Array<{ rId: string; filename: string; buf: Buffer }> = [];
  const slideMediaMap = new Map<number, string>();

  deck.slides.forEach((s, idx) => {
    if (s.chartPngBase64) {
      const filename = `image${idx + 1}.png`;
      const rId = `rIdImg${idx + 1}`;
      imageMediaFiles.push({
        rId,
        filename,
        buf: Buffer.from(s.chartPngBase64, 'base64'),
      });
      slideMediaMap.set(idx + 1, rId);
    }
  });

  const contentTypesSlides = deck.slides
    .map(
      (_, i) =>
        `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
         <Override PartName="/ppt/notesSlides/notesSlide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`,
    )
    .join('');

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  ${contentTypesSlides}
</Types>`,
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`,
  );

  const sldIdLst = deck.slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join('');

  zip.file(
    'ppt/presentation.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst>
  <p:sldIdLst>${sldIdLst}</p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`,
  );

  const presRels = [
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="notesMasters/notesMaster1.xml"/>',
    ...deck.slides.map(
      (_, i) =>
        `<Relationship Id="rId${i + 3}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`,
    ),
  ].join('');

  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${presRels}</Relationships>`,
  );

  zip.file(
    'ppt/theme/theme1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${xmlEscape(tpl.name)}">
  <a:themeElements>
    <a:clrScheme name="${xmlEscape(tpl.name)}">
      <a:dk1><a:srgbClr val="${tpl.titleTextHex}"/></a:dk1><a:lt1><a:srgbClr val="${tpl.slideBgHex}"/></a:lt1>
      <a:dk2><a:srgbClr val="${tpl.headerBgHex}"/></a:dk2><a:lt2><a:srgbClr val="${tpl.cardBgHex}"/></a:lt2>
      <a:accent1><a:srgbClr val="${tpl.primaryAccentHex}"/></a:accent1><a:accent2><a:srgbClr val="${tpl.secondaryAccentHex}"/></a:accent2>
      <a:accent3><a:srgbClr val="10B981"/></a:accent3><a:accent4><a:srgbClr val="F59E0B"/></a:accent4>
      <a:accent5><a:srgbClr val="EC4899"/></a:accent5><a:accent6><a:srgbClr val="06B6D4"/></a:accent6>
      <a:hlink><a:srgbClr val="${tpl.primaryAccentHex}"/></a:hlink><a:folHlink><a:srgbClr val="${tpl.secondaryAccentHex}"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="QueryCartFonts">
      <a:majorFont><a:latin typeface="${tpl.majorFont}"/></a:majorFont>
      <a:minorFont><a:latin typeface="${tpl.minorFont}"/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="QueryCartFmt">
      <a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
      <a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
      <a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
      <a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>
    </a:fmtScheme>
  </a:themeElements>
</a:theme>`,
  );

  zip.file(
    'ppt/slideMasters/slideMaster1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`,
  );

  zip.file(
    'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`,
  );

  zip.file(
    'ppt/slideLayouts/slideLayout1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
</p:sldLayout>`,
  );

  zip.file(
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`,
  );

  zip.file(
    'ppt/notesMasters/notesMaster1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notesMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
</p:notesMaster>`,
  );

  zip.file(
    'ppt/notesMasters/_rels/notesMaster1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`,
  );

  for (const media of imageMediaFiles) {
    zip.file(`ppt/media/${media.filename}`, media.buf);
  }

  for (let i = 0; i < slideCount; i++) {
    const slide = deck.slides[i]!;
    const slideNum = i + 1;
    const imgRelId = slideMediaMap.get(slideNum);

    let shapesXml = '';
    let nextId = 2;

    if (slide.kind === 'title' || i === 0) {
      // HERO COVER SLIDE
      shapesXml += buildPptxRect({
        id: nextId++,
        name: 'LeftAccentRibbon',
        x: 0,
        y: 0,
        cx: 220000,
        cy: 6858000,
        fillHex: tpl.primaryAccentHex,
      });
      shapesXml += buildPptxRect({
        id: nextId++,
        name: 'BottomAccentStripe',
        x: 0,
        y: 6680000,
        cx: 12192000,
        cy: 178000,
        fillHex: tpl.secondaryAccentHex,
      });
      shapesXml += buildPptxRect({
        id: nextId++,
        name: 'DeckTagPill',
        prst: 'roundRect',
        x: 780000,
        y: 900000,
        cx: 4500000,
        cy: 390000,
        fillHex: tpl.primaryAccentHex,
        textParagraphsXml: `<a:p><a:r><a:rPr lang="en-US" sz="1100" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:latin typeface="${tpl.minorFont}"/></a:rPr><a:t>OFFICIAL ANALYTICS PRESENTATION  ·  ${xmlEscape(tpl.name.toUpperCase())}</a:t></a:r></a:p>`,
      });
      const heroFontSz = slide.title.length > 62 ? 2600 : slide.title.length > 42 ? 3100 : 3600;
      shapesXml += buildPptxTextBox({
        id: nextId++,
        name: 'HeroTitle',
        x: 780000,
        y: 1520000,
        cx: 10500000,
        cy: 2300000,
        anchor: 't',
        paragraphsXml: `
          <a:p><a:r><a:rPr lang="en-US" sz="${heroFontSz}" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:latin typeface="${tpl.majorFont}"/></a:rPr><a:t>${xmlEscape(slide.title)}</a:t></a:r></a:p>
          <a:p><a:spaceBefore><a:spcPts val="1200"/></a:spaceBefore><a:r><a:rPr lang="en-US" sz="1550"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill><a:latin typeface="${tpl.minorFont}"/></a:rPr><a:t>${xmlEscape(slide.subtitle)}</a:t></a:r></a:p>
        `,
      });

      // 2x2 Metadata Cards at bottom of Hero Slide
      slide.bullets.slice(0, 4).forEach((b, bIdx) => {
        const col = bIdx % 2;
        const row = Math.floor(bIdx / 2);
        const mx = 780000 + col * 5350000;
        const my = 4450000 + row * 720000;
        shapesXml += buildPptxRect({
          id: nextId++,
          name: `CoverMeta${bIdx + 1}`,
          prst: 'roundRect',
          x: mx,
          y: my,
          cx: 5150000,
          cy: 560000,
          fillHex: '1E293B',
          borderHex: tpl.primaryAccentHex,
          anchor: 'ctr',
          textParagraphsXml: `<a:p><a:r><a:rPr lang="en-US" sz="1200"><a:solidFill><a:srgbClr val="F8FAFC"/></a:solidFill><a:latin typeface="${tpl.minorFont}"/></a:rPr><a:t>${xmlEscape(b)}</a:t></a:r></a:p>`,
        });
      });
    } else {
      // CONTENT SLIDE CHROME (Header Banner + Accent Rule + Footer)
      shapesXml += buildPptxRect({
        id: nextId++,
        name: 'HeaderBanner',
        x: 0,
        y: 0,
        cx: 12192000,
        cy: 1120000,
        fillHex: tpl.headerBgHex,
      });
      shapesXml += buildPptxRect({
        id: nextId++,
        name: 'HeaderAccentLine',
        x: 0,
        y: 1120000,
        cx: 12192000,
        cy: 55000,
        fillHex: tpl.primaryAccentHex,
      });
      const contentTitleSz = slide.title.length > 68 ? 1850 : slide.title.length > 50 ? 2100 : 2400;
      shapesXml += buildPptxTextBox({
        id: nextId++,
        name: 'SlideHeaderTitle',
        x: 560000,
        y: 130000,
        cx: 11000000,
        cy: 920000,
        anchor: 'ctr',
        paragraphsXml: `
          <a:p><a:r><a:rPr lang="en-US" sz="1000" b="1"><a:solidFill><a:srgbClr val="${tpl.primaryAccentHex}"/></a:solidFill><a:latin typeface="${tpl.minorFont}"/></a:rPr><a:t>${xmlEscape(slide.kind.replace(/_/g, ' ').toUpperCase())}  ·  SLIDE ${slide.slideNumber} OF ${slideCount}</a:t></a:r></a:p>
          <a:p><a:r><a:rPr lang="en-US" sz="${contentTitleSz}" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:latin typeface="${tpl.majorFont}"/></a:rPr><a:t>${xmlEscape(slide.title)}</a:t></a:r></a:p>
        `,
      });
      shapesXml += buildPptxTextBox({
        id: nextId++,
        name: 'SlideSubtitle',
        x: 560000,
        y: 1260000,
        cx: 11000000,
        cy: 380000,
        paragraphsXml: `<a:p><a:r><a:rPr lang="en-US" sz="1300"><a:solidFill><a:srgbClr val="${tpl.mutedTextHex}"/></a:solidFill><a:latin typeface="${tpl.minorFont}"/></a:rPr><a:t>${xmlEscape(slide.subtitle)}</a:t></a:r></a:p>`,
      });

      let contentTopY = 1720000;

      // Render KPI Metric Cards when present
      if (slide.metrics && slide.metrics.length > 0) {
        const cards = slide.metrics.slice(0, 4);
        const cardGap = 240000;
        const totalAvailW = 11072000;
        const cardW = Math.floor((totalAvailW - cardGap * (cards.length - 1)) / cards.length);

        cards.forEach((m, cIdx) => {
          const cxPos = 560000 + cIdx * (cardW + cardGap);
          shapesXml += buildPptxRect({
            id: nextId++,
            name: `KpiCard${cIdx + 1}`,
            prst: 'roundRect',
            x: cxPos,
            y: contentTopY,
            cx: cardW,
            cy: 1120000,
            fillHex: tpl.cardBgHex,
            borderHex: tpl.cardBorderHex,
            anchor: 'ctr',
            textParagraphsXml: `
              <a:p><a:r><a:rPr lang="en-US" sz="1050" b="1"><a:solidFill><a:srgbClr val="${tpl.mutedTextHex}"/></a:solidFill><a:latin typeface="${tpl.minorFont}"/></a:rPr><a:t>${xmlEscape(m.label.toUpperCase())}</a:t></a:r></a:p>
              <a:p><a:spaceBefore><a:spcPts val="500"/></a:spaceBefore><a:r><a:rPr lang="en-US" sz="2100" b="1"><a:solidFill><a:srgbClr val="${tpl.primaryAccentHex}"/></a:solidFill><a:latin typeface="${tpl.majorFont}"/></a:rPr><a:t>${xmlEscape(m.value)}</a:t></a:r></a:p>
            `,
          });
          shapesXml += buildPptxRect({
            id: nextId++,
            name: `KpiBar${cIdx + 1}`,
            x: cxPos,
            y: contentTopY,
            cx: cardW,
            cy: 55000,
            fillHex: cIdx % 2 === 0 ? tpl.primaryAccentHex : tpl.secondaryAccentHex,
          });
        });

        contentTopY += 1290000;
      }

      const hasChart = Boolean(imgRelId);
      const hasTable = !hasChart && Boolean(slide.tableData && slide.tableData.rows.length > 0);
      const bodyAvailH = 6260000 - contentTopY;

      if (slide.kind === 'recommendations' && !hasChart && !hasTable) {
        // Numbered Recommendation Cards
        const recs = slide.bullets.slice(0, 4);
        const cardH = Math.min(1020000, Math.floor((bodyAvailH - 120000 * recs.length) / Math.max(recs.length, 1)));
        recs.forEach((rec, rIdx) => {
          const ry = contentTopY + rIdx * (cardH + 120000);
          shapesXml += buildPptxRect({
            id: nextId++,
            name: `RecCard${rIdx + 1}`,
            prst: 'roundRect',
            x: 560000,
            y: ry,
            cx: 11072000,
            cy: cardH,
            fillHex: tpl.cardBgHex,
            borderHex: tpl.cardBorderHex,
            anchor: 'ctr',
            textParagraphsXml: `<a:p><a:r><a:rPr lang="en-US" sz="1350" b="1"><a:solidFill><a:srgbClr val="${tpl.primaryAccentHex}"/></a:solidFill><a:latin typeface="${tpl.minorFont}"/></a:rPr><a:t>0${rIdx + 1}   </a:t></a:r><a:r><a:rPr lang="en-US" sz="1350"><a:solidFill><a:srgbClr val="${tpl.bodyTextHex}"/></a:solidFill><a:latin typeface="${tpl.minorFont}"/></a:rPr><a:t>${xmlEscape(rec)}</a:t></a:r></a:p>`,
          });
        });
      } else {
        // Two-column split (Insight card on left + Chart or Native Table on right) OR single clean insight card
        const leftCardW = hasChart || hasTable ? 4700000 : 11072000;
        const bulletFontSize = hasChart || hasTable ? 1250 : 1450;

        const bulletParas = slide.bullets
          .slice(0, 6)
          .map(
            (b) =>
              `<a:p><a:spaceAfter><a:spcPts val="800"/></a:spaceAfter><a:r><a:rPr lang="en-US" sz="${bulletFontSize}" b="1"><a:solidFill><a:srgbClr val="${tpl.primaryAccentHex}"/></a:solidFill></a:rPr><a:t>▪  </a:t></a:r><a:r><a:rPr lang="en-US" sz="${bulletFontSize}"><a:solidFill><a:srgbClr val="${tpl.bodyTextHex}"/></a:solidFill><a:latin typeface="${tpl.minorFont}"/></a:rPr><a:t>${xmlEscape(b)}</a:t></a:r></a:p>`,
          )
          .join('');

        shapesXml += buildPptxRect({
          id: nextId++,
          name: 'InsightsPanel',
          prst: 'roundRect',
          x: 560000,
          y: contentTopY,
          cx: leftCardW,
          cy: bodyAvailH,
          fillHex: tpl.cardBgHex,
          borderHex: tpl.cardBorderHex,
          anchor: 't',
          textParagraphsXml: bulletParas,
        });

        if (hasChart && imgRelId) {
          const frameX = 5520000;
          const frameW = 6112000;
          shapesXml += buildPptxRect({
            id: nextId++,
            name: 'ChartFrame',
            prst: 'roundRect',
            x: frameX,
            y: contentTopY,
            cx: frameW,
            cy: bodyAvailH,
            fillHex: tpl.cardBgHex,
            borderHex: tpl.cardBorderHex,
          });
          const mediaEntry = imageMediaFiles.find((m) => m.rId === imgRelId);
          const pngDims = mediaEntry ? getPngDimensions(mediaEntry.buf) : null;
          const innerMaxW = frameW - 240000;
          const captionBand = slide.chartCaption ? 340000 : 140000;
          const innerMaxH = Math.max(900000, bodyAvailH - captionBand - 160000);
          let picW = innerMaxW;
          let picH = innerMaxH;
          if (pngDims) {
            const scale = Math.min(innerMaxW / pngDims.width, innerMaxH / pngDims.height);
            picW = Math.round(pngDims.width * scale);
            picH = Math.round(pngDims.height * scale);
          }
          const picX = frameX + Math.round((frameW - picW) / 2);
          const picY = contentTopY + Math.round((innerMaxH - picH) / 2) + 80000;
          shapesXml += `<p:pic>
            <p:nvPicPr><p:cNvPr id="${nextId++}" name="AnalyticsChart"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
            <p:blipFill><a:blip r:embed="${imgRelId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
            <p:spPr><a:xfrm><a:off x="${picX}" y="${picY}"/><a:ext cx="${picW}" cy="${picH}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
          </p:pic>`;

          if (slide.chartCaption) {
            shapesXml += buildPptxTextBox({
              id: nextId++,
              name: 'ChartCaption',
              x: frameX + 120000,
              y: contentTopY + bodyAvailH - 300000,
              cx: frameW - 240000,
              cy: 240000,
              paragraphsXml: `<a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="en-US" sz="950" i="1"><a:solidFill><a:srgbClr val="${tpl.mutedTextHex}"/></a:solidFill><a:latin typeface="${tpl.minorFont}"/></a:rPr><a:t>${xmlEscape(slide.chartCaption)}</a:t></a:r></a:p>`,
            });
          }
        } else if (hasTable && slide.tableData) {
          shapesXml += buildPptxTableXml(
            nextId++,
            slide.tableData,
            tpl,
            5520000,
            contentTopY,
            6112000,
            bodyAvailH,
          );
        }
      }

      // Slide Footer Divider & Metadata
      shapesXml += buildPptxRect({
        id: nextId++,
        name: 'FooterDivider',
        x: 560000,
        y: 6420000,
        cx: 11072000,
        cy: 15000,
        fillHex: tpl.cardBorderHex,
      });
      shapesXml += buildPptxTextBox({
        id: nextId++,
        name: 'FooterText',
        x: 560000,
        y: 6450000,
        cx: 11072000,
        cy: 300000,
        paragraphsXml: `<a:p><a:r><a:rPr lang="en-US" sz="950"><a:solidFill><a:srgbClr val="${tpl.mutedTextHex}"/></a:solidFill><a:latin typeface="${tpl.minorFont}"/></a:rPr><a:t>${xmlEscape(deck.title.slice(0, 68))}  ·  ${xmlEscape(tpl.name)}  ·  Slide ${slide.slideNumber} of ${slideCount}</a:t></a:r></a:p>`,
      });
    }

    const slideBgColor = slide.kind === 'title' || i === 0 ? tpl.coverBgHex : tpl.slideBgHex;

    zip.file(
      `ppt/slides/slide${slideNum}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="${slideBgColor}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      ${shapesXml}
    </p:spTree>
  </p:cSld>
</p:sld>`,
    );

    const slideRels = [
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>',
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${slideNum}.xml"/>`,
      ...(imgRelId
        ? [
            `<Relationship Id="${imgRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${slideNum}.png"/>`,
          ]
        : []),
    ].join('');

    zip.file(
      `ppt/slides/_rels/slide${slideNum}.xml.rels`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${slideRels}</Relationships>`,
    );

    zip.file(
      `ppt/notesSlides/notesSlide${slideNum}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
    <p:sp>
      <p:nvSpPr><p:cNvPr id="2" name="NotesText"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="685800" y="4572000"/><a:ext cx="5486400" cy="4000000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
      <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1200"/><a:t>${xmlEscape(slide.speakerNotes || '')}</a:t></a:r></a:p></p:txBody>
    </p:sp>
  </p:spTree></p:cSld>
</p:notes>`,
    );

    zip.file(
      `ppt/notesSlides/_rels/notesSlide${slideNum}.xml.rels`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="../notesMasters/notesMaster1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide${slideNum}.xml"/>
</Relationships>`,
    );
  }

  const out = await zip.generateAsync({ type: 'nodebuffer' });
  return Buffer.from(out);
}
