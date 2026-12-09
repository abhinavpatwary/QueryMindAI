import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  FileSearch,
  Image as ImageIcon,
  Layers,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  CustomDatasetRecord,
  JoinKeySuggestion,
  NavTab,
  ParsedTabularSheet,
  SampleDbId,
  UploadedDocumentRecord,
} from '../types';

export interface DocumentsViewProps {
  selectedDbId: SampleDbId;
  activeWorkspaceId: string;
  onDatasetMaterialized: () => void;
  onAskExploreQuestion: (question: string) => void;
  onNavigateTab: (tab: NavTab) => void;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

const DEFAULT_LEFT_CSV = `campaign_id,region_name,spend_usd\nCMP-101,North America,14500\nCMP-102,Europe,9800\nCMP-103,Asia Pacific,11200`;
const DEFAULT_RIGHT_CSV = `region_name,target_revenue,lead_manager\nNorth America,120000,Alice\nEurope,85000,Marcus\nAsia Pacific,95000,Priya`;

export const DocumentsView: React.FC<DocumentsViewProps> = ({
  selectedDbId,
  activeWorkspaceId,
  onDatasetMaterialized,
  onAskExploreQuestion,
}) => {
  const [subTab, setSubTab] = useState<'docs' | 'image' | 'join'>('docs');
  const [docs, setDocs] = useState<UploadedDocumentRecord[]>([]);
  const [datasets, setDatasets] = useState<CustomDatasetRecord[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadSummary, setUploadSummary] = useState<string | null>(null);
  const [ragQuestion, setRagQuestion] = useState('Summarize the key findings and metrics in the uploaded documents.');
  const [ragAnswer, setRagAnswer] = useState<{
    answer: string;
    citations: Array<{ documentId: number; filename: string; sourceRef: string; excerpt: string }>;
  } | null>(null);
  const [searching, setSearching] = useState(false);

  // Image Intelligence state
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageName, setImageName] = useState('chart_screenshot.png');
  const [imageMime, setImageMime] = useState('image/png');
  const [imageQuestion, setImageQuestion] = useState(
    'Extract visible figures, identify trends, and compare against our live retail database.',
  );
  const [imageResult, setImageResult] = useState<{
    extractedFromImage: string;
    comparisonWithDatabase: string;
    suggestedSqlQuestions: string[];
  } | null>(null);
  const [analyzingImg, setAnalyzingImg] = useState(false);

  // Multi-Dataset Join state
  const [leftName, setLeftName] = useState('marketing_spend.csv');
  const [rightName, setRightName] = useState('regional_targets.csv');
  const [leftCsv, setLeftCsv] = useState(DEFAULT_LEFT_CSV);
  const [rightCsv, setRightCsv] = useState(DEFAULT_RIGHT_CSV);
  const [parsedTables, setParsedTables] = useState<ParsedTabularSheet[]>([]);
  const [joinSuggestions, setJoinSuggestions] = useState<JoinKeySuggestion[]>([]);
  const [selectedLeftCol, setSelectedLeftCol] = useState('');
  const [selectedRightCol, setSelectedRightCol] = useState('');
  const [joinDisplayName, setJoinDisplayName] = useState('Marketing vs Regional Targets');
  const [joinConfirmed, setJoinConfirmed] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadWorkspaceAssets = async () => {
    try {
      const [docsRes, dsRes] = await Promise.all([
        fetch(`/api/documents?workspaceId=${encodeURIComponent(activeWorkspaceId)}`, {
          headers: { 'x-workspace-id': activeWorkspaceId },
        }),
        fetch(`/api/datasets?workspaceId=${encodeURIComponent(activeWorkspaceId)}`, {
          headers: { 'x-workspace-id': activeWorkspaceId },
        }),
      ]);
      const docsData = (await docsRes.json()) as { items?: UploadedDocumentRecord[] };
      const dsData = (await dsRes.json()) as { items?: CustomDatasetRecord[] };
      if (Array.isArray(docsData.items)) setDocs(docsData.items);
      if (Array.isArray(dsData.items)) setDatasets(dsData.items);
    } catch {
      // non-fatal
    }
  };

  useEffect(() => {
    void loadWorkspaceAssets();
  }, [activeWorkspaceId]);

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError(null);
    setUploadSummary(null);
    try {
      const file = files[0]!;
      const base64Content = await fileToBase64(file);
      const res = await fetch('/api/documents/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          filename: file.name,
          base64Content,
          mimeType: file.type,
        }),
      });
      const data = (await res.json()) as {
        document?: UploadedDocumentRecord;
        extractedPreview?: string;
        error?: string;
      };
      if (!res.ok || !data.document) throw new Error(data.error || 'Document upload failed.');
      setUploadSummary(`Indexed ${data.document.filename}: ${data.document.summary}`);
      await loadWorkspaceAssets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteDoc = async (id: number) => {
    await fetch(`/api/documents/${id}`, {
      method: 'DELETE',
      headers: { 'x-workspace-id': activeWorkspaceId },
    });
    await loadWorkspaceAssets();
  };

  const handleRagSearch = async () => {
    if (!ragQuestion.trim()) return;
    setSearching(true);
    setError(null);
    try {
      const res = await fetch('/api/documents/query', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          question: ragQuestion.trim(),
        }),
      });
      const data = (await res.json()) as {
        answer?: string;
        citations?: Array<{ documentId: number; filename: string; sourceRef: string; excerpt: string }>;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Document query failed.');
      setRagAnswer({
        answer: data.answer ?? '',
        citations: data.citations ?? [],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document search failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleImagePick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0]!;
    setImageName(file.name);
    setImageMime(file.type || 'image/png');
    const b64 = await fileToBase64(file);
    setImagePreview(b64);
  };

  const handleAnalyzeImage = async () => {
    if (!imagePreview) return;
    setAnalyzingImg(true);
    setError(null);
    try {
      const res = await fetch('/api/documents/analyze-image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          dbId: selectedDbId,
          filename: imageName,
          base64Content: imagePreview,
          mimeType: imageMime,
          question: imageQuestion,
        }),
      });
      const data = (await res.json()) as {
        extractedFromImage?: string;
        comparisonWithDatabase?: string;
        suggestedSqlQuestions?: string[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Image analysis failed.');
      setImageResult({
        extractedFromImage: data.extractedFromImage ?? '',
        comparisonWithDatabase: data.comparisonWithDatabase ?? '',
        suggestedSqlQuestions: data.suggestedSqlQuestions ?? [],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image analysis failed.');
    } finally {
      setAnalyzingImg(false);
    }
  };

  const handleInferJoin = async () => {
    setJoining(true);
    setError(null);
    setJoinConfirmed(false);
    try {
      const res = await fetch('/api/datasets/infer-join', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          datasets: [
            { name: leftName, csvOrRows: leftCsv },
            { name: rightName, csvOrRows: rightCsv },
          ],
        }),
      });
      const data = (await res.json()) as {
        parsedTables?: ParsedTabularSheet[];
        suggestions?: JoinKeySuggestion[];
        error?: string;
      };
      if (!res.ok || !data.parsedTables) throw new Error(data.error || 'Join inference failed.');
      setParsedTables(data.parsedTables);
      setJoinSuggestions(data.suggestions ?? []);
      if (data.suggestions?.[0]) {
        setSelectedLeftCol(data.suggestions[0].leftColumn);
        setSelectedRightCol(data.suggestions[0].rightColumn);
      } else {
        setSelectedLeftCol(data.parsedTables[0]?.columns[0] ?? '');
        setSelectedRightCol(data.parsedTables[1]?.columns[0] ?? '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Join key inference failed.');
    } finally {
      setJoining(false);
    }
  };

  const handleConfirmJoin = async () => {
    if (parsedTables.length < 2 || !selectedLeftCol || !selectedRightCol || !joinConfirmed) return;
    setJoining(true);
    setError(null);
    try {
      const res = await fetch('/api/datasets/confirm-join', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          displayName: joinDisplayName,
          leftTable: parsedTables[0],
          rightTable: parsedTables[1],
          leftColumn: selectedLeftCol,
          rightColumn: selectedRightCol,
          confirmedByUser: joinConfirmed,
        }),
      });
      const data = (await res.json()) as { dataset?: CustomDatasetRecord; error?: string };
      if (!res.ok || !data.dataset) throw new Error(data.error || 'Materializing join failed.');
      onDatasetMaterialized();
      await loadWorkspaceAssets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dataset join failed.');
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4 backdrop-blur-sm">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <FileSearch className="w-5 h-5 text-blue-500" aria-hidden="true" />
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Multimodal Document, Image & Dataset Hub
              </h1>
            </div>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Index PDF, DOCX, XLSX, and CSV files for cited RAG search, compare chart screenshots against live SQLite data, or infer and confirm multi-CSV SQL joins.
            </p>
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 dark:border-indigo-500/25 overflow-hidden text-xs shrink-0">
            <button
              type="button"
              onClick={() => setSubTab('docs')}
              className={`px-3.5 h-9 font-semibold ${
                subTab === 'docs'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-50 dark:bg-[#080d1e] text-slate-700 dark:text-slate-300'
              }`}
            >
              Document Q&A ({docs.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('image')}
              className={`px-3.5 h-9 font-semibold ${
                subTab === 'image'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-50 dark:bg-[#080d1e] text-slate-700 dark:text-slate-300'
              }`}
            >
              Image Intelligence
            </button>
            <button
              type="button"
              onClick={() => setSubTab('join')}
              className={`px-3.5 h-9 font-semibold ${
                subTab === 'join'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-50 dark:bg-[#080d1e] text-slate-700 dark:text-slate-300'
              }`}
            >
              Dataset Joiner ({datasets.length})
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 rounded-xl p-4 flex items-center gap-3 text-xs text-red-900 dark:text-red-200"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* TAB 1: Document RAG */}
      {subTab === 'docs' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-5 bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-4">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Upload Business Files (PDF, DOCX, XLSX, CSV)
            </h2>

            <label className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-slate-300 dark:border-indigo-500/30 rounded-xl cursor-pointer hover:border-blue-500 transition-colors text-center">
              <Upload className="w-6 h-6 text-blue-500 mb-2" />
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                {uploading ? 'Indexing file...' : 'Select PDF, DOCX, XLSX, or CSV'}
              </span>
              <span className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Max 8 MB · Isolated to workspace {activeWorkspaceId}
              </span>
              <input
                type="file"
                accept=".pdf,.docx,.xlsx,.csv"
                onChange={(e) => void handleFileUpload(e.target.files)}
                className="hidden"
              />
            </label>

            {uploadSummary && (
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/30 text-xs text-emerald-800 dark:text-emerald-200">
                {uploadSummary}
              </div>
            )}

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Indexed Documents ({docs.length})
              </div>
              {docs.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">No documents uploaded yet.</p>
              ) : (
                docs.map((doc) => (
                  <div
                    key={doc.id}
                    className="p-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15 flex items-start justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-white truncate">
                        {doc.filename}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                        {doc.summary}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteDoc(doc.id)}
                      aria-label={`Delete ${doc.filename}`}
                      className="text-slate-400 hover:text-rose-500 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="lg:col-span-7 bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-4">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Cited Document RAG Search
            </h2>
            <div className="flex gap-2">
              <input
                type="text"
                value={ragQuestion}
                onChange={(e) => setRagQuestion(e.target.value)}
                placeholder="Ask a question across your uploaded documents..."
                className="flex-1 h-9 px-3 text-xs bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white"
              />
              <button
                type="button"
                disabled={searching || !ragQuestion.trim()}
                onClick={() => void handleRagSearch()}
                className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg disabled:opacity-50"
              >
                <Search className="w-3.5 h-3.5" />
                {searching ? 'Searching...' : 'Query Docs'}
              </button>
            </div>

            {ragAnswer && (
              <div className="space-y-4 pt-2">
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 text-xs text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                  {ragAnswer.answer}
                </div>
                {ragAnswer.citations.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Source Citations ({ragAnswer.citations.length})
                    </div>
                    {ragAnswer.citations.map((c, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15 text-xs"
                      >
                        <div className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                          {c.filename} · {c.sourceRef}
                        </div>
                        <p className="mt-1 text-slate-600 dark:text-slate-300">{c.excerpt}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: Image Intelligence */}
      {subTab === 'image' && (
        <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-violet-500" />
                Chart Screenshot & Report Image Intelligence
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Upload a PNG, JPG, or WEBP chart image to extract structured trends and compare against live SQLite metrics.
              </p>
            </div>
            <label className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg cursor-pointer shrink-0">
              <Upload className="w-3.5 h-3.5" />
              Choose Chart Image
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.webp,image/*"
                onChange={(e) => void handleImagePick(e.target.files)}
                className="hidden"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 space-y-3">
              {imagePreview ? (
                <img
                  src={imagePreview}
                  alt={imageName}
                  className="w-full max-h-72 object-contain rounded-lg border border-slate-200 dark:border-indigo-500/20 bg-slate-950"
                />
              ) : (
                <div className="h-52 rounded-lg border border-dashed border-slate-300 dark:border-indigo-500/25 flex items-center justify-center text-xs text-slate-500">
                  No image selected
                </div>
              )}
              <input
                type="text"
                value={imageQuestion}
                onChange={(e) => setImageQuestion(e.target.value)}
                className="w-full h-9 px-3 text-xs bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white"
              />
              <button
                type="button"
                disabled={!imagePreview || analyzingImg}
                onClick={() => void handleAnalyzeImage()}
                className="w-full h-9 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 rounded-lg disabled:opacity-50"
              >
                {analyzingImg ? 'Analyzing Image...' : 'Analyze & Compare with Database'}
              </button>
            </div>

            <div className="lg:col-span-7 space-y-3 text-xs">
              {imageResult ? (
                <>
                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 space-y-1.5">
                    <div className="font-semibold text-slate-900 dark:text-white">Extracted Vision Analysis</div>
                    <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                      {imageResult.extractedFromImage}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 space-y-1.5">
                    <div className="font-semibold text-slate-900 dark:text-white">Database Baseline Context</div>
                    <p className="font-mono text-slate-600 dark:text-slate-300">
                      {imageResult.comparisonWithDatabase}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {imageResult.suggestedSqlQuestions.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => onAskExploreQuestion(q)}
                        className="px-2.5 py-1.5 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-300"
                      >
                        Run in SQL Workspace: {q}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <div className="p-6 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15 text-slate-500">
                  Upload a chart image and click Analyze to extract visual trends and cross-check against SQLite.
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* TAB 3: Natural-Language Multi-Dataset Joining */}
      {subTab === 'join' && (
        <div className="space-y-6">
          <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-500" />
              Natural-Language Multi-CSV Joiner (With Confirmation Gate)
            </h2>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="space-y-2">
                <input
                  type="text"
                  value={leftName}
                  onChange={(e) => setLeftName(e.target.value)}
                  className="w-full h-8 px-2.5 font-mono bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg"
                />
                <textarea
                  rows={5}
                  value={leftCsv}
                  onChange={(e) => setLeftCsv(e.target.value)}
                  className="w-full p-2.5 font-mono bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg"
                />
              </div>
              <div className="space-y-2">
                <input
                  type="text"
                  value={rightName}
                  onChange={(e) => setRightName(e.target.value)}
                  className="w-full h-8 px-2.5 font-mono bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg"
                />
                <textarea
                  rows={5}
                  value={rightCsv}
                  onChange={(e) => setRightCsv(e.target.value)}
                  className="w-full p-2.5 font-mono bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={joining}
              onClick={() => void handleInferJoin()}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg disabled:opacity-50"
            >
              {joining ? 'Analyzing Schemas...' : '1. Infer Join Keys'}
            </button>

            {parsedTables.length === 2 && (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080d1e] border border-indigo-500/25 space-y-3 text-xs">
                <div className="font-semibold text-slate-900 dark:text-white">
                  2. Review Inferred Join Key & Confirm Materialization
                </div>
                {joinSuggestions.map((s, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-indigo-500/20 flex flex-wrap items-center justify-between gap-2"
                  >
                    <span>
                      <strong className="font-mono text-blue-600 dark:text-blue-400">
                        {s.leftTable}.{s.leftColumn} = {s.rightTable}.{s.rightColumn}
                      </strong>{' '}
                      · {s.reason}
                    </span>
                    <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      {(s.confidence * 100).toFixed(0)}% confidence · {s.overlapCount} matches
                    </span>
                  </div>
                ))}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block mb-1 text-slate-500">Joined Table Display Name</label>
                    <input
                      type="text"
                      value={joinDisplayName}
                      onChange={(e) => setJoinDisplayName(e.target.value)}
                      className="w-full h-8 px-2.5 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-indigo-500/25"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 text-slate-500">Left Column ({parsedTables[0]!.name})</label>
                    <select
                      value={selectedLeftCol}
                      onChange={(e) => setSelectedLeftCol(e.target.value)}
                      className="w-full h-8 px-2.5 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-indigo-500/25"
                    >
                      {parsedTables[0]!.columns.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block mb-1 text-slate-500">Right Column ({parsedTables[1]!.name})</label>
                    <select
                      value={selectedRightCol}
                      onChange={(e) => setSelectedRightCol(e.target.value)}
                      className="w-full h-8 px-2.5 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-indigo-500/25"
                    >
                      {parsedTables[1]!.columns.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <label className="flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={joinConfirmed}
                    onChange={(e) => setJoinConfirmed(e.target.checked)}
                    className="rounded accent-blue-600"
                  />
                  I confirm joining "{selectedLeftCol}" with "{selectedRightCol}" to create a queryable SQLite table.
                </label>

                <button
                  type="button"
                  disabled={!joinConfirmed || joining}
                  onClick={() => void handleConfirmJoin()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg disabled:opacity-40"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Confirm & Materialize Joined Dataset
                </button>
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Database className="w-4 h-4 text-emerald-500" />
              Materialized Custom Datasets ({datasets.length})
            </h3>
            {datasets.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No joined datasets materialized in this workspace yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {datasets.map((ds) => (
                  <div
                    key={ds.id}
                    className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 space-y-1.5"
                  >
                    <div className="font-semibold text-slate-900 dark:text-white">{ds.displayName}</div>
                    <div className="font-mono text-[11px] text-blue-600 dark:text-blue-400">
                      Table: {ds.tableName} ({ds.rowCount} rows)
                    </div>
                    <button
                      type="button"
                      onClick={() => onAskExploreQuestion(`Query all rows from ${ds.tableName}`)}
                      className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                    >
                      Query in SQL Workspace →
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};

export default DocumentsView;
