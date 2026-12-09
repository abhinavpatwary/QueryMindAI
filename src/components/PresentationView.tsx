import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Download, FileText, Layers, Presentation, Sparkles } from 'lucide-react';
import type {
  AnalystMode,
  GeneratedPresentation,
  PptTemplateId,
  PptTemplateMeta,
  PresentationSlide,
  SampleDbId,
} from '../types';

export interface PresentationViewProps {
  selectedDbId: SampleDbId;
  activeWorkspaceId: string;
  authorName: string;
  defaultMode: AnalystMode;
  initialDeck?: GeneratedPresentation | null;
}

const DEFAULT_PPT_TEMPLATES: PptTemplateMeta[] = [
  {
    id: 'executive_navy',
    name: 'Executive Boardroom',
    tagline: 'Deep Navy cover, crisp white slides, royal blue & amber accents',
    isDarkSlideCanvas: false,
    coverBgHex: '0B132B',
    slideBgHex: 'FFFFFF',
    headerBgHex: '0F172A',
    cardBgHex: 'F8FAFC',
    primaryAccentHex: '1D4ED8',
    secondaryAccentHex: 'D97706',
    titleTextHex: '0F172A',
    bodyTextHex: '1E293B',
  },
  {
    id: 'midnight_saas',
    name: 'Midnight Tech SaaS',
    tagline: 'Obsidian keynote canvas with electric indigo & cyan highlights',
    isDarkSlideCanvas: true,
    coverBgHex: '060A16',
    slideBgHex: '0B1120',
    headerBgHex: '060A16',
    cardBgHex: '111827',
    primaryAccentHex: '38BDF8',
    secondaryAccentHex: '818CF8',
    titleTextHex: 'F8FAFC',
    bodyTextHex: 'E2E8F0',
  },
  {
    id: 'mckinsey_editorial',
    name: 'Editorial Consulting',
    tagline: 'Warm ivory canvas, classic serif headlines & crimson-navy authority',
    isDarkSlideCanvas: false,
    coverBgHex: '1C1917',
    slideBgHex: 'FAF8F5',
    headerBgHex: '292524',
    cardBgHex: 'FFFFFF',
    primaryAccentHex: '991B1B',
    secondaryAccentHex: '1E3A8A',
    titleTextHex: '1C1917',
    bodyTextHex: '292524',
  },
  {
    id: 'emerald_growth',
    name: 'Emerald Growth & Ops',
    tagline: 'Deep forest executive cover, crisp emerald & teal performance layout',
    isDarkSlideCanvas: false,
    coverBgHex: '064E3B',
    slideBgHex: 'FFFFFF',
    headerBgHex: '064E3B',
    cardBgHex: 'ECFDF5',
    primaryAccentHex: '059669',
    secondaryAccentHex: '0D9488',
    titleTextHex: '064E3B',
    bodyTextHex: '1E293B',
  },
];

export const PresentationView: React.FC<PresentationViewProps> = ({
  selectedDbId,
  activeWorkspaceId,
  authorName,
  defaultMode,
  initialDeck,
}) => {
  const [prompt, setPrompt] = useState('Q4 Executive Revenue, Regional Performance & Strategic Outlook');
  const [templateId, setTemplateId] = useState<PptTemplateId>('executive_navy');
  const [templates, setTemplates] = useState<PptTemplateMeta[]>(DEFAULT_PPT_TEMPLATES);
  const [deck, setDeck] = useState<GeneratedPresentation | null>(initialDeck ?? null);
  const [savedDecks, setSavedDecks] = useState<GeneratedPresentation[]>([]);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState<'pptx' | 'pdf' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedTemplateMeta = useMemo(
    () => templates.find((t) => t.id === templateId) ?? templates[0] ?? DEFAULT_PPT_TEMPLATES[0],
    [templates, templateId],
  );

  useEffect(() => {
    if (initialDeck) {
      setDeck(initialDeck);
      setActiveSlideIdx(0);
      if (initialDeck.templateId) {
        setTemplateId(initialDeck.templateId);
      }
      if (initialDeck.prompt) {
        setPrompt(initialDeck.prompt);
      }
    }
  }, [initialDeck]);

  const loadDecks = async () => {
    try {
      const res = await fetch(`/api/presentations?workspaceId=${encodeURIComponent(activeWorkspaceId)}`, {
        headers: { 'x-workspace-id': activeWorkspaceId },
      });
      const data = (await res.json()) as { items?: GeneratedPresentation[] };
      if (Array.isArray(data.items)) setSavedDecks(data.items);
    } catch {
      // non-fatal
    }
  };

  useEffect(() => {
    void loadDecks();
    fetch('/api/presentations/templates')
      .then((res) => res.json())
      .then((data: { templates?: PptTemplateMeta[] }) => {
        if (Array.isArray(data.templates) && data.templates.length > 0) {
          setTemplates(data.templates);
        }
      })
      .catch(() => {
        // retain built-in templates fallback
      });
  }, [activeWorkspaceId]);

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const res = await fetch('/api/presentations/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          dbId: selectedDbId,
          prompt: prompt.trim() || 'Executive Performance Review',
          authorName,
          mode: defaultMode,
          templateId,
        }),
      });
      const data = (await res.json()) as { deck?: GeneratedPresentation; error?: string };
      if (!res.ok || !data.deck) throw new Error(data.error || 'Deck generation failed.');
      setDeck({ ...data.deck, templateId: data.deck.templateId ?? templateId });
      setActiveSlideIdx(0);
      await loadDecks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Presentation generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleExport = async (format: 'pptx' | 'pdf') => {
    if (!deck) return;
    setExporting(format);
    setError(null);
    try {
      const payloadDeck: GeneratedPresentation = { ...deck, templateId };
      const res = await fetch(`/api/presentations/export/${format}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({ deck: payloadDeck }),
      });
      if (!res.ok) throw new Error(`${format.toUpperCase()} export failed.`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${deck.title.replace(/[^a-z0-9_-]+/gi, '_').slice(0, 50)}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(null);
    }
  };

  const activeSlide: PresentationSlide | undefined = deck?.slides[activeSlideIdx];

  const updateActiveSlide = (patch: Partial<PresentationSlide>) => {
    if (!deck || !activeSlide) return;
    setDeck({
      ...deck,
      slides: deck.slides.map((s, idx) => (idx === activeSlideIdx ? { ...s, ...patch } : s)),
    });
  };

  const isTitleSlide = activeSlide?.kind === 'title';
  const canvasBgHex = isTitleSlide ? selectedTemplateMeta.coverBgHex : selectedTemplateMeta.slideBgHex;
  const canvasIsDark = isTitleSlide || selectedTemplateMeta.isDarkSlideCanvas;
  const canvasTitleColor = isTitleSlide ? '#FFFFFF' : `#${selectedTemplateMeta.titleTextHex}`;
  const canvasBodyColor = isTitleSlide ? '#CBD5E1' : `#${selectedTemplateMeta.bodyTextHex}`;
  const canvasAccentColor = `#${selectedTemplateMeta.primaryAccentHex}`;
  const canvasSecondaryColor = `#${selectedTemplateMeta.secondaryAccentHex}`;
  const canvasCardBg = isTitleSlide ? '#111827' : `#${selectedTemplateMeta.cardBgHex}`;

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-5 backdrop-blur-sm">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Presentation className="w-5 h-5 text-violet-500" aria-hidden="true" />
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                AI Presentation Studio
              </h1>
            </div>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Choose a designer PowerPoint template, generate an editable executive slide deck backed by verified SQLite KPIs, high-DPI charts, and structured tables, then export as native PPTX or PDF.
            </p>
          </div>

          {deck && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => void handleExport('pptx')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                {exporting === 'pptx' ? 'Exporting...' : 'Download PPTX'}
              </button>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => void handleExport('pdf')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-white bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-indigo-500/25 rounded-lg disabled:opacity-50"
              >
                <FileText className="w-3.5 h-3.5" />
                {exporting === 'pdf' ? 'Exporting...' : 'Download PDF'}
              </button>
            </div>
          )}
        </div>

        {/* Template Gallery */}
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Layers className="w-3.5 h-3.5" />
            <span>PowerPoint Slide Theme ({selectedTemplateMeta.name})</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {templates.map((tpl) => {
              const selected = tpl.id === templateId;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    setTemplateId(tpl.id);
                    if (deck) {
                      setDeck({ ...deck, templateId: tpl.id });
                    }
                  }}
                  className={`text-left p-3 rounded-xl border transition-all ${
                    selected
                      ? 'border-blue-500 ring-2 ring-blue-500/25 bg-blue-50/60 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-indigo-500/20 bg-slate-50 dark:bg-[#080d1e] hover:border-blue-400/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-4 h-4 rounded border border-slate-400/40"
                        style={{ backgroundColor: `#${tpl.coverBgHex}` }}
                        title="Cover background"
                      />
                      <span
                        className="w-4 h-4 rounded border border-slate-400/40"
                        style={{ backgroundColor: `#${tpl.slideBgHex}` }}
                        title="Slide canvas"
                      />
                      <span
                        className="w-4 h-4 rounded border border-slate-400/40"
                        style={{ backgroundColor: `#${tpl.primaryAccentHex}` }}
                        title="Primary accent"
                      />
                      <span
                        className="w-4 h-4 rounded border border-slate-400/40"
                        style={{ backgroundColor: `#${tpl.secondaryAccentHex}` }}
                        title="Secondary accent"
                      />
                    </div>
                    {selected && <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />}
                  </div>
                  <div className="font-display text-xs font-bold text-slate-900 dark:text-white truncate">
                    {tpl.name}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400 line-clamp-2">
                    {tpl.tagline}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe the executive deck topic..."
            className="flex-1 h-10 px-3.5 text-sm bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white"
          />
          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 rounded-lg disabled:opacity-50 shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {generating ? 'Building Slides...' : 'Generate 11-Slide Deck'}
          </button>
        </div>
      </section>

      {error && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 rounded-xl p-4 flex items-center gap-3 text-xs text-red-900 dark:text-red-200">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {deck && activeSlide && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Slide List */}
          <aside className="lg:col-span-4 bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-4 space-y-2 max-h-[680px] overflow-y-auto">
            <div className="flex items-center justify-between px-1 pb-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Slides ({deck.slides.length})
              </span>
              <span className="text-[11px] font-medium text-slate-400">
                {selectedTemplateMeta.name}
              </span>
            </div>
            {deck.slides.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveSlideIdx(idx)}
                className={`w-full text-left p-2.5 rounded-lg text-xs border transition-colors ${
                  idx === activeSlideIdx
                    ? 'bg-blue-600/15 border-blue-500/40 text-blue-700 dark:text-white'
                    : 'bg-slate-50 dark:bg-[#080d1e] border-slate-200 dark:border-indigo-500/15 text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="font-mono text-[10px] text-slate-400">
                  Slide {s.slideNumber} · {s.kind.replace(/_/g, ' ')}
                </div>
                <div className="font-semibold truncate mt-0.5">{s.title}</div>
              </button>
            ))}
          </aside>

          {/* Editable Slide Canvas */}
          <section className="lg:col-span-8 bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4">
            <div
              className="p-6 rounded-xl border space-y-4 shadow-sm transition-colors"
              style={{
                backgroundColor: `#${canvasBgHex}`,
                borderColor: canvasIsDark ? 'rgba(99,102,241,0.3)' : '#cbd5e1',
              }}
            >
              {/* Template top accent bar */}
              <div className="flex items-center gap-1.5">
                <div className="h-1.5 w-20 rounded-full" style={{ backgroundColor: canvasAccentColor }} />
                <div className="h-1.5 w-8 rounded-full" style={{ backgroundColor: canvasSecondaryColor }} />
                <span
                  className="ml-auto font-mono text-[10px] uppercase tracking-wider"
                  style={{ color: canvasIsDark ? '#94A3B8' : '#64748B' }}
                >
                  Slide {activeSlide.slideNumber} / {deck.slides.length}
                </span>
              </div>

              <input
                type="text"
                value={activeSlide.title}
                onChange={(e) => updateActiveSlide({ title: e.target.value })}
                aria-label="Slide title"
                style={{
                  color: canvasTitleColor,
                  borderColor: canvasIsDark ? 'rgba(148,163,184,0.25)' : '#e2e8f0',
                }}
                className="w-full font-display text-xl font-bold bg-transparent border-b pb-1.5 focus:outline-none"
              />
              <input
                type="text"
                value={activeSlide.subtitle}
                onChange={(e) => updateActiveSlide({ subtitle: e.target.value })}
                aria-label="Slide subtitle"
                style={{ color: canvasIsDark ? '#CBD5E1' : '#475569' }}
                className="w-full text-xs bg-transparent focus:outline-none"
              />

              {activeSlide.metrics && activeSlide.metrics.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {activeSlide.metrics.map((m, i) => (
                    <div
                      key={i}
                      className="p-3 rounded-lg border"
                      style={{
                        backgroundColor: canvasCardBg,
                        borderColor: canvasIsDark ? 'rgba(99,102,241,0.25)' : '#cbd5e1',
                      }}
                    >
                      <div
                        className="text-[11px]"
                        style={{ color: canvasIsDark ? '#94A3B8' : '#64748B' }}
                      >
                        {m.label}
                      </div>
                      <div
                        className="mt-1 font-display text-base font-bold tabular-nums"
                        style={{ color: canvasAccentColor }}
                      >
                        {m.value}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {activeSlide.chartPngBase64 && (
                <div
                  className="rounded-lg overflow-hidden border p-2"
                  style={{
                    backgroundColor: canvasCardBg,
                    borderColor: canvasIsDark ? 'rgba(99,102,241,0.25)' : '#cbd5e1',
                  }}
                >
                  <img
                    src={`data:image/png;base64,${activeSlide.chartPngBase64}`}
                    alt={activeSlide.chartCaption || activeSlide.title}
                    className="w-full max-h-60 object-contain"
                  />
                </div>
              )}

              {activeSlide.tableData && activeSlide.tableData.headers.length > 0 && (
                <div
                  className="rounded-lg overflow-x-auto border"
                  style={{
                    borderColor: canvasIsDark ? 'rgba(99,102,241,0.25)' : '#cbd5e1',
                  }}
                >
                  <table className="w-full text-[11px] border-collapse">
                    <thead>
                      <tr
                        style={{
                          backgroundColor: `#${selectedTemplateMeta.headerBgHex}`,
                          color: '#FFFFFF',
                        }}
                      >
                        {activeSlide.tableData.headers.map((h, i) => (
                          <th key={i} className="px-2.5 py-1.5 text-left font-semibold whitespace-nowrap">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {activeSlide.tableData.rows.slice(0, 6).map((row, rIdx) => (
                        <tr
                          key={rIdx}
                          style={{
                            backgroundColor:
                              rIdx % 2 === 1
                                ? canvasIsDark
                                  ? 'rgba(30,41,59,0.55)'
                                  : '#F8FAFC'
                                : canvasIsDark
                                  ? 'rgba(15,23,42,0.45)'
                                  : '#FFFFFF',
                            color: canvasBodyColor,
                          }}
                        >
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className="px-2.5 py-1.5 border-t border-slate-300/20 tabular-nums whitespace-nowrap"
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="space-y-1.5">
                <div
                  className="text-[11px] uppercase tracking-wider font-semibold"
                  style={{ color: canvasIsDark ? '#94A3B8' : '#64748B' }}
                >
                  Slide Key Points (Editable)
                </div>
                <textarea
                  rows={4}
                  value={activeSlide.bullets.join('\n')}
                  onChange={(e) =>
                    updateActiveSlide({
                      bullets: e.target.value.split('\n').filter((l) => l.trim().length > 0),
                    })
                  }
                  style={{
                    backgroundColor: canvasCardBg,
                    color: canvasBodyColor,
                    borderColor: canvasIsDark ? 'rgba(99,102,241,0.25)' : '#cbd5e1',
                  }}
                  className="w-full p-2.5 text-xs border rounded-lg"
                />
              </div>
            </div>

            <div className="space-y-1 text-xs">
              <label className="font-semibold text-slate-700 dark:text-slate-300">Speaker Notes</label>
              <textarea
                rows={2}
                value={activeSlide.speakerNotes}
                onChange={(e) => updateActiveSlide({ speakerNotes: e.target.value })}
                className="w-full p-2.5 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-800 dark:text-slate-200"
              />
            </div>
          </section>
        </div>
      )}

      {savedDecks.length > 0 && (
        <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Saved Workspace Decks ({savedDecks.length})
          </h2>
          <div className="flex flex-wrap gap-2">
            {savedDecks.map((d) => (
              <button
                key={d.id ?? d.createdAt}
                type="button"
                onClick={() => {
                  setDeck({ ...d, templateId: d.templateId ?? templateId });
                  setActiveSlideIdx(0);
                }}
                className="px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/20 hover:border-blue-500 text-left"
              >
                <div className="font-semibold text-slate-900 dark:text-white">{d.title}</div>
                <div className="text-[11px] text-slate-400">
                  {d.slides.length} slides · {d.createdAt}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

export default PresentationView;
