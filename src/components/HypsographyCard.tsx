import React, { useMemo, useState } from 'react';
import { BarChart3, Layers } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { buildHypsographicCurve, type HypsographyBand, type HypsographyCurvePoint } from '../lib/hypsography';
import type { BathymetryIntelligence, BathymetryPoint, WaterBody } from '../lib/types';

interface HypsographyCardProps {
  waterBody: WaterBody;
  depthPoints: BathymetryPoint[];
  intel: BathymetryIntelligence;
}

export const HypsographyCard: React.FC<HypsographyCardProps> = ({
  waterBody,
  depthPoints,
  intel,
}) => {
  const [tab, setTab] = useState<'curve' | 'bands'>('curve');
  const profile = intel.thermocline_profile;

  const hypso = useMemo(
    () =>
      buildHypsographicCurve({
        waterBody,
        depthPoints,
        profile,
      }),
    [waterBody, depthPoints, profile]
  );

  return (
    <div
      data-testid="hypsography-card"
      className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-3 glare:border-2 glare:border-slate-950 dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
            <BarChart3 className="h-4 w-4 text-sky-700 dark:text-sky-400 shrink-0" aria-hidden="true" />
            <span>Гипсографическая кривая</span>
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
            {hypso.basinShapeLabel}
            {hypso.hasMeasuredPoints
              ? ` · ${hypso.measuredPointsUsed} промеров`
              : ' · расчёт по типу чаши'}
          </p>
        </div>

        <span className="shrink-0 font-mono text-[10px] font-bold text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
          k = {hypso.depthRatio.toFixed(2)}
        </span>
      </div>

      {/* Limnological Summary Metrics */}
      <div className="grid grid-cols-3 gap-2 text-xs">
        <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/60">
          <div className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Площадь</div>
          <div className="mt-0.5 font-mono text-[11px] font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
            {hypso.totalAreaHa.toFixed(1).replace('.', ',')} га
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/60">
          <div className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Объём</div>
          <div className="mt-0.5 font-mono text-[11px] font-bold text-sky-800 dark:text-sky-300 tabular-nums whitespace-nowrap">
            {hypso.volumeLabelRu}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/60">
          <div className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Ср. / макс.</div>
          <div className="mt-0.5 font-mono text-[11px] font-bold text-teal-700 dark:text-teal-300 tabular-nums whitespace-nowrap">
            {hypso.meanDepthM.toFixed(1)} / {hypso.maxDepthM.toFixed(1)} м
          </div>
        </div>
      </div>

      {/* Sub-view Switcher */}
      <div
        className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800"
        role="tablist"
        aria-label="Режим гипсографического анализа"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'curve'}
          data-testid="hypso-tab-curve"
          onClick={() => setTab('curve')}
          className={`min-h-[32px] rounded-lg px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
            tab === 'curve'
              ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
          }`}
        >
          Кривая глубин
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'bands'}
          data-testid="hypso-tab-bands"
          onClick={() => setTab('bands')}
          className={`min-h-[32px] rounded-lg px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
            tab === 'bands'
              ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
          }`}
        >
          Площади по слоям
        </button>
      </div>

      {/* Chart Area */}
      {tab === 'curve' ? (
        <div className="space-y-1.5">
          <div className="h-[205px] w-full" data-testid="hypsography-curve-chart">
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart
                layout="vertical"
                data={hypso.curve}
                margin={{ top: 10, right: 16, left: -4, bottom: 12 }}
              >
                <defs>
                  <linearGradient id="hypsoCurveGrad" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#0C4A6E" stopOpacity={0.18} />
                    <stop offset="100%" stopColor="#0EA5E9" stopOpacity={0.48} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" strokeOpacity={0.45} />
                <XAxis
                  type="number"
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fontSize: 10, fill: '#64748B' }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  type="number"
                  dataKey="depthM"
                  domain={[0, hypso.maxDepthM]}
                  tickFormatter={(v) => `${Math.round(Number(v) * 10) / 10} м`}
                  tick={{ fontSize: 10, fill: '#64748B' }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                  width={46}
                />
                {profile.thermocline_depth_m !== null && profile.status === 'stratified' && (
                  <ReferenceLine
                    y={profile.thermocline_depth_m}
                    stroke="#D97706"
                    strokeDasharray="4 3"
                    strokeWidth={1.6}
                    label={{
                      value: `Термоклин ~${profile.thermocline_depth_m.toFixed(1).replace('.', ',')} м`,
                      position: 'insideTopRight',
                      fill: '#B45309',
                      fontSize: 9,
                      fontWeight: 700,
                    }}
                  />
                )}
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const pt = payload[0].payload as HypsographyCurvePoint;
                    return (
                      <div className="rounded-xl border border-slate-200 bg-white/95 px-2.5 py-1.5 text-[11px] shadow-md dark:border-slate-700 dark:bg-slate-900/95">
                        <div className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          Глубже {pt.depthLabel}
                        </div>
                        <div className="font-mono text-[10px] text-sky-700 dark:text-sky-300 tabular-nums">
                          {pt.cumulativeAreaPct.toFixed(1)}% площади · {pt.cumulativeAreaHa.toFixed(1).replace('.', ',')} га
                        </div>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="cumulativeAreaPct"
                  stroke="#0284C7"
                  strokeWidth={2.4}
                  fill="url(#hypsoCurveGrad)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-600 dark:text-slate-400">
            <span>Доля площади водоёма, лежащая глубже заданной отметки</span>
            {hypso.thermoclineSubmergedAreaPct !== null && (
              <span className="font-mono font-semibold text-amber-700 dark:text-amber-300 tabular-nums">
                ниже термоклина: {hypso.thermoclineSubmergedAreaPct.toFixed(0)}% дна
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="h-[195px] w-full" data-testid="hypsography-bands-chart">
            <ResponsiveContainer width="100%" height={190}>
              <BarChart
                layout="vertical"
                data={hypso.bands}
                margin={{ top: 4, right: 16, left: 6, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" strokeOpacity={0.4} horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, 'dataMax']}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fontSize: 10, fill: '#64748B' }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={68}
                  tick={{ fontSize: 10, fill: '#475569' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const b = payload[0].payload as HypsographyBand;
                    return (
                      <div className="rounded-xl border border-slate-200 bg-white/95 px-2.5 py-1.5 text-[11px] shadow-md dark:border-slate-700 dark:bg-slate-900/95">
                        <div className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {b.label}
                        </div>
                        <div className="font-mono text-[10px] text-sky-700 dark:text-sky-300 tabular-nums">
                          {b.areaPct.toFixed(1)}% · {b.areaHa.toFixed(1).replace('.', ',')} га
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          промеров в диапазоне: {b.measuredCount}
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="areaPct" radius={[0, 6, 6, 0]} isAnimationActive={false}>
                  {hypso.bands.map((entry) => (
                    <Cell key={entry.id} fill={entry.colorHex} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
            {hypso.bands.map((b) => (
              <div key={b.id} className="flex items-center justify-between px-2.5 py-1.5 text-[10px]">
                <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                  <span
                    className="h-2.5 w-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: b.colorHex }}
                    aria-hidden="true"
                  />
                  {b.label}
                </span>
                <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                  {b.areaPct.toFixed(1)}% · {b.areaHa.toFixed(1).replace('.', ',')} га
                  {b.measuredCount > 0 ? ` · ${b.measuredCount} т.` : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Angler Shape Takeaway */}
      <p className="inline-flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
        <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden="true" />
        <span>{hypso.basinShapeNote}</span>
      </p>
    </div>
  );
};
