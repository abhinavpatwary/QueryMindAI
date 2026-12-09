import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableOfContents,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type {
  FormattedReportTable,
  GeneratedReportDocument,
  ReportTemplateId,
} from './report_types.ts';

interface DocxTheme {
  bannerFill: string;
  accentHex: string;
  headingHex: string;
  calloutFill: string;
  bodyFont: string;
  displayFont: string;
  monoFont: string;
}

const DOCX_THEMES: Record<ReportTemplateId, DocxTheme> = {
  executive_navy: {
    bannerFill: '0B132B',
    accentHex: '2563EB',
    headingHex: '1E3A8A',
    calloutFill: 'EFF6FF',
    bodyFont: 'Calibri',
    displayFont: 'Calibri',
    monoFont: 'Consolas',
  },
  boardroom_slate: {
    bannerFill: '111827',
    accentHex: 'D97706',
    headingHex: '111827',
    calloutFill: 'FFFBEB',
    bodyFont: 'Calibri',
    displayFont: 'Calibri',
    monoFont: 'Consolas',
  },
  editorial_serif: {
    bannerFill: '1C1917',
    accentHex: '991B1B',
    headingHex: '7F1D1D',
    calloutFill: 'FEF2F2',
    bodyFont: 'Georgia',
    displayFont: 'Georgia',
    monoFont: 'Consolas',
  },
};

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

function buildDocxTable(
  table: FormattedReportTable,
  rows: Array<Record<string, string>>,
  theme: DocxTheme,
): Table {
  const cols = table.columns.slice(0, 6);
  const cellMargins = { top: 90, bottom: 90, left: 120, right: 120 };

  const headerRow = new TableRow({
    tableHeader: true,
    children: cols.map(
      (col) =>
        new TableCell({
          margins: cellMargins,
          shading: { type: ShadingType.CLEAR, fill: theme.bannerFill },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 6, color: theme.bannerFill },
            bottom: { style: BorderStyle.SINGLE, size: 8, color: theme.accentHex },
            left: { style: BorderStyle.NONE },
            right: { style: BorderStyle.NONE },
          },
          children: [
            new Paragraph({
              alignment: col.align === 'right' ? AlignmentType.RIGHT : AlignmentType.LEFT,
              children: [
                new TextRun({
                  text: col.label,
                  bold: true,
                  size: 18,
                  font: theme.bodyFont,
                  color: 'FFFFFF',
                }),
              ],
            }),
          ],
        }),
    ),
  });

  const bodyRows = rows.map(
    (row, idx) =>
      new TableRow({
        children: cols.map(
          (col) =>
            new TableCell({
              margins: cellMargins,
              shading: idx % 2 === 1 ? { type: ShadingType.CLEAR, fill: 'F8FAFC' } : undefined,
              borders: {
                bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
                top: { style: BorderStyle.NONE },
                left: { style: BorderStyle.NONE },
                right: { style: BorderStyle.NONE },
              },
              children: [
                new Paragraph({
                  alignment: col.align === 'right' ? AlignmentType.RIGHT : AlignmentType.LEFT,
                  children: [
                    new TextRun({
                      text: row[col.key] ?? '—',
                      size: 18,
                      font: col.align === 'right' ? theme.monoFont : theme.bodyFont,
                      color: '1E293B',
                    }),
                  ],
                }),
              ],
            }),
        ),
      }),
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows],
  });
}

export async function exportReportToDocxBuffer(report: GeneratedReportDocument): Promise<Buffer> {
  const theme = DOCX_THEMES[report.templateId ?? 'executive_navy'] ?? DOCX_THEMES.executive_navy;
  const children: Array<Paragraph | Table | TableOfContents> = [];
  const activeSet = new Set(report.sectionOrder.filter((s) => !report.removedSections.includes(s)));

  // 1. Official Cover Banner Table
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              margins: { top: 320, bottom: 320, left: 280, right: 280 },
              shading: { type: ShadingType.CLEAR, fill: theme.bannerFill },
              borders: {
                left: { style: BorderStyle.SINGLE, size: 24, color: theme.accentHex },
                bottom: { style: BorderStyle.SINGLE, size: 16, color: theme.accentHex },
                top: { style: BorderStyle.NONE },
                right: { style: BorderStyle.NONE },
              },
              children: [
                new Paragraph({
                  spacing: { after: 120 },
                  children: [
                    new TextRun({
                      text: `${(report.organizationName || 'QUERYCART ENTERPRISE').toUpperCase()}  ·  OFFICIAL ANALYTICS BRIEFING`,
                      bold: true,
                      size: 18,
                      font: theme.monoFont,
                      color: '93C5FD',
                    }),
                  ],
                }),
                new Paragraph({
                  spacing: { after: 140 },
                  children: [
                    new TextRun({
                      text: report.title,
                      bold: true,
                      size: 48,
                      font: theme.displayFont,
                      color: 'FFFFFF',
                    }),
                  ],
                }),
                new Paragraph({
                  children: [
                    new TextRun({
                      text: report.projectName,
                      size: 24,
                      font: theme.bodyFont,
                      color: 'CBD5E1',
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    }),
    new Paragraph({ spacing: { after: 220 }, children: [] }),
  );

  if (report.description) {
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                margins: { top: 140, bottom: 140, left: 200, right: 180 },
                shading: { type: ShadingType.CLEAR, fill: theme.calloutFill },
                borders: {
                  left: { style: BorderStyle.SINGLE, size: 18, color: theme.accentHex },
                  top: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
                  bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
                  right: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
                },
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: report.description,
                        size: 21,
                        font: theme.bodyFont,
                        color: '1E293B',
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
      new Paragraph({ spacing: { after: 200 }, children: [] }),
    );
  }

  // Executive KPI Strip on Cover Page
  if (report.executiveKpis) {
    const kpis: Array<[string, string]> = [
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
    children.push(
      new Paragraph({
        spacing: { after: 100 },
        children: [
          new TextRun({
            text: 'VERIFIED DATABASE EXECUTIVE SNAPSHOT',
            bold: true,
            size: 18,
            font: theme.bodyFont,
            color: '475569',
          }),
        ],
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: kpis.map(
              ([label, val]) =>
                new TableCell({
                  margins: { top: 120, bottom: 120, left: 140, right: 140 },
                  shading: { type: ShadingType.CLEAR, fill: 'F8FAFC' },
                  borders: {
                    top: { style: BorderStyle.SINGLE, size: 14, color: theme.accentHex },
                    bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                    left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                    right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                  },
                  children: [
                    new Paragraph({
                      spacing: { after: 60 },
                      children: [
                        new TextRun({
                          text: label,
                          bold: true,
                          size: 16,
                          font: theme.bodyFont,
                          color: '64748B',
                        }),
                      ],
                    }),
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: val,
                          bold: true,
                          size: 26,
                          font: theme.monoFont,
                          color: theme.headingHex,
                        }),
                      ],
                    }),
                  ],
                }),
            ),
          }),
        ],
      }),
      new Paragraph({ spacing: { after: 220 }, children: [] }),
    );
  }

  // Cover Metadata Grid
  const metaLines: Array<[string, string]> = [
    ['Prepared By', report.authorName || 'Analytics Lead'],
    ['Organization', report.organizationName || 'QueryCart Workspace'],
    ['Database Snapshot', report.dbLabel],
    ['Analytical Scope', `${report.querySections.length} AST-verified read-only SQL queries`],
    ['Publication Date', report.generatedDate],
  ];
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: metaLines.map(
        ([k, v]) =>
          new TableRow({
            children: [
              new TableCell({
                width: { size: 32, type: WidthType.PERCENTAGE },
                margins: { top: 80, bottom: 80, left: 140, right: 120 },
                shading: { type: ShadingType.CLEAR, fill: 'F8FAFC' },
                borders: {
                  bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
                  top: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
                  left: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
                  right: { style: BorderStyle.NONE },
                },
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({ text: k, bold: true, size: 19, font: theme.bodyFont, color: '475569' }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 68, type: WidthType.PERCENTAGE },
                margins: { top: 80, bottom: 80, left: 140, right: 140 },
                borders: {
                  bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
                  top: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
                  left: { style: BorderStyle.NONE },
                  right: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
                },
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({ text: v, size: 19, font: theme.bodyFont, color: '0F172A' }),
                    ],
                  }),
                ],
              }),
            ],
          }),
      ),
    }),
  );

  // 2. Table of Contents Page
  children.push(
    new Paragraph({ children: [new PageBreak()] }),
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { after: 180 },
      children: [
        new TextRun({ text: 'Table of Contents', bold: true, size: 32, font: theme.displayFont, color: theme.headingHex }),
      ],
    }),
    new TableOfContents('Table of Contents', {
      hyperlink: true,
      headingStyleRange: '1-3',
    }),
  );

  const activeOutline = report.outline.filter(
    (item) =>
      !report.removedSections.includes(item.sectionKey) &&
      !(item.sectionKey === 'appendix' && !report.includeSqlAppendix),
  );

  for (const item of activeOutline) {
    children.push(
      new Paragraph({
        spacing: { after: 70 },
        indent: { left: item.level === 2 ? 360 : 0 },
        children: [
          new TextRun({
            text: `${item.number}   `,
            bold: true,
            size: item.level === 1 ? 20 : 18,
            font: theme.monoFont,
            color: theme.accentHex,
          }),
          new TextRun({
            text: item.title,
            bold: item.level === 1,
            size: item.level === 1 ? 20 : 18,
            font: theme.bodyFont,
            color: '1E293B',
          }),
        ],
      }),
    );
  }

  children.push(new Paragraph({ children: [new PageBreak()] }));

  const addHeading1 = (text: string) =>
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 280, after: 140 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 8, color: theme.accentHex },
        },
        children: [
          new TextRun({
            text,
            bold: true,
            size: 28,
            font: theme.displayFont,
            color: theme.headingHex,
          }),
        ],
      }),
    );

  const addBody = (text: string) =>
    children.push(
      new Paragraph({
        spacing: { after: 160, line: 276 },
        children: [
          new TextRun({
            text,
            size: 21,
            font: theme.bodyFont,
            color: '1E293B',
          }),
        ],
      }),
    );

  if (activeSet.has('executiveSummary')) {
    addHeading1('1. Executive Summary');
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                margins: { top: 150, bottom: 150, left: 200, right: 180 },
                shading: { type: ShadingType.CLEAR, fill: theme.calloutFill },
                borders: {
                  left: { style: BorderStyle.SINGLE, size: 18, color: theme.accentHex },
                  top: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
                  bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
                  right: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
                },
                children: [
                  new Paragraph({
                    spacing: { line: 276 },
                    children: [
                      new TextRun({
                        text: report.executiveSummary,
                        size: 21,
                        font: theme.bodyFont,
                        color: '0F172A',
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    );
  }

  if (activeSet.has('introduction')) {
    addHeading1('2. Introduction & Business Scope');
    addBody(report.introduction);
  }
  if (activeSet.has('datasetDescription')) {
    addHeading1('3. Dataset Description');
    addBody(report.datasetDescription);
  }
  if (activeSet.has('methodology')) {
    addHeading1('4. Methodology & Verification Protocol');
    addBody(report.methodology);
  }

  if (activeSet.has('detailedAnalysis')) {
    addHeading1('5. Detailed Analysis & Query Findings');
    for (const qs of report.querySections) {
      if (report.removedSections.includes(`query_${qs.queryId}`)) continue;
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 240, after: 80 },
          children: [
            new TextRun({
              text: `5.${qs.orderIndex}  ${qs.question}`,
              bold: true,
              size: 24,
              font: theme.displayFont,
              color: '0F172A',
            }),
          ],
        }),
        new Paragraph({
          spacing: { after: 120 },
          children: [
            new TextRun({
              text: `Source: Query #${qs.orderIndex}  |  Tables: ${qs.tablesUsed.join(', ')}  |  Rows: ${qs.rowCount}  |  Latency: ${qs.executionMs.toFixed(1)} ms`,
              size: 17,
              font: theme.monoFont,
              color: '64748B',
            }),
          ],
        }),
        new Paragraph({
          spacing: { after: 90, line: 260 },
          children: [
            new TextRun({ text: 'Analytical Overview: ', bold: true, size: 20, font: theme.bodyFont, color: theme.headingHex }),
            new TextRun({ text: qs.simpleExplanation, size: 20, font: theme.bodyFont, color: '1E293B' }),
          ],
        }),
        new Paragraph({
          spacing: { after: 140, line: 260 },
          children: [
            new TextRun({ text: 'Technical SQL Breakdown: ', bold: true, size: 20, font: theme.bodyFont, color: theme.headingHex }),
            new TextRun({ text: qs.technicalExplanation, size: 20, font: theme.bodyFont, color: '1E293B' }),
          ],
        }),
      );

      if (qs.statsSummary) {
        const statCells: Array<[string, string]> = [
          [`TOTAL (${qs.statsSummary.measureLabel})`, formatStatVal(qs.statsSummary.totalSum, qs.statsSummary.isCurrency)],
          ['COHORT MEAN', formatStatVal(qs.statsSummary.meanValue, qs.statsSummary.isCurrency)],
          ['COHORT MEDIAN', formatStatVal(qs.statsSummary.medianValue, qs.statsSummary.isCurrency)],
          ['TOP-3 SHARE', `${qs.statsSummary.topThreeSharePct.toFixed(1)}%`],
        ];
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: statCells.map(
                  ([lbl, v]) =>
                    new TableCell({
                      margins: { top: 80, bottom: 80, left: 100, right: 100 },
                      shading: { type: ShadingType.CLEAR, fill: 'F8FAFC' },
                      borders: {
                        top: { style: BorderStyle.SINGLE, size: 8, color: theme.accentHex },
                        bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                        left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                        right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                      },
                      children: [
                        new Paragraph({
                          spacing: { after: 30 },
                          children: [new TextRun({ text: lbl.toUpperCase(), bold: true, size: 14, font: theme.bodyFont, color: '64748B' })],
                        }),
                        new Paragraph({
                          children: [new TextRun({ text: v, bold: true, size: 20, font: theme.monoFont, color: theme.headingHex })],
                        }),
                      ],
                    }),
                ),
              }),
            ],
          }),
          new Paragraph({ spacing: { after: 120 }, children: [] }),
        );
      }

      if (qs.includeSql) {
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: [
                  new TableCell({
                    margins: { top: 110, bottom: 110, left: 160, right: 160 },
                    shading: { type: ShadingType.CLEAR, fill: '0F172A' },
                    borders: {
                      left: { style: BorderStyle.SINGLE, size: 12, color: theme.accentHex },
                      top: { style: BorderStyle.NONE },
                      bottom: { style: BorderStyle.NONE },
                      right: { style: BorderStyle.NONE },
                    },
                    children: [
                      new Paragraph({
                        spacing: { after: 60 },
                        children: [
                          new TextRun({
                            text: 'VALIDATED READ-ONLY SQL',
                            bold: true,
                            size: 15,
                            font: theme.monoFont,
                            color: '60A5FA',
                          }),
                        ],
                      }),
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: qs.sqlQuery,
                            font: theme.monoFont,
                            size: 17,
                            color: 'F1F5F9',
                          }),
                        ],
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
          new Paragraph({ spacing: { after: 120 }, children: [] }),
        );
      }

      if (report.includeCharts && qs.includeChart && qs.chart?.pngBase64) {
        const imgBuf = Buffer.from(qs.chart.pngBase64, 'base64');
        const dims = getPngDimensions(imgBuf);
        const targetW = 560;
        const targetH = dims ? Math.round(targetW * (dims.height / dims.width)) : 240;
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 100, after: 80 },
            children: [
              new ImageRun({
                type: 'png',
                data: imgBuf,
                transformation: { width: targetW, height: targetH },
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 150 },
            children: [
              new TextRun({
                text: qs.chart.caption,
                italics: true,
                size: 18,
                font: theme.bodyFont,
                color: '475569',
              }),
            ],
          }),
        );
      }

      if (report.includeDetailedTables && qs.includeTable && qs.table.summaryRows.length > 0) {
        children.push(
          new Paragraph({
            spacing: { after: 80 },
            children: [
              new TextRun({ text: qs.table.caption, bold: true, size: 19, font: theme.bodyFont, color: '0F172A' }),
            ],
          }),
          buildDocxTable(qs.table, qs.table.summaryRows, theme),
          new Paragraph({
            spacing: { before: 50, after: 140 },
            children: [
              new TextRun({ text: qs.table.sourceRef, italics: true, size: 17, font: theme.bodyFont, color: '64748B' }),
            ],
          }),
        );
      }

      children.push(
        new Paragraph({
          spacing: { after: 100, line: 260 },
          children: [
            new TextRun({ text: 'Interpretation & Key Takeaways: ', bold: true, size: 20, font: theme.bodyFont, color: theme.headingHex }),
            new TextRun({ text: qs.interpretation, size: 20, font: theme.bodyFont, color: '1E293B' }),
          ],
        }),
      );
      for (const obs of qs.observations) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 70 },
            children: [new TextRun({ text: obs, size: 19, font: theme.bodyFont, color: '334155' })],
          }),
        );
      }
    }
  }

  if (activeSet.has('keyFindings')) {
    addHeading1('6. Consolidated Key Findings');
    for (const finding of report.keyFindings) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { after: 90, line: 260 },
          children: [new TextRun({ text: finding, size: 20, font: theme.bodyFont, color: '1E293B' })],
        }),
      );
    }
  }

  if (activeSet.has('recommendations')) {
    addHeading1('7. Strategic Business Recommendations');
    report.recommendations.forEach((rec, idx) => {
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  margins: { top: 130, bottom: 130, left: 180, right: 160 },
                  shading: { type: ShadingType.CLEAR, fill: 'F8FAFC' },
                  borders: {
                    left: { style: BorderStyle.SINGLE, size: 18, color: theme.accentHex },
                    top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                    bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                    right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                  },
                  children: [
                    new Paragraph({
                      spacing: { after: 80 },
                      children: [
                        new TextRun({
                          text: `${idx + 1}. ${rec.recommendation}`,
                          bold: true,
                          size: 21,
                          font: theme.displayFont,
                          color: '0F172A',
                        }),
                      ],
                    }),
                    new Paragraph({
                      spacing: { after: 40 },
                      children: [
                        new TextRun({ text: 'Rationale: ', bold: true, size: 19, font: theme.bodyFont, color: theme.headingHex }),
                        new TextRun({ text: rec.reason, size: 19, font: theme.bodyFont, color: '334155' }),
                      ],
                    }),
                    new Paragraph({
                      spacing: { after: 40 },
                      children: [
                        new TextRun({ text: 'Supporting Evidence: ', bold: true, size: 19, font: theme.bodyFont, color: theme.headingHex }),
                        new TextRun({ text: rec.evidence, size: 19, font: theme.bodyFont, color: '334155' }),
                      ],
                    }),
                    new Paragraph({
                      spacing: { after: 40 },
                      children: [
                        new TextRun({ text: 'Expected Impact: ', bold: true, size: 19, font: theme.bodyFont, color: theme.headingHex }),
                        new TextRun({ text: rec.benefit, size: 19, font: theme.bodyFont, color: '334155' }),
                      ],
                    }),
                    new Paragraph({
                      children: [
                        new TextRun({ text: 'Scope & Limitations: ', bold: true, size: 19, font: theme.bodyFont, color: theme.headingHex }),
                        new TextRun({ text: rec.limitations, size: 19, font: theme.bodyFont, color: '475569' }),
                      ],
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
        new Paragraph({ spacing: { after: 120 }, children: [] }),
      );
    });
  }

  if (activeSet.has('conclusion')) {
    addHeading1('8. Conclusion & Governance');
    addBody(report.conclusion);
  }

  if (report.includeSqlAppendix && activeSet.has('appendix')) {
    children.push(new Paragraph({ children: [new PageBreak()] }));
    addHeading1('9. Appendix: Schema Reference, Formulas & Glossary');

    for (const item of report.calculationDefinitions) {
      children.push(
        new Paragraph({
          spacing: { after: 70 },
          children: [
            new TextRun({ text: `${item.metric}: `, bold: true, size: 19, font: theme.bodyFont, color: '0F172A' }),
            new TextRun({ text: item.formula, size: 18, font: theme.monoFont, color: '334155' }),
          ],
        }),
      );
    }

    children.push(new Paragraph({ spacing: { after: 100 }, children: [] }));

    for (const g of report.sqlGlossary) {
      children.push(
        new Paragraph({
          spacing: { after: 70 },
          children: [
            new TextRun({ text: `${g.term}: `, bold: true, size: 19, font: theme.bodyFont, color: theme.headingHex }),
            new TextRun({ text: g.definition, size: 19, font: theme.bodyFont, color: '334155' }),
          ],
        }),
      );
    }

    for (const qs of report.querySections) {
      if (qs.table.wasTruncated) {
        children.push(
          new Paragraph({
            spacing: { before: 140, after: 60 },
            children: [
              new TextRun({
                text: `Appendix Full Result Table — Query ${qs.orderIndex}`,
                bold: true,
                size: 19,
                font: theme.bodyFont,
              }),
            ],
          }),
          buildDocxTable(qs.table, qs.table.fullRows.slice(0, 40), theme),
        );
      }
    }
  }

  const doc = new Document({
    creator: report.authorName,
    title: report.title,
    description: report.description,
    sections: [
      {
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                border: {
                  bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
                },
                children: [
                  new TextRun({
                    text: `${report.title}  ·  ${report.organizationName || 'QueryCart AI'}`,
                    size: 16,
                    font: theme.bodyFont,
                    color: '64748B',
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                border: {
                  top: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
                },
                children: [
                  new TextRun({
                    text: `Verified Read-Only Analytics Report  ·  Page `,
                    size: 16,
                    font: theme.bodyFont,
                    color: '64748B',
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    size: 16,
                    font: theme.monoFont,
                    color: '475569',
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}
