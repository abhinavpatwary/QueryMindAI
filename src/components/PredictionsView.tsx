import React, { useEffect, useState } from 'react';
import { AlertCircle, TrendingUp } from 'lucide-react';
import type { ForecastReport, SampleDbId } from '../types';
import { ResultChart } from './ResultChart';

export interface PredictionsViewProps {
  selectedDbId: SampleDbId;
}

interface ForecastWithAccuracy extends ForecastReport {
  accuracyEvaluation?: {
    holdoutPeriodsEvaluated: number;
    mae: number;
    rmse: number;
    mapePct: number;
  };
}

export const PredictionsView: React.FC<PredictionsViewProps> = ({ selectedDbId }) => {
  const [metric, setMetric] = useState<'revenue' | 'orders' | 'units'>('revenue');
  const [method, setMethod] = useState<'exponential_smoothing' | 'moving_average'>('exponential_smoothing');
  const [horizon, setHorizon] = useState<number>(3);
  const [report, setReport] = useState<ForecastWithAccuracy | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(
      `/api/insights/forecast?db=${encodeURIComponent(selectedDbId)}&metric=${metric}&method=${method}&horizon=${horizon}`,
    )
      .then((r) => r.json())
      .then((d: ForecastWithAccuracy & { error?: string }) => {
        if (cancelled) return;
        if (d.error) throw new Error(d.error);
        setReport(d);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Forecast failed.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDbId, metric, method, horizon]);

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 backdrop-blur-sm">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-violet-500" aria-hidden="true" />
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Predictive Analytics & Backtest Accuracy
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Time-series projections from SQLite order records with 90% residual confidence intervals and walk-forward holdout MAE / RMSE / MAPE validation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="Forecast metric"
            value={metric}
            onChange={(e) => setMetric(e.target.value as 'revenue' | 'orders' | 'units')}
            className="h-9 px-3 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white"
          >
            <option value="revenue">Revenue ($)</option>
            <option value="orders">Order Count</option>
            <option value="units">Units Sold</option>
          </select>
          <select
            aria-label="Forecast method"
            value={method}
            onChange={(e) =>
              setMethod(e.target.value as 'exponential_smoothing' | 'moving_average')
            }
            className="h-9 px-3 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white"
          >
            <option value="exponential_smoothing">Exponential Smoothing</option>
            <option value="moving_average">3-Month Moving Average</option>
          </select>
          <select
            aria-label="Forecast horizon"
            value={horizon}
            onChange={(e) => setHorizon(Number(e.target.value))}
            className="h-9 px-3 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-900 dark:text-white"
          >
            {[1, 2, 3, 4, 5, 6].map((h) => (
              <option key={h} value={h}>
                {h} {h === 1 ? 'Month' : 'Months'}
              </option>
            ))}
          </select>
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

      {loading && (
        <div className="text-xs text-slate-500 dark:text-slate-400">Computing time-series projections...</div>
      )}

      {report && (
        <>
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Projected {horizon}-Month Total</div>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-blue-600 dark:text-blue-400">
                {metric === 'revenue'
                  ? `$${report.projectedNextTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
                  : report.projectedNextTotal.toLocaleString('en-US')}
              </div>
              <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500">
                Step rate: {report.growthRatePct >= 0 ? '+' : ''}{report.growthRatePct}%
              </div>
            </div>

            {report.accuracyEvaluation && (
              <>
                <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Walk-Forward MAE</div>
                  <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {metric === 'revenue'
                      ? `$${report.accuracyEvaluation.mae.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
                      : report.accuracyEvaluation.mae.toLocaleString('en-US')}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {report.accuracyEvaluation.holdoutPeriodsEvaluated} holdout periods
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Walk-Forward RMSE</div>
                  <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {metric === 'revenue'
                      ? `$${report.accuracyEvaluation.rmse.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
                      : report.accuracyEvaluation.rmse.toLocaleString('en-US')}
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-5">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Holdout MAPE</div>
                  <div className="mt-1 font-display text-2xl font-bold tabular-nums text-violet-600 dark:text-violet-400">
                    {report.accuracyEvaluation.mapePct.toFixed(1)}%
                  </div>
                </div>
              </>
            )}
          </section>

          <ResultChart
            title={`${report.methodLabel} (${metric.toUpperCase()})`}
            type="forecast"
            isCurrency={metric === 'revenue'}
            valueLabel={metric}
            data={report.points.map((pt) => ({
              label: pt.period,
              value: pt.isEstimate ? pt.forecast ?? 0 : pt.actual ?? 0,
              lowerBound: pt.lowerBound,
              upperBound: pt.upperBound,
              isEstimate: pt.isEstimate,
            }))}
          />

          <p className="text-xs text-slate-500 dark:text-slate-400">{report.disclaimer}</p>
        </>
      )}
    </div>
  );
};

export default PredictionsView;
