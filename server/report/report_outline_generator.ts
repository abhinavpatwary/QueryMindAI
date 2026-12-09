import type { CollectedQueryData } from './report_analyzer.ts';
import type { ReportOutlineItem } from './report_types.ts';

export function buildReportOutline(params: {
  queries: CollectedQueryData[];
  includeSqlAppendix: boolean;
}): ReportOutlineItem[] {
  const outline: ReportOutlineItem[] = [
    { number: '1', title: 'Executive Summary', sectionKey: 'executiveSummary', level: 1 },
    { number: '2', title: 'Introduction', sectionKey: 'introduction', level: 1 },
    { number: '3', title: 'Dataset Description', sectionKey: 'datasetDescription', level: 1 },
    { number: '4', title: 'Methodology', sectionKey: 'methodology', level: 1 },
    { number: '5', title: 'Detailed Analysis and Results', sectionKey: 'detailedAnalysis', level: 1 },
  ];

  params.queries.forEach((q, idx) => {
    outline.push({
      number: `5.${idx + 1}`,
      title: q.history.question,
      sectionKey: `query_${q.history.id}`,
      level: 2,
    });
  });

  outline.push(
    { number: '6', title: 'Key Findings', sectionKey: 'keyFindings', level: 1 },
    { number: '7', title: 'Business Recommendations', sectionKey: 'recommendations', level: 1 },
    { number: '8', title: 'Conclusion', sectionKey: 'conclusion', level: 1 },
  );

  if (params.includeSqlAppendix) {
    outline.push({
      number: '9',
      title: 'Appendix: SQL Queries, Schema & Glossary',
      sectionKey: 'appendix',
      level: 1,
    });
  }

  return outline;
}
