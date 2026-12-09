import React, { useEffect, useState } from 'react';
import { Activity, AlertCircle, Info, TrendingUp } from 'lucide-react';
import type { AnomalyReport, ForecastReport, HealthResponse, SampleDbId } from '../types';
import { ResultChart } from './ResultChart';

export interface AiInsightsViewProps {
  health: HealthResponse | null;
  selectedDbId: SampleDbId;
  onSelectDbId: (dbId: SampleDbId) => void;
}

export const AiInsightsView: React.FC<AiInsightsViewProps> = ({
  health,
  selectedDbId,
  onSelectDbId,
}) => {
  const [anomalyMetric, setAnomalyMetric] = useState<'revenue' | 'orders'>('revenue');
  const [anomalyReport, setAnomalyReport] = useState<AnomalyReport | null>(null);
  const [anomalyLoading, setAnomalyLoading] = useState<boolean>(true);

  const [forecastMetric, setForecastMetric] = useState<'revenue' | 'orders' | 'units'>('revenue');
  const [forecastMethod, setForecastMethod] = useState<'exponential_smoothing' | 'moving_average'>(
    'exponential_smoothing',
  );
  const [forecastHorizon, setForecastHorizon] = useState<3 | 6>(3);
  const [forecastReport, setForecastReport] = useState<ForecastReport | null>(null);
  const [forecastLoading, setForecastLoading] = useState<boolean>(true);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setAnomalyLoading(true);
    setError(null);
    fetch(
      `/api/insights/anomalies?db=${encodeURIComponent(selectedDbId)}&metric=${encodeURIComponent(anomalyMetric)}`,
    )
      .then(async (res) => {
        const data = (await res.json()) as AnomalyReport & { error?: string };
        if (!res.ok) throw new Error(data.error || 'Failed to compute anomaly analysis.');
        if (!cancelled) setAnomalyReport(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Anomaly detection failed.');
      })
      .finally(() => {
        if (!cancelled) setAnomalyLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDbId, anomalyMetric]);

  useEffect(() => {
    let cancelled = false;
    setForecastLoading(true);
    setError(null);
    fetch(
      `/api/insights/forecast?db=${encodeURIComponent(selectedDbId)}&metric=${encodeURIComponent(forecastMetric)}&method=${encodeURIComponent(forecastMethod)}&horizon=${forecastHorizon}`,
    )
      .then(async (res) => {
        const data = (await res.json()) as ForecastReport & { error?: string };
        if (!res.ok) throw new Error(data.error || 'Failed to compute forecast.');
        if (!cancelled) setForecastReport(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Forecast generation failed.');
      })
      .finally(() => {
        if (!cancelled) setForecastLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDbId, forecastMetric, forecastMethod, forecastHorizon]);

  const databases = health?.databases ?? [];

  const anomalyChartData = (anomalyReport?.series ?? []).map((pt) => ({
    label: pt.period,
    value: pt.value,
    secondaryValue: pt.rollingAvg,
    secondaryLabel: `z=${pt.zScore.toFixed(2)}`,
    isAnomaly: pt.isAnomaly,
  }));

  const forecastChartData = (forecastReport?.points ?? []).map((pt) => ({
    label: pt.period,
    value: pt.actual ?? pt.forecast ?? 0,
    lowerBound: pt.lowerBound,
    upperBound: pt.upperBound,
    isEstimate: pt.isEstimate,
  }));

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 backdrop-blur-sm">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            AI Insights · Anomaly Detection & Forecasting
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Real statistical monitoring and forward projections computed directly from SQLite monthly revenue, order volume, and unit demand.
          </p>
        </div>

        <select
          aria-label="Select dataset for statistical insights"
          value={selectedDbId}
          onChange={(e) => onSelectDbId(e.target.value as SampleDbId)}
          className="h-9 px-3 text-xs font-medium text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg"
        >
          {databases.map((db) => (
            <option key={db.id} value={db.id}>
              {db.label}
            </option>
          ))}
        </select>
      </section>

      {error && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-500/30 rounded-xl p-4 flex items-center gap-3 text-xs text-red-900 dark:text-red-200">
          <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Anomaly Detection Section */}
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-5 backdrop-blur-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-rose-500" aria-hidden="true" />
              Automated Anomaly Detection
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {anomalyReport?.methodSummary || 'Z-score + Tukey IQR + 3-month rolling baseline'}
            </p>
          </div>
          <div className="inline-flex p-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-indigo-500/20 rounded-lg self-start sm:self-auto">
            {(['revenue', 'orders'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setAnomalyMetric(m)}
                className={`px-3 py-1 text-xs font-medium rounded-md capitalize ${
                  anomalyMetric === m
                    ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        {anomalyLoading ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">Running statistical anomaly scan...</p>
        ) : anomalyReport ? (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15">
                <div className="text-slate-500 dark:text-slate-400">Mean</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-white">
                  {anomalyMetric === 'revenue'
                    ? `$${anomalyReport.mean.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
                    : anomalyReport.mean.toLocaleString('en-US')}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15">
                <div className="text-slate-500 dark:text-slate-400">Std. Deviation</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-white">
                  {anomalyMetric === 'revenue'
                    ? `$${anomalyReport.stdDev.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
                    : anomalyReport.stdDev.toLocaleString('en-US')}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15">
                <div className="text-slate-500 dark:text-slate-400">IQR Spread (Q1–Q3)</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-white">
                  {anomalyMetric === 'revenue'
                    ? `$${anomalyReport.iqr.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
                    : anomalyReport.iqr.toLocaleString('en-US')}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15">
                <div className="text-slate-500 dark:text-slate-400">Flagged Anomalies</div>
                <div className="mt-1 font-mono text-base font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                  {anomalyReport.anomalies.length} / {anomalyReport.pointsEvaluated} periods
                </div>
              </div>
            </div>

            <ResultChart
              title={`Monthly ${anomalyMetric === 'revenue' ? 'Revenue' : 'Order Volume'} vs. Rolling Average (Red = Anomaly)`}
              type="anomaly"
              data={anomalyChartData}
              isCurrency={anomalyMetric === 'revenue'}
              valueLabel={anomalyMetric}
            />

            {anomalyReport.anomalies.length > 0 ? (
              <div className="space-y-2">
                {anomalyReport.anomalies.map((item) => (
                  <div
                    key={item.period}
                    className="p-3.5 rounded-lg bg-rose-50/70 dark:bg-rose-950/25 border border-rose-200 dark:border-rose-500/30 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                  >
                    <div>
                      <span className="font-mono font-semibold text-rose-700 dark:text-rose-300">
                        {item.period} · {item.direction.toUpperCase()} ({item.severity})
                      </span>
                      <p className="text-slate-700 dark:text-slate-300 mt-0.5">{item.explanation}</p>
                    </div>
                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
                      z = {item.zScore.toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No periods exceeded statistical anomaly thresholds for {anomalyMetric}.
              </p>
            )}
          </>
        ) : null}
      </section>

      {/* Time-Series Forecasting Section */}
      <section className="bg-white dark:bg-slate-900/75 border border-slate-200 dark:border-indigo-500/20 rounded-xl p-6 space-y-5 backdrop-blur-sm">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-violet-500" aria-hidden="true" />
              Time-Series Forecasting
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {forecastReport?.methodLabel || 'Holt Double Exponential Smoothing / Moving Average'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="Forecast metric"
              value={forecastMetric}
              onChange={(e) => setForecastMetric(e.target.value as 'revenue' | 'orders' | 'units')}
              className="h-8 px-2.5 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-800 dark:text-slate-100"
            >
              <option value="revenue">Revenue</option>
              <option value="orders">Orders</option>
              <option value="units">Units Sold</option>
            </select>

            <select
              aria-label="Forecast method"
              value={forecastMethod}
              onChange={(e) =>
                setForecastMethod(e.target.value as 'exponential_smoothing' | 'moving_average')
              }
              className="h-8 px-2.5 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-800 dark:text-slate-100"
            >
              <option value="exponential_smoothing">Exponential Smoothing</option>
              <option value="moving_average">Moving Average</option>
            </select>

            <select
              aria-label="Forecast horizon"
              value={forecastHorizon}
              onChange={(e) => setForecastHorizon(Number(e.target.value) === 6 ? 6 : 3)}
              className="h-8 px-2.5 bg-slate-50 dark:bg-[#080d1e] border border-slate-300 dark:border-indigo-500/25 rounded-lg text-slate-800 dark:text-slate-100"
            >
              <option value={3}>Next 3 Months</option>
              <option value={6}>Next 6 Months</option>
            </select>
          </div>
        </div>

        <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-500/30 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>Statistical Estimate — Not a Guaranteed Outcome: </strong>
            {forecastReport?.disclaimer ||
              'Projections and 90% confidence intervals are computed solely from historical SQLite trends.'}
          </span>
        </div>

        {forecastLoading ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">Computing forward projection...</p>
        ) : forecastReport ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15">
                <div className="text-slate-500 dark:text-slate-400">
                  Projected Next {forecastHorizon}-Month Total (Estimate)
                </div>
                <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-violet-600 dark:text-violet-400">
                  {forecastMetric === 'revenue'
                    ? `$${forecastReport.projectedNextTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                    : forecastReport.projectedNextTotal.toLocaleString('en-US')}
                </div>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#080d1e] border border-slate-200 dark:border-indigo-500/15">
                <div className="text-slate-500 dark:text-slate-400">Estimated Monthly Trend Slope</div>
                <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                  {forecastReport.growthRatePct >= 0 ? '+' : ''}
                  {forecastReport.growthRatePct.toFixed(1)}%
                </div>
              </div>
            </div>

            <ResultChart
              title={`Historical Actuals & ${forecastHorizon}-Month Forecast (Shaded 90% Confidence Interval)`}
              type="forecast"
              data={forecastChartData}
              isCurrency={forecastMetric === 'revenue'}
              valueLabel={forecastMetric}
            />
          </>
        ) : null}
      </section>
    </div>
  );
};

export default AiInsightsView;
