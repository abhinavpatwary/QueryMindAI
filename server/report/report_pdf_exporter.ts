import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import type {
  FormattedReportTable,
  GeneratedReportDocument,
  ReportTemplateId,
} from './report_types.ts';

interface PdfFontNames {
  sans: string;
  sansBold: string;
  sansItalic: string;
  sansBoldItalic: string;
  serif: string;
  serifBold: string;
  mono: string;
  monoBold: string;
}

interface ReportThemePalette {
  id: ReportTemplateId;
  label: string;
  coverBg: string;
  coverAccent: string;
  coverSubtle: string;
  headingColor: string;
  accentLine: string;
  tableHeaderBg: string;
  kpiCardBg: string;
  kpiValueColor: string;
  calloutBg: string;
  calloutBorder: string;
  useSerifDisplay: boolean;
}

const REPORT_THEMES: Record<ReportTemplateId, ReportThemePalette> = {
  executive_navy: {
    id: 'executive_navy',
    label: 'Executive Navy Corporate',
    coverBg: '#0B132B',
    coverAccent: '#2563EB',
    coverSubtle: '#93C5FD',
    headingColor: '#1E3A8A',
    accentLine: '#2563EB',
    tableHeaderBg: '#0F172A',
    kpiCardBg: '#F8FAFC',
    kpiValueColor: '#1D4ED8',
    calloutBg: '#EFF6FF',
    calloutBorder: '#2563EB',
    useSerifDisplay: false,
  },
  boardroom_slate: {
    id: 'boardroom_slate',
    label: 'Boardroom Slate & Amber',
    coverBg: '#111827',
    coverAccent: '#D97706',
    coverSubtle: '#FCD34D',
    headingColor: '#111827',
    accentLine: '#D97706',
    tableHeaderBg: '#1F2937',
    kpiCardBg: '#F9FAFB',
    kpiValueColor: '#B45309',
    calloutBg: '#FFFBEB',
    calloutBorder: '#D97706',
    useSerifDisplay: false,
  },
  editorial_serif: {
    id: 'editorial_serif',
    label: 'Editorial Publication Serif',
    coverBg: '#1C1917',
    coverAccent: '#991B1B',
    coverSubtle: '#FCA5A5',
    headingColor: '#7F1D1D',
    accentLine: '#991B1B',
    tableHeaderBg: '#292524',
    kpiCardBg: '#FAF8F5',
    kpiValueColor: '#991B1B',
    calloutBg: '#FEF2F2',
    calloutBorder: '#991B1B',
    useSerifDisplay: true,
  },
};

function registerReportFonts(doc: PDFKit.PDFDocument): PdfFontNames {
  const fonts: PdfFontNames = {
    sans: 'Helvetica',
    sansBold: 'Helvetica-Bold',
    sansItalic: 'Helvetica-Oblique',
    sansBoldItalic: 'Helvetica-BoldOblique',
    serif: 'Times-Roman',
    serifBold: 'Times-Bold',
    mono: 'Courier',
    monoBold: 'Courier-Bold',
  };

  const candidates: Array<[keyof PdfFontNames, string, string]> = [
    ['sans', 'NotoSans-Regular', '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf'],
    ['sansBold', 'NotoSans-Bold', '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf'],
    ['sansItalic', 'NotoSans-Italic', '/usr/share/fonts/truetype/noto/NotoSans-Italic.ttf'],
    ['sansBoldItalic', 'NotoSans-BoldItalic', '/usr/share/fonts/truetype/noto/NotoSans-BoldItalic.ttf'],
    ['serif', 'NotoSerif-Regular', '/usr/share/fonts/truetype/noto/NotoSerif-Regular.ttf'],
    ['serifBold', 'NotoSerif-Bold', '/usr/share/fonts/truetype/noto/NotoSerif-Bold.ttf'],
    ['mono', 'JetBrainsMono-Regular', '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Regular.ttf'],
    ['monoBold', 'JetBrainsMono-SemiBold', '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-SemiBold.ttf'],
  ];

  for (const [key, name, filePath] of candidates) {
    if (fs.existsSync(filePath)) {
      doc.registerFont(name, filePath);
      fonts[key] = name;
    }
  }

  return fonts;
}

function getPngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (!width || !height) return null;
  return { width, height };
}

function formatStatVal(value: number, isCurrency: boolean): string {
  if (!Number.isFinite(value)) return '—';
  if (isCurrency) {
    return `$${value.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  }
  return value.toLocaleString('en-US', { maximumFractionDigits: 1 });
}

function drawPdfTable(
  doc: PDFKit.PDFDocument,
  fonts: PdfFontNames,
  theme: ReportThemePalette,
  table: FormattedReportTable,
  rowsToRender: Array<Record<string, string>>,
) {
  const startX = doc.page.margins.left;
  const usableW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const cols = table.columns.slice(0, 6);
  if (cols.length === 0) return;

  const colW = usableW / cols.length;
  const rowH = 22;

  const ensureSpace = (needed: number) => {
    if (doc.y + needed > doc.page.height - doc.page.margins.bottom - 24) {
      doc.addPage();
    }
  };

  ensureSpace(58);
  doc.font(fonts.sansBold).fontSize(9.5).fillColor('#0F172A').text(table.caption, startX, doc.y);
  doc.moveDown(0.35);

  const drawHeaderRow = () => {
    const y = doc.y;
    doc.rect(startX, y, usableW, rowH + 2).fill(theme.tableHeaderBg);
    doc.font(fonts.sansBold).fontSize(8.2).fillColor('#FFFFFF');
    cols.forEach((col, i) => {
      const cellX = startX + i * colW + 6;
      doc.text(col.label.slice(0, 22), cellX, y + 6.5, {
        width: colW - 12,
        align: col.align,
        lineBreak: false,
      });
    });
    doc.y = y + rowH + 2;
  };

  drawHeaderRow();

  rowsToRender.forEach((row, rIdx) => {
    if (doc.y + rowH > doc.page.height - doc.page.margins.bottom - 24) {
      doc.addPage();
      drawHeaderRow();
    }
    const y = doc.y;
    doc.rect(startX, y, usableW, rowH).fill(rIdx % 2 === 1 ? '#F8FAFC' : '#FFFFFF');
    doc
      .strokeColor('#E2E8F0')
      .lineWidth(0.5)
      .moveTo(startX, y + rowH)
      .lineTo(startX + usableW, y + rowH)
      .stroke();

    cols.forEach((col, i) => {
      const val = (row[col.key] ?? '—').slice(0, 26);
      const cellX = startX + i * colW + 6;
      doc
        .font(col.align === 'right' ? fonts.mono : fonts.sans)
        .fontSize(8)
        .fillColor('#1E293B')
        .text(val, cellX, y + 6, {
          width: colW - 12,
          align: col.align,
          lineBreak: false,
        });
    });
    doc.y = y + rowH;
  });

  doc.moveDown(0.3);
  doc.font(fonts.sansItalic).fontSize(7.8).fillColor('#64748B').text(table.sourceRef, startX, doc.y);
  doc.moveDown(0.9);
}

export async function exportReportToPdfBuffer(report: GeneratedReportDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 64, bottom: 58, left: 50, right: 50 },
      bufferPages: true,
      info: {
        Title: report.title,
        Author: report.authorName,
        Subject: report.projectName,
        Creator: 'QueryCart AI Executive Analytics Engine',
      },
    });

    const fonts = registerReportFonts(doc);
    const theme = REPORT_THEMES[report.templateId ?? 'executive_navy'] ?? REPORT_THEMES.executive_navy;
    const displayFont = theme.useSerifDisplay ? fonts.serifBold : fonts.sansBold;

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const usableW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const leftX = doc.page.margins.left;

    // =========================================================================
    // 1. OFFICIAL EXECUTIVE COVER PAGE
    // =========================================================================
    doc.rect(0, 0, doc.page.width, 230).fill(theme.coverBg);
    doc.rect(0, 0, 12, doc.page.height).fill(theme.coverAccent);
    doc.rect(0, 226, doc.page.width, 4).fill(theme.coverAccent);

    doc
      .font(fonts.monoBold)
      .fontSize(9.5)
      .fillColor(theme.coverSubtle)
      .text(
        `${(report.organizationName || 'QUERYCART ENTERPRISE').toUpperCase()}  ·  OFFICIAL ANALYTICS BRIEFING`,
        leftX,
        46,
      );

    doc
      .font(displayFont)
      .fontSize(25)
      .fillColor('#FFFFFF')
      .text(report.title, leftX, 74, {
        width: usableW - 10,
        lineGap: 3,
      });

    doc
      .font(fonts.sans)
      .fontSize(12)
      .fillColor('#CBD5E1')
      .text(report.projectName, leftX, Math.min(doc.y + 10, 190), {
        width: usableW,
      });

    doc.y = 258;
    if (report.description) {
      const boxTop = doc.y;
      const descHeight = Math.max(
        52,
        doc.font(fonts.sans).fontSize(10.2).heightOfString(report.description, { width: usableW - 30, lineGap: 4 }) + 24,
      );
      doc
        .roundedRect(leftX, boxTop, usableW, descHeight, 6)
        .fillAndStroke(theme.calloutBg, '#E2E8F0');
      doc.rect(leftX, boxTop, 4, descHeight).fill(theme.calloutBorder);
      doc
        .font(fonts.sans)
        .fontSize(10.2)
        .fillColor('#1E293B')
        .text(report.description, leftX + 16, boxTop + 12, {
          width: usableW - 30,
          lineGap: 4,
        });
      doc.y = boxTop + descHeight + 16;
    }

    // Executive KPI Strip on Cover Page when available
    if (report.executiveKpis) {
      const kpiY = Math.max(doc.y + 4, 340);
      doc
        .font(fonts.sansBold)
        .fontSize(9)
        .fillColor('#475569')
        .text('VERIFIED DATABASE EXECUTIVE SNAPSHOT', leftX, kpiY);

      const cardW = (usableW - 24) / 4;
      const cards: Array<[string, string]> = [
        [
          'TOTAL REVENUE',
          `$${report.executiveKpis.totalRevenue.toLocaleString('en-US', { maximumFractionDigits: 0 })}`,
        ],
        ['ACTIVE ORDERS', report.executiveKpis.totalOrders.toLocaleString('en-US')],
        ['CUSTOMERS', report.executiveKpis.totalCustomers.toLocaleString('en-US')],
        [
          'AVG ORDER VALUE',
          `$${report.executiveKpis.averageOrderValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        ],
      ];

      cards.forEach(([label, val], idx) => {
        const cx = leftX + idx * (cardW + 8);
        const cy = kpiY + 16;
        doc.roundedRect(cx, cy, cardW, 66, 6).fillAndStroke(theme.kpiCardBg, '#CBD5E1');
        doc.rect(cx, cy, cardW, 3.5).fill(theme.coverAccent);
        doc
          .font(fonts.sansBold)
          .fontSize(7.3)
          .fillColor('#64748B')
          .text(label, cx + 10, cy + 12, { width: cardW - 20 });
        doc
          .font(fonts.monoBold)
          .fontSize(13.5)
          .fillColor(theme.kpiValueColor)
          .text(val, cx + 10, cy + 31, { width: cardW - 20 });
      });
      doc.y = kpiY + 102;
    }

    // Document Governance Metadata Table
    const metaBoxY = Math.max(doc.y + 8, 475);
    const metaRows: Array<[string, string]> = [
      ['Prepared By', report.authorName || 'Analytics Lead'],
      ['Organization', report.organizationName || 'QueryCart Workspace'],
      ['Database Snapshot', report.dbLabel],
      ['Analytical Scope', `${report.querySections.length} AST-verified read-only SQL queries`],
      ['Document Style', theme.label],
      ['Publication Date', report.generatedDate],
    ];
    const metaH = metaRows.length * 24 + 22;
    doc.roundedRect(leftX, metaBoxY, usableW, metaH, 6).fillAndStroke('#FFFFFF', '#CBD5E1');
    metaRows.forEach(([k, v], i) => {
      const y = metaBoxY + 14 + i * 24;
      if (i > 0) {
        doc
          .strokeColor('#F1F5F9')
          .lineWidth(0.6)
          .moveTo(leftX + 14, y - 5)
          .lineTo(leftX + usableW - 14, y - 5)
          .stroke();
      }
      doc.font(fonts.sansBold).fontSize(9.2).fillColor('#475569').text(k, leftX + 16, y);
      doc.font(fonts.sans).fontSize(9.5).fillColor('#0F172A').text(v, leftX + 165, y, {
        width: usableW - 180,
      });
    });

    doc
      .font(fonts.sansItalic)
      .fontSize(8.2)
      .fillColor('#64748B')
      .text(
        'Confidential · Generated directly from validated read-only SQL queries without synthetic data interpolation.',
        leftX,
        doc.page.height - 48,
        { width: usableW, align: 'center' },
      );

    // =========================================================================
    // 2. TABLE OF CONTENTS PAGE
    // =========================================================================
    doc.addPage();
    const tocPageIndex = doc.bufferedPageRange().count - 1;
    doc.font(displayFont).fontSize(18).fillColor(theme.headingColor).text('Table of Contents', leftX);
    doc
      .strokeColor(theme.accentLine)
      .lineWidth(1.5)
      .moveTo(leftX, doc.y + 4)
      .lineTo(leftX + 120, doc.y + 4)
      .stroke();
    doc.moveDown(1.1);

    const activeOutline = report.outline.filter(
      (item) =>
        !report.removedSections.includes(item.sectionKey) &&
        !(item.sectionKey === 'appendix' && !report.includeSqlAppendix),
    );

    const tocEntriesY: Array<{
      itemNumber: string;
      title: string;
      level: 1 | 2;
      y: number;
      pageIndex: number;
      sectionKey: string;
    }> = [];
    for (const item of activeOutline) {
      if (doc.y > doc.page.height - 76) {
        doc.addPage();
      }
      const y = doc.y;
      tocEntriesY.push({
        itemNumber: item.number,
        title: item.title,
        level: item.level,
        y,
        pageIndex: doc.bufferedPageRange().count - 1,
        sectionKey: item.sectionKey,
      });
      doc.moveDown(item.level === 1 ? 0.95 : 0.72);
    }

    const sectionPageMap = new Map<string, number>();

    const startSection = (key: string, heading: string) => {
      if (doc.y > doc.page.height - 170) {
        doc.addPage();
      } else {
        doc.moveDown(1.0);
      }
      sectionPageMap.set(key, doc.bufferedPageRange().count);

      const headerY = doc.y;
      doc.rect(leftX, headerY + 2, 4, 18).fill(theme.accentLine);
      doc
        .font(displayFont)
        .fontSize(14.5)
        .fillColor(theme.headingColor)
        .text(heading, leftX + 12, headerY);
      doc
        .strokeColor('#E2E8F0')
        .lineWidth(0.8)
        .moveTo(leftX, doc.y + 4)
        .lineTo(leftX + usableW, doc.y + 4)
        .stroke();
      doc.y += 12;
    };

    const writeBody = (text: string) => {
      doc.font(fonts.sans).fontSize(10).fillColor('#1E293B').text(text, leftX, doc.y, {
        width: usableW,
        lineGap: 4,
      });
      doc.moveDown(0.65);
    };

    doc.addPage();
    const activeSet = new Set(report.sectionOrder.filter((s) => !report.removedSections.includes(s)));

    if (activeSet.has('executiveSummary')) {
      startSection('executiveSummary', '1. Executive Summary');
      const boxStart = doc.y;
      const estH = Math.max(
        52,
        doc.heightOfString(report.executiveSummary, { width: usableW - 28, lineGap: 4 }) + 24,
      );
      if (boxStart + estH < doc.page.height - 70) {
        doc.roundedRect(leftX, boxStart, usableW, estH, 5).fillAndStroke(theme.calloutBg, '#E2E8F0');
        doc.rect(leftX, boxStart, 3.5, estH).fill(theme.calloutBorder);
        doc
          .font(fonts.sans)
          .fontSize(10)
          .fillColor('#0F172A')
          .text(report.executiveSummary, leftX + 14, boxStart + 12, {
            width: usableW - 28,
            lineGap: 4,
          });
        doc.y = boxStart + estH + 10;
      } else {
        writeBody(report.executiveSummary);
      }
    }

    if (activeSet.has('introduction')) {
      startSection('introduction', '2. Introduction & Business Scope');
      writeBody(report.introduction);
    }

    if (activeSet.has('datasetDescription')) {
      startSection('datasetDescription', '3. Dataset Description');
      writeBody(report.datasetDescription);
    }

    if (activeSet.has('methodology')) {
      startSection('methodology', '4. Methodology & Verification Protocol');
      writeBody(report.methodology);
    }

    if (activeSet.has('detailedAnalysis')) {
      startSection('detailedAnalysis', '5. Detailed Analysis & Query Findings');
      for (const qs of report.querySections) {
        if (report.removedSections.includes(`query_${qs.queryId}`)) continue;
        if (doc.y > doc.page.height - 200) doc.addPage();
        sectionPageMap.set(`query_${qs.queryId}`, doc.bufferedPageRange().count);

        doc
          .font(fonts.sansBold)
          .fontSize(12)
          .fillColor('#0F172A')
          .text(`5.${qs.orderIndex}  ${qs.question}`, leftX, doc.y, { width: usableW });
        doc.moveDown(0.25);

        doc
          .font(fonts.mono)
          .fontSize(8)
          .fillColor('#64748B')
          .text(
            `Source: Query #${qs.orderIndex}  |  Tables: ${qs.tablesUsed.join(', ')}  |  Rows: ${qs.rowCount}  |  Latency: ${qs.executionMs.toFixed(1)} ms`,
            leftX,
          );
        doc.moveDown(0.5);

        doc.font(fonts.sansBold).fontSize(9.5).fillColor(theme.headingColor).text('Analytical Overview', leftX);
        writeBody(qs.simpleExplanation);

        doc.font(fonts.sansBold).fontSize(9.5).fillColor(theme.headingColor).text('Technical SQL Breakdown', leftX);
        writeBody(qs.technicalExplanation);

        if (qs.statsSummary) {
          if (doc.y + 58 > doc.page.height - 70) doc.addPage();
          const stY = doc.y;
          const stW = (usableW - 18) / 4;
          const statCards: Array<[string, string]> = [
            [`SUM (${qs.statsSummary.measureLabel.slice(0, 12)})`, formatStatVal(qs.statsSummary.totalSum, qs.statsSummary.isCurrency)],
            ['COHORT MEAN', formatStatVal(qs.statsSummary.meanValue, qs.statsSummary.isCurrency)],
            ['COHORT MEDIAN', formatStatVal(qs.statsSummary.medianValue, qs.statsSummary.isCurrency)],
            ['TOP-3 SHARE', `${qs.statsSummary.topThreeSharePct.toFixed(1)}%`],
          ];
          statCards.forEach(([sLabel, sVal], sIdx) => {
            const sx = leftX + sIdx * (stW + 6);
            doc.roundedRect(sx, stY, stW, 44, 4).fillAndStroke(theme.kpiCardBg, '#CBD5E1');
            doc.font(fonts.sansBold).fontSize(6.8).fillColor('#64748B').text(sLabel, sx + 8, stY + 7, { width: stW - 16, lineBreak: false });
            doc.font(fonts.monoBold).fontSize(11).fillColor(theme.kpiValueColor).text(sVal, sx + 8, stY + 21, { width: stW - 16, lineBreak: false });
          });
          doc.y = stY + 54;
        }

        if (qs.includeSql) {
          const sqlText = qs.sqlQuery;
          const sqlH = Math.max(
            36,
            doc.font(fonts.mono).fontSize(7.8).heightOfString(sqlText, { width: usableW - 24 }) + 28,
          );
          if (doc.y + sqlH > doc.page.height - 70) doc.addPage();
          const sqlY = doc.y;
          doc.roundedRect(leftX, sqlY, usableW, sqlH, 5).fill('#0F172A');
          doc.font(fonts.monoBold).fontSize(7).fillColor('#60A5FA').text('VALIDATED READ-ONLY SQL', leftX + 12, sqlY + 8);
          doc
            .font(fonts.mono)
            .fontSize(7.8)
            .fillColor('#F1F5F9')
            .text(sqlText, leftX + 12, sqlY + 20, { width: usableW - 24 });
          doc.y = sqlY + sqlH + 10;
        }

        if (report.includeCharts && qs.includeChart && qs.chart?.pngBase64) {
          const imgBuf = Buffer.from(qs.chart.pngBase64, 'base64');
          const dims = getPngDimensions(imgBuf);
          const maxBoxW = usableW - 12;
          const maxBoxH = 216;
          let drawW = maxBoxW;
          let drawH = 195;
          if (dims) {
            const scale = Math.min(maxBoxW / dims.width, maxBoxH / dims.height);
            drawW = Math.round(dims.width * scale);
            drawH = Math.round(dims.height * scale);
          }
          if (doc.y + drawH + 34 > doc.page.height - 62) doc.addPage();
          const imgX = leftX + (usableW - drawW) / 2;
          const imgY = doc.y;
          doc.image(imgBuf, imgX, imgY, { width: drawW, height: drawH });
          doc.y = imgY + drawH + 6;
          doc
            .font(fonts.sansItalic)
            .fontSize(8.3)
            .fillColor('#475569')
            .text(qs.chart.caption, leftX, doc.y, {
              align: 'center',
              width: usableW,
            });
          doc.moveDown(0.75);
        }

        if (report.includeDetailedTables && qs.includeTable && qs.table.summaryRows.length > 0) {
          drawPdfTable(doc, fonts, theme, qs.table, qs.table.summaryRows);
        }

        doc.font(fonts.sansBold).fontSize(9.5).fillColor(theme.headingColor).text('Interpretation & Key Takeaways', leftX);
        writeBody(qs.interpretation);
        for (const obs of qs.observations) {
          if (doc.y > doc.page.height - 65) doc.addPage();
          doc
            .font(fonts.sans)
            .fontSize(9.5)
            .fillColor('#1E293B')
            .text(`•  ${obs}`, leftX + 10, doc.y, {
              width: usableW - 10,
              lineGap: 2.5,
            });
          doc.moveDown(0.3);
        }
        doc.moveDown(0.7);
      }
    }

    if (activeSet.has('keyFindings')) {
      startSection('keyFindings', '6. Consolidated Key Findings');
      for (const finding of report.keyFindings) {
        if (doc.y > doc.page.height - 70) doc.addPage();
        doc
          .font(fonts.sans)
          .fontSize(9.8)
          .fillColor('#1E293B')
          .text(`•  ${finding}`, leftX + 8, doc.y, {
            width: usableW - 8,
            lineGap: 3.5,
          });
        doc.moveDown(0.42);
      }
    }

    if (activeSet.has('recommendations')) {
      startSection('recommendations', '7. Strategic Business Recommendations');
      report.recommendations.forEach((rec, idx) => {
        const bodyBlock = [
          `Rationale: ${rec.reason}`,
          `Supporting Evidence: ${rec.evidence}`,
          `Expected Impact: ${rec.benefit}`,
          `Scope & Limitations: ${rec.limitations}`,
        ].join('\n');
        const cardH =
          doc.font(fonts.sansBold).fontSize(10.5).heightOfString(`${idx + 1}. ${rec.recommendation}`, { width: usableW - 28 }) +
          doc.font(fonts.sans).fontSize(9.2).heightOfString(bodyBlock, { width: usableW - 28, lineGap: 3 }) +
          28;

        if (doc.y + cardH > doc.page.height - 65) doc.addPage();
        const cy = doc.y;
        doc.roundedRect(leftX, cy, usableW, cardH, 6).fillAndStroke('#F8FAFC', '#CBD5E1');
        doc.rect(leftX, cy, 4, cardH).fill(theme.accentLine);

        doc
          .font(fonts.sansBold)
          .fontSize(10.5)
          .fillColor('#0F172A')
          .text(`${idx + 1}. ${rec.recommendation}`, leftX + 14, cy + 10, { width: usableW - 28 });
        doc
          .font(fonts.sans)
          .fontSize(9.2)
          .fillColor('#334155')
          .text(bodyBlock, leftX + 14, doc.y + 6, { width: usableW - 28, lineGap: 3 });

        doc.y = cy + cardH + 10;
      });
    }

    if (activeSet.has('conclusion')) {
      startSection('conclusion', '8. Conclusion & Governance');
      writeBody(report.conclusion);
    }

    if (report.includeSqlAppendix && activeSet.has('appendix')) {
      doc.addPage();
      startSection('appendix', '9. Appendix: Schema Reference, Formulas & Glossary');

      doc.font(fonts.sansBold).fontSize(10.5).fillColor('#0F172A').text('Database Schema Reference', leftX);
      doc.moveDown(0.35);
      for (const tbl of report.schemaTables) {
        if (doc.y > doc.page.height - 75) doc.addPage();
        doc
          .font(fonts.sansBold)
          .fontSize(9.2)
          .fillColor('#1E293B')
          .text(`${tbl.name} (${tbl.rowCount.toLocaleString('en-US')} rows)`, leftX);
        doc
          .font(fonts.mono)
          .fontSize(7.8)
          .fillColor('#475569')
          .text(tbl.columns.map((c) => `${c.name}: ${c.type}`).join(', '), leftX + 10, doc.y, {
            width: usableW - 10,
          });
        doc.moveDown(0.4);
      }

      doc.moveDown(0.4);
      doc.font(fonts.sansBold).fontSize(10.5).fillColor('#0F172A').text('Metric Calculation Standards', leftX);
      doc.moveDown(0.35);
      for (const item of report.calculationDefinitions) {
        if (doc.y > doc.page.height - 65) doc.addPage();
        doc
          .font(fonts.sansBold)
          .fontSize(9.2)
          .fillColor('#1E293B')
          .text(`${item.metric}: `, leftX, doc.y, { continued: true });
        doc.font(fonts.mono).fontSize(8.2).fillColor('#334155').text(item.formula);
        doc.moveDown(0.28);
      }

      doc.moveDown(0.4);
      doc.font(fonts.sansBold).fontSize(10.5).fillColor('#0F172A').text('SQL Terminology Glossary', leftX);
      doc.moveDown(0.35);
      for (const g of report.sqlGlossary) {
        if (doc.y > doc.page.height - 65) doc.addPage();
        doc
          .font(fonts.sansBold)
          .fontSize(9.2)
          .fillColor('#1E293B')
          .text(`${g.term}: `, leftX, doc.y, { continued: true });
        doc.font(fonts.sans).fontSize(9.2).fillColor('#334155').text(g.definition);
        doc.moveDown(0.28);
      }

      for (const qs of report.querySections) {
        if (qs.table.wasTruncated) {
          doc.moveDown(0.4);
          drawPdfTable(
            doc,
            fonts,
            theme,
            { ...qs.table, caption: `Appendix Full Result Table — Query ${qs.orderIndex}` },
            qs.table.fullRows.slice(0, 40),
          );
        }
      }
    }

    // Fill TOC entries with dotted leaders & accurate page numbers
    const range = doc.bufferedPageRange();
    for (const entry of tocEntriesY) {
      doc.switchToPage(entry.pageIndex ?? tocPageIndex);
      const pgNum = sectionPageMap.get(entry.sectionKey);
      const indent = entry.level === 2 ? 18 : 0;
      const fontName = entry.level === 1 ? fonts.sansBold : fonts.sans;
      const fontSize = entry.level === 1 ? 10 : 9.2;
      const labelText = `${entry.itemNumber}   ${entry.title.slice(0, 62)}`;

      doc.font(fontName).fontSize(fontSize).fillColor('#1E293B').text(labelText, leftX + indent, entry.y, {
        width: usableW - 55,
        lineBreak: false,
      });

      const textW = doc.widthOfString(labelText);
      const dotsStart = Math.min(leftX + indent + textW + 8, leftX + usableW - 45);
      const dotsEnd = leftX + usableW - 32;
      if (dotsEnd > dotsStart + 10) {
        doc
          .strokeColor('#CBD5E1')
          .lineWidth(0.7)
          .dash(1.5, { space: 3 })
          .moveTo(dotsStart, entry.y + 9)
          .lineTo(dotsEnd, entry.y + 9)
          .stroke()
          .undash();
      }

      if (pgNum) {
        doc
          .font(fonts.monoBold)
          .fontSize(9.2)
          .fillColor(theme.headingColor)
          .text(String(pgNum), leftX + usableW - 30, entry.y, {
            width: 30,
            align: 'right',
            lineBreak: false,
          });
      }
    }

    // Running Headers & Footers across pages 2..N
    for (let i = 1; i < range.count; i++) {
      doc.switchToPage(i);
      doc
        .strokeColor('#E2E8F0')
        .lineWidth(0.6)
        .moveTo(leftX, 42)
        .lineTo(leftX + usableW, 42)
        .stroke();

      doc
        .font(fonts.sansBold)
        .fontSize(7.8)
        .fillColor('#64748B')
        .text(`${report.title.slice(0, 56)}`, leftX, 26, { width: usableW * 0.68, align: 'left' });
      doc
        .font(fonts.mono)
        .fontSize(7.5)
        .fillColor('#94A3B8')
        .text((report.organizationName || 'QUERYCART AI').toUpperCase().slice(0, 28), leftX + usableW * 0.68, 26, {
          width: usableW * 0.32,
          align: 'right',
        });

      doc
        .strokeColor('#E2E8F0')
        .lineWidth(0.6)
        .moveTo(leftX, doc.page.height - 42)
        .lineTo(leftX + usableW, doc.page.height - 42)
        .stroke();

      doc
        .font(fonts.sans)
        .fontSize(7.8)
        .fillColor('#64748B')
        .text(`Verified Read-Only SQLite Briefing · ${report.generatedDate}`, leftX, doc.page.height - 34, {
          width: usableW * 0.65,
          align: 'left',
        });
      doc
        .font(fonts.mono)
        .fontSize(7.8)
        .fillColor('#475569')
        .text(`Page ${i + 1} of ${range.count}`, leftX + usableW * 0.65, doc.page.height - 34, {
          width: usableW * 0.35,
          align: 'right',
        });
    }

    doc.end();
  });
}
