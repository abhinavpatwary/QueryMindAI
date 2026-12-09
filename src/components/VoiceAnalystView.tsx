import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, Volume2, VolumeX } from 'lucide-react';
import type { AnalystMode, NavTab, OrchestratorRunResponse, SampleDbId } from '../types';
import { ResultChart } from './ResultChart';

export interface VoiceAnalystViewProps {
  selectedDbId: SampleDbId;
  activeWorkspaceId: string;
  defaultMode: AnalystMode;
  onNavigateTab: (tab: NavTab) => void;
}

const VOICE_COMMANDS = [
  'Show top 5 products by revenue',
  'Why did revenue change in the latest month?',
  'Open dashboard studio',
  'Go to root cause analysis',
];

export const VoiceAnalystView: React.FC<VoiceAnalystViewProps> = ({
  selectedDbId,
  activeWorkspaceId,
  defaultMode,
  onNavigateTab,
}) => {
  const [transcript, setTranscript] = useState('');
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(true);
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<OrchestratorRunResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    if (!win.SpeechRecognition && !win.webkitSpeechRecognition) {
      setSpeechSupported(false);
    }
    return () => {
      recRef.current?.stop();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []);

  const stopSpeaking = () => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  };

  const speakAnswer = (text: string) => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.slice(0, 650));
    u.onstart = () => setSpeaking(true);
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(u);
  };

  const executeSpokenPrompt = async (rawPrompt: string) => {
    const clean = rawPrompt.trim();
    if (!clean) return;
    const lower = clean.toLowerCase();

    // Voice Navigation Commands
    if (/^(open|go to|navigate to|show)\s+dashboard studio\b/i.test(lower)) {
      onNavigateTab('Dashboard Studio');
      return;
    }
    if (/^(open|go to|navigate to|show)\s+(root cause|root cause analysis)\b/i.test(lower)) {
      onNavigateTab('Root Cause Analysis');
      return;
    }
    if (/^(open|go to|navigate to|show)\s+(reports|report studio)\b/i.test(lower)) {
      onNavigateTab('Reports');
      return;
    }
    if (/^(open|go to|navigate to|show)\s+(overview|dashboard)\b/i.test(lower)) {
      onNavigateTab('Dashboard');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/orchestrator/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          workspaceId: activeWorkspaceId,
          dbId: selectedDbId,
          mode: defaultMode,
          conversationId: `voice-${activeWorkspaceId}`,
          message: clean,
          skipClarification: true,
        }),
      });
      const data = (await res.json()) as OrchestratorRunResponse & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Voice query execution failed.');
      setResponse(data);
      speakAnswer(data.answer);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice query failed.');
    } finally {
      setLoading(false);
    }
  };

  const toggleMic = () => {
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setSpeechSupported(false);
      return;
    }
    stopSpeaking();
    const rec = new Ctor();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (e) => {
      const spoken = e.results[0]?.[0]?.transcript ?? '';
      if (spoken.trim()) {
        setTranscript(spoken);
        void executeSpokenPrompt(spoken);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  };

  const chartCfg = response?.evidence.chartConfig;
  const rows = response?.evidence.rows ?? [];

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-5 backdrop-blur-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Mic className="w-5 h-5 text-blue-500" aria-hidden="true" />
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Hands-Free Voice Analyst
              </h1>
            </div>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Ask business questions aloud or type fallback commands. Supports voice read-aloud responses with interrupt control and voice navigation commands.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {speaking && (
              <button
                type="button"
                onClick={stopSpeaking}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded-lg"
              >
                <VolumeX className="w-3.5 h-3.5" />
                Interrupt / Stop Voice
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col items-center gap-4 py-4">
          <button
            type="button"
            disabled={!speechSupported}
            onClick={toggleMic}
            className={`w-20 h-20 rounded-full flex items-center justify-center transition-colors border-2 ${
              listening
                ? 'bg-rose-600 border-rose-400 text-white'
                : 'bg-gradient-to-br from-blue-600 to-violet-600 border-indigo-400/50 text-white hover:from-blue-500 hover:to-violet-500'
            } disabled:opacity-40`}
            aria-label={listening ? 'Stop listening' : 'Start speaking'}
          >
            {listening ? <MicOff className="w-8 h-8" /> : <Mic className="w-8 h-8" />}
          </button>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {!speechSupported
              ? 'Browser Web Speech Recognition is unavailable here — use the text command bar below.'
              : listening
                ? 'Listening... speak your analytics question or navigation command.'
                : 'Click microphone to speak, or enter a prompt manually below.'}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void executeSpokenPrompt(transcript);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="Voice transcript or manual query fallback..."
            className="flex-1 h-10 px-3.5 text-sm bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white"
          />
          <button
            type="submit"
            disabled={loading || !transcript.trim()}
            className="inline-flex items-center gap-1.5 h-10 px-4 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {loading ? 'Running...' : 'Run Command'}
          </button>
        </form>

        <div className="flex flex-wrap gap-2">
          {VOICE_COMMANDS.map((cmd) => (
            <button
              key={cmd}
              type="button"
              onClick={() => {
                setTranscript(cmd);
                void executeSpokenPrompt(cmd);
              }}
              className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
            >
              "{cmd}"
            </button>
          ))}
        </div>
      </section>

      {error && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 rounded-xl p-4 text-xs text-red-900 dark:text-red-200">
          {error}
        </div>
      )}

      {response && (
        <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Spoken Response & Verified Evidence
            </h2>
            <button
              type="button"
              onClick={() => speakAnswer(response.answer)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <Volume2 className="w-3.5 h-3.5 text-blue-500" />
              Read Aloud
            </button>
          </div>
          <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">{response.answer}</p>

          {chartCfg && chartCfg.type !== 'none' && rows.length > 0 && (
            <ResultChart
              title={transcript || 'Voice Query Result'}
              type={chartCfg.type}
              isCurrency={chartCfg.isCurrency}
              data={rows.slice(0, 12).map((r) => ({
                label: String(r[chartCfg.xKey] ?? ''),
                value: Number(r[chartCfg.yKey] ?? 0) || 0,
              }))}
            />
          )}
        </section>
      )}
    </div>
  );
};

export default VoiceAnalystView;
