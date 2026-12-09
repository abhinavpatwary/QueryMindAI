import React, { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, Play, SlidersHorizontal } from 'lucide-react';
import type { SampleDbId, SimulationAssumptions, SimulationScenarioResult } from '../types';
import { ResultChart } from './ResultChart';

export interface SimulationViewProps {
  selectedDbId: SampleDbId;
  activeWorkspaceId: string;
}

const DEFAULT_ASSUMPTIONS: SimulationAssumptions = {
  priceChangePct: 5,
  priceElasticity: -0.7,
  marketingSpendChangePct: 10,
  marketingLiftFactor: 0.35,
  churnReductionPct: 4,
  demandShiftPct: 0,
  newRegionExpansionPct: 0,
};

export const SimulationView: React.FC<SimulationViewProps> = ({ selectedDbId, activeWorkspaceId }) => {
  const [prompt, setPrompt] = useState('Increase price by 5%, boost marketing 10%, and reduce churn 4%');
  const [assumptions, setAssumptions] = useState<SimulationAssumptions>(DEFAULT_ASSUMPTIONS);
  const [result, setResult] = useState<SimulationScenarioResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runSimulation = async (override?: { prompt?: string; assumptions?: SimulationAssumptions }) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/simulate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-workspace-id': activeWorkspaceId,
        },
        body: JSON.stringify({
          dbId: selectedDbId,
          prompt: override?.prompt,
          assumptions: override?.assumptions ?? assumptions,
        }),
      });
      const data = (await res.json()) as { result?: SimulationScenarioResult; error?: string };
      if (!res.ok || !data.result) throw new Error(data.error || 'Simulation failed.');
      setResult(data.result);
      if (override?.prompt) {
        setAssumptions(data.result.assumptions);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation failed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runSimulation({ assumptions });
  }, [selectedDbId]);

  const updateSlider = (key: keyof SimulationAssumptions, val: number) => {
    const next = { ...assumptions, [key]: val };
    setAssumptions(next);
    void runSimulation({ assumptions: next });
  };

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-4 backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-5 h-5 text-violet-500" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Business Simulation & What-If Studio
          </h1>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Model pricing elasticity, marketing lift, churn reduction, demand shifts, and regional expansion against live SQLite baseline revenue and gross margin.
        </p>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe a business what-if scenario..."
            className="flex-1 h-10 px-3.5 text-sm bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => void runSimulation({ prompt })}
            className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 rounded-lg disabled:opacity-50 shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            Apply NL Scenario
          </button>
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

      {result && (
        <>
          <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-500/30 rounded-xl p-4 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <span>{result.disclaimer}</span>
          </div>

          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Baseline Revenue</div>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                ${result.baseline.annualizedRevenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">{result.baseline.historicalPeriodLabel}</div>
            </div>

            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Simulated Revenue</div>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-blue-600 dark:text-blue-400">
                ${result.projected.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </div>
              <div className="mt-1 text-[11px] font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {result.projected.revenueDelta >= 0 ? '+' : ''}$
                {result.projected.revenueDelta.toLocaleString('en-US', { minimumFractionDigits: 2 })} (
                {result.projected.revenueDeltaPct >= 0 ? '+' : ''}{result.projected.revenueDeltaPct.toFixed(1)}%)
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Simulated Gross Profit</div>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                ${result.projected.grossProfit.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </div>
              <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500">
                Margin: {result.projected.grossMarginPct.toFixed(1)}%
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Simulated AOV & Orders</div>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                ${result.projected.averageOrderValue.toFixed(2)}
              </div>
              <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500">
                {result.projected.orderCount.toLocaleString('en-US')} projected orders
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Assumption Sliders */}
            <section className="lg:col-span-5 bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-4">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Scenario Assumption Levers
              </h2>

              {[
                { key: 'priceChangePct' as const, label: 'Price Change (%)', min: -25, max: 25, step: 1, suffix: '%' },
                { key: 'priceElasticity' as const, label: 'Price Elasticity', min: -2, max: 0, step: 0.1, suffix: '' },
                { key: 'marketingSpendChangePct' as const, label: 'Marketing Spend Shift (%)', min: -30, max: 60, step: 2, suffix: '%' },
                { key: 'churnReductionPct' as const, label: 'Churn Reduction (%)', min: 0, max: 25, step: 1, suffix: '%' },
                { key: 'demandShiftPct' as const, label: 'Macro Demand Shift (%)', min: -25, max: 25, step: 1, suffix: '%' },
                { key: 'newRegionExpansionPct' as const, label: 'New Region Expansion (%)', min: 0, max: 30, step: 1, suffix: '%' },
              ].map((slider) => (
                <div key={slider.key} className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-700 dark:text-slate-300">{slider.label}</span>
                    <span className="font-mono font-semibold tabular-nums text-blue-600 dark:text-blue-400">
                      {assumptions[slider.key]}
                      {slider.suffix}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={slider.min}
                    max={slider.max}
                    step={slider.step}
                    value={assumptions[slider.key]}
                    onChange={(e) => updateSlider(slider.key, Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </div>
              ))}
            </section>

            {/* Monthly Comparison Chart + Breakdown */}
            <section className="lg:col-span-7 space-y-4">
              <ResultChart
                title="Baseline vs. Simulated Monthly Revenue"
                type="line"
                isCurrency={true}
                valueLabel="Simulated Revenue"
                data={result.monthlyComparison.map((m) => ({
                  label: m.month,
                  value: m.simulatedRevenue,
                  secondaryValue: m.baselineRevenue,
                  secondaryLabel: `Baseline $${m.baselineRevenue.toLocaleString('en-US')}`,
                }))}
              />

              <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5 space-y-2 text-xs">
                <div className="font-semibold text-slate-900 dark:text-white">Model Formula Breakdown</div>
                <ul className="space-y-1 list-disc pl-4 text-slate-600 dark:text-slate-300">
                  {result.formulaBreakdown.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
};

export default SimulationView;
