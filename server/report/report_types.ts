import type { SampleDbId, TableSchema } from '../db.ts';
import type { ChartConfig } from '../sqlGenerator.ts';

export type ReportTemplateId = 'executive_navy' | 'boardroom_slate' | 'editorial_serif';
export type PptTemplateId =
  | 'executive_navy'
  | 'midnight_saas'
  | 'mckinsey_editorial'
  | 'emerald_growth';

export interface ReportExecutiveKpis {
  totalRevenue: number;
  totalOrders: number;
  totalCustomers: number;
  averageOrderValue: number;
  topRegion?: string;
  topCategory?: string;
}

export interface QueryStatsSummary {
  measureLabel: string;
  totalSum: number;
  meanValue: number;
  medianValue: number;
  minLabel: string;
  minValue: number;
  maxLabel: string;
  maxValue: number;
  topThreeSharePct: number;
  isCurrency: boolean;
}

export interface ReportMetadataInput {
  title: string;
  projectName: string;
  authorName: string;
  organizationName: string;
  description: string;
  includeSqlAppendix: boolean;
  includeCharts: boolean;
  includeDetailedTables: boolean;
  dbId: SampleDbId;
  queryIds: number[];
  useAiNarrative?: boolean;
  templateId?: ReportTemplateId;
}

export interface FormattedReportTable {
  caption: string;
  sourceRef: string;
  columns: Array<{ key: string; label: string; align: 'left' | 'right' }>;
  summaryRows: Array<Record<string, string>>;
  fullRows: Array<Record<string, string>>;
  wasTruncated: boolean;
  totalRowCount: number;
}

export interface ReportChartAsset {
  title: string;
  caption: string;
  chartType: 'bar' | 'line' | 'pie';
  xLabel: string;
  yLabel: string;
  svgMarkup: string;
  pngBase64: string;
}

export interface AnalyzedQuerySection {
  queryId: number;
  orderIndex: number;
  title: string;
  question: string;
  sqlQuery: string;
  executionMs: number;
  rowCount: number;
  createdAt: string;
  tablesUsed: string[];
  filtersDetected: string[];
  operationsDetected: string[];
  simpleExplanation: string;
  technicalExplanation: string;
  interpretation: string;
  observations: string[];
  statsSummary?: QueryStatsSummary | null;
  includeSql: boolean;
  includeChart: boolean;
  includeTable: boolean;
  table: FormattedReportTable;
  chart: ReportChartAsset | null;
  rawColumns: string[];
  rawRows: Array<Record<string, unknown>>;
  chartConfig: ChartConfig;
}

export interface ReportRecommendation {
  id: string;
  recommendation: string;
  reason: string;
  evidence: string;
  benefit: string;
  limitations: string;
}

export interface ReportOutlineItem {
  number: string;
  title: string;
  sectionKey: string;
  level: 1 | 2;
}

export interface GeneratedReportDocument {
  reportId?: number;
  templateId?: ReportTemplateId;
  title: string;
  projectName: string;
  authorName: string;
  organizationName: string;
  description: string;
  generatedDate: string;
  dbId: SampleDbId;
  dbLabel: string;
  executiveKpis?: ReportExecutiveKpis;
  includeSqlAppendix: boolean;
  includeCharts: boolean;
  includeDetailedTables: boolean;
  outline: ReportOutlineItem[];
  executiveSummary: string;
  introduction: string;
  datasetDescription: string;
  methodology: string;
  keyFindings: string[];
  recommendations: ReportRecommendation[];
  conclusion: string;
  querySections: AnalyzedQuerySection[];
  schemaTables: TableSchema[];
  sqlGlossary: Array<{ term: string; definition: string }>;
  calculationDefinitions: Array<{ metric: string; formula: string }>;
  sectionOrder: string[];
  removedSections: string[];
}
