import {
  deleteReportHistory,
  listReportHistory,
  saveReportHistory,
  updateReportHistoryFormat,
  type ReportHistoryItem,
} from '../db.ts';
import { analyzeSelectedQueries } from './report_analyzer.ts';
import { generateReportChartAsset } from './report_chart_generator.ts';
import { exportReportToDocxBuffer } from './report_docx_exporter.ts';
import { buildReportOutline } from './report_outline_generator.ts';
import { exportReportToPdfBuffer } from './report_pdf_exporter.ts';
import {
  buildCrossQueryFindingsAndRecommendations,
  buildDatasetDescription,
  buildMethodologySection,
  CALCULATION_DEFINITIONS,
  enrichSectionWithGemini,
  explainQueryDual,
  SQL_GLOSSARY,
} from './report_section_generator.ts';
import { formatReportTable } from './report_table_formatter.ts';
import type {
  AnalyzedQuerySection,
  GeneratedReportDocument,
  ReportMetadataInput,
} from './report_types.ts';

export async function generateReportDocument(
  input: ReportMetadataInput,
): Promise<GeneratedReportDocument> {
  const bundle = analyzeSelectedQueries({
    dbId: input.dbId,
    queryIds: input.queryIds,
  });

  const outline = buildReportOutline({
    queries: bundle.collectedQueries,
    includeSqlAppendix: input.includeSqlAppendix,
  });

  const querySections: AnalyzedQuerySection[] = bundle.collectedQueries.map((q, idx) => {
    const orderIndex = idx + 1;
    const dual = explainQueryDual(q);
    const table = formatReportTable({
      queryIndex: orderIndex,
      queryTitle: q.history.question,
      columns: q.columns,
      rows: q.rows,
    });
    const chart = input.includeCharts
      ? generateReportChartAsset({
          queryIndex: orderIndex,
          question: q.history.question,
          chartConfig: q.chartConfig,
          rows: q.rows,
        })
      : null;

    return {
      queryId: q.history.id,
      orderIndex,
      title: q.history.question,
      question: q.history.question,
      sqlQuery: q.safeSql,
      executionMs: q.history.executionMs,
      rowCount: q.rows.length,
      createdAt: q.history.createdAt,
      tablesUsed: q.tablesUsed,
      filtersDetected: q.filtersDetected,
      operationsDetected: q.operationsDetected,
      simpleExplanation: dual.simpleExplanation,
      technicalExplanation: dual.technicalExplanation,
      interpretation: dual.interpretation,
      observations: dual.observations,
      statsSummary: dual.statsSummary,
      includeSql: true,
      includeChart: Boolean(chart),
      includeTable: true,
      table,
      chart,
      rawColumns: q.columns,
      rawRows: q.rows,
      chartConfig: q.chartConfig,
    };
  });

  const datasetDescription = buildDatasetDescription(bundle);
  const methodology = buildMethodologySection(bundle);
  const baseNarrative = buildCrossQueryFindingsAndRecommendations(bundle);

  const [executiveSummary, introduction, conclusion] = await Promise.all([
    enrichSectionWithGemini({
      sectionName: 'executiveSummary',
      bundle,
      metadata: input,
      fallbackText: baseNarrative.executiveSummary,
    }),
    enrichSectionWithGemini({
      sectionName: 'introduction',
      bundle,
      metadata: input,
      fallbackText: baseNarrative.introduction,
    }),
    enrichSectionWithGemini({
      sectionName: 'conclusion',
      bundle,
      metadata: input,
      fallbackText: baseNarrative.conclusion,
    }),
  ]);

  const generatedDate = new Date().toISOString().slice(0, 10);
  const sectionOrder = [
    'executiveSummary',
    'introduction',
    'datasetDescription',
    'methodology',
    'detailedAnalysis',
    'keyFindings',
    'recommendations',
    'conclusion',
    ...(input.includeSqlAppendix ? ['appendix'] : []),
  ];

  const reportDoc: GeneratedReportDocument = {
    templateId: input.templateId ?? 'executive_navy',
    title: input.title.trim() || 'Sales Performance & Revenue Intelligence Report',
    projectName: input.projectName.trim() || 'QueryCart AI Analytics Session',
    authorName: input.authorName.trim() || 'Analytics Lead',
    organizationName: input.organizationName.trim() || 'QueryCart Enterprise Analytics',
    description: input.description.trim(),
    generatedDate,
    dbId: bundle.dbId,
    dbLabel: bundle.dbLabel,
    executiveKpis: bundle.executiveKpis,
    includeSqlAppendix: input.includeSqlAppendix,
    includeCharts: input.includeCharts,
    includeDetailedTables: input.includeDetailedTables,
    outline,
    executiveSummary,
    introduction,
    datasetDescription,
    methodology,
    keyFindings: baseNarrative.keyFindings,
    recommendations: baseNarrative.recommendations,
    conclusion,
    querySections,
    schemaTables: bundle.schemaTables,
    sqlGlossary: SQL_GLOSSARY,
    calculationDefinitions: CALCULATION_DEFINITIONS,
    sectionOrder,
    removedSections: [],
  };

  const reportId = saveReportHistory({
    title: reportDoc.title,
    projectName: reportDoc.projectName,
    authorName: reportDoc.authorName,
    organizationName: reportDoc.organizationName,
    dbId: reportDoc.dbId,
    queryCount: reportDoc.querySections.length,
    exportFormat: 'Preview',
    status: 'Generated',
    reportJson: JSON.stringify(reportDoc),
  });
  reportDoc.reportId = reportId;

  return reportDoc;
}

export async function regenerateSingleReportSection(params: {
  report: GeneratedReportDocument;
  sectionKey: 'executiveSummary' | 'introduction' | 'conclusion' | 'recommendations';
  useAiNarrative?: boolean;
}): Promise<Partial<GeneratedReportDocument>> {
  const queryIds = params.report.querySections.map((q) => q.queryId);
  const bundle = analyzeSelectedQueries({
    dbId: params.report.dbId,
    queryIds,
  });
  const baseNarrative = buildCrossQueryFindingsAndRecommendations(bundle);
  const meta: ReportMetadataInput = {
    title: params.report.title,
    projectName: params.report.projectName,
    authorName: params.report.authorName,
    organizationName: params.report.organizationName,
    description: params.report.description,
    includeSqlAppendix: params.report.includeSqlAppendix,
    includeCharts: params.report.includeCharts,
    includeDetailedTables: params.report.includeDetailedTables,
    dbId: params.report.dbId,
    queryIds,
    useAiNarrative: params.useAiNarrative,
  };

  if (params.sectionKey === 'recommendations') {
    return { recommendations: baseNarrative.recommendations };
  }

  const regeneratedText = await enrichSectionWithGemini({
    sectionName: params.sectionKey,
    bundle,
    metadata: meta,
    fallbackText: baseNarrative[params.sectionKey],
  });

  return { [params.sectionKey]: regeneratedText };
}

export async function generatePdfExport(report: GeneratedReportDocument): Promise<Buffer> {
  if (report.reportId) {
    updateReportHistoryFormat(report.reportId, 'PDF');
  }
  return exportReportToPdfBuffer(report);
}

export async function generateDocxExport(report: GeneratedReportDocument): Promise<Buffer> {
  if (report.reportId) {
    updateReportHistoryFormat(report.reportId, 'DOCX');
  }
  return exportReportToDocxBuffer(report);
}

export function getSavedReportsHistory(limit = 50): ReportHistoryItem[] {
  return listReportHistory(limit);
}

export function removeSavedReport(id: number): void {
  deleteReportHistory(id);
}
