import React, { useMemo, useState } from 'react';
import {
  Activity,
  Gauge,
  Sunrise,
  Sunset,
  Thermometer,
} from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildHourlyHydrologyDay,
  type HourlyHydrologyPoint,
} from '../lib/hourlyHydrology';
import type {
  BiteForecastResponse,
  FishSpecies,
  SlotPressureTrend,
  WaterBody,
  WeatherSnapshot,
} from '../lib/types';

interface HourlyHydrologyChartCardProps {
  waterBody: WaterBody;
  species: FishSpecies;
  weather: WeatherSnapshot;
  forecast: BiteForecastResponse | null;
}

type SeriesMode = 'both' | 'pressure' | 'temp';

const TREND_RU: Record<SlotPressureTrend, string> = {
  sharp_drop: 'Резкое падение',
  falling: 'Снижение',
  steady: 'Стабильно',
  rising: 'Рост',
  sharp_rise: 'Резкий рост',
};

const QUALITY_RU: Record<'hourly' | 'mixed' | 'modeled', string> = {
  hourly: 'Почасовые данные',
  mixed: 'Комбинированный расчёт',
  modeled: 'Модель по суткам',
};

function fmtSigned(val: number, suffix: string): string {
  if (val > 0) return `+${val} ${suffix}`;
  if (val < 0) return `${val} ${suffix}`;
  return `0 ${suffix}`;
}

export const HourlyHydrologyChartCard: React.FC<HourlyHydrologyChartCardProps> = ({
  waterBody,
  species,
  weather,
  forecast,
}) => {
  const [mode, setMode] = useState<SeriesMode>('both');
  const [selectedHour, setSelectedHour] = useState<number | null>(null);

  const day = useMemo(
    () =>
      buildHourlyHydrologyDay({
        waterBody,
        species,
        weather,
        forecast,
      }),
    [waterBody, species, weather, forecast]
  );

  const bestPeak = useMemo(
    () =>
      day.peaks.length > 0
        ? [...day.peaks].sort((a, b) => b.peakFIndex - a.peakFIndex)[0]
        : null,
    [day.peaks]
  );

  const activePoint = useMemo(() => {
    const targetH = selectedHour ?? bestPeak?.peakHour ?? day.currentHour;
    return day.points[targetH] ?? day.points[0];
  }, [day.points, day.currentHour, bestPeak, selectedHour]);

  const showPressure = mode === 'both' || mode === 'pressure';
  const showTemp = mode === 'both' || mode === 'temp';
  const showNormalPressureLine =
    showPressure && day.pressureDomainMin <= 760 && day.pressureDomainMax >= 760;

  const tempStroke = day.isIceRegime ? '#0284C7' : '#0D9488';
  const currentHourLabel = day.points[day.currentHour]?.shortLabel ?? '12';

  const pressureDeltaText = day.pressureHasSharpSwing
    ? 'резкий перепад'
    : Math.abs(day.pressureNetDeltaMm) <= 2 && day.pressureRangeMm <= 3
      ? 'ровно'
      : fmtSigned(day.pressureNetDeltaMm, 'мм');

  const tempSpan = Math.round((day.waterTempMaxC - day.waterTempMinC) * 10) / 10;

  return (
    <section
      data-testid="hourly-hydrology-card"
      aria-label="Почасовой график атмосферного давления и температуры воды за текущие сутки"
      className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-3 glare:border-2 glare:border-slate-950 dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5">
            <Gauge className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Давление и t° воды за сутки
            </h3>
          </div>
          <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            {day.dateLabelRu} · {species.name} · {day.waterThermalInertiaLabel}
          </p>
        </div>

        {/* Mode toggle */}
        <div
          className="inline-flex shrink-0 items-center rounded-lg bg-slate-100 p-0.5 text-[10px] font-semibold dark:bg-slate-800"
          role="group"
          aria-label="Отображаемые кривые"
        >
          {(
            [
              { id: 'both', label: 'Оба' },
              { id: 'pressure', label: 'мм' },
              { id: 'temp', label: '°C' },
            ] as const
          ).map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`hh-mode-${item.id}`}
                onClick={() => setMode(item.id)}
                className={`rounded-md px-2 py-1 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* KPI summary strip */}
      <div className="grid grid-cols-3 gap-1.5" data-testid="hh-kpi-strip">
        <div className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/60">
          <div className="text-[10px] whitespace-nowrap text-slate-500 dark:text-slate-400">
            Давление
          </div>
          <div
            data-testid="hh-kpi-pressure"
            className="mt-0.5 font-mono text-xs font-bold whitespace-nowrap text-indigo-700 dark:text-indigo-300 tabular-nums"
          >
            {day.pressureMinMm === day.pressureMaxMm
              ? `${day.pressureMinMm} мм`
              : `${day.pressureMinMm}–${day.pressureMaxMm}`}
          </div>
          <div
            className={`text-[9px] font-medium truncate ${
              day.pressureHasSharpSwing
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {pressureDeltaText}
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/60">
          <div className="text-[10px] whitespace-nowrap text-slate-500 dark:text-slate-400">
            Вода
          </div>
          <div
            data-testid="hh-kpi-temp"
            className={`mt-0.5 font-mono text-xs font-bold whitespace-nowrap tabular-nums ${
              day.isIceRegime
                ? 'text-sky-700 dark:text-sky-300'
                : 'text-teal-700 dark:text-teal-300'
            }`}
          >
            {day.waterTempMinC === day.waterTempMaxC
              ? `${day.waterTempMinC.toFixed(1)}°`
              : `${day.waterTempMinC.toFixed(1)}–${day.waterTempMaxC.toFixed(1)}°`}
          </div>
          <div className="text-[9px] font-medium text-slate-500 dark:text-slate-400 truncate">
            {day.isIceRegime ? 'подо льдом' : `ход ${tempSpan.toFixed(1)}°C`}
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-amber-200/90 bg-amber-50/70 px-2.5 py-2 dark:border-amber-900/60 dark:bg-amber-950/30">
          <div className="text-[10px] whitespace-nowrap text-amber-800 dark:text-amber-300">
            Пики клёва
          </div>
          <div
            data-testid="hh-kpi-peak"
            className="mt-0.5 font-mono text-xs font-bold whitespace-nowrap text-amber-900 dark:text-amber-200 tabular-nums"
          >
            {bestPeak ? `${bestPeak.peakLabel}` : '—'}
          </div>
          <div className="text-[9px] font-medium text-amber-800/90 dark:text-amber-300/90 truncate tabular-nums">
            {bestPeak ? `F-${bestPeak.peakFIndex} · ${day.peaks.length} окн.` : '—'}
          </div>
        </div>
      </div>

      {/* Dual-axis hourly chart */}
      <div className="h-[208px] w-full" data-testid="hourly-hydrology-chart">
        <ResponsiveContainer width="100%" height={204}>
          <ComposedChart
            data={day.points}
            margin={{ top: 18, right: showTemp ? 4 : 10, left: showPressure ? -8 : 6, bottom: 2 }}
            onClick={(state) => {
              const idx =
                typeof state?.activeTooltipIndex === 'number'
                  ? state.activeTooltipIndex
                  : -1;
              if (idx >= 0 && day.points[idx]) {
                setSelectedHour(day.points[idx].hour);
              }
            }}
          >
            <defs>
              <linearGradient id="hhPressureGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#6366F1" stopOpacity={0.26} />
                <stop offset="95%" stopColor="#6366F1" stopOpacity={0.02} />
              </linearGradient>
            </defs>

            <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" strokeOpacity={0.42} />

            {/* Activity peak window bands */}
            {day.peaks.map((pk) =>
              pk.startHour === pk.endHour ? (
                <ReferenceLine
                  key={pk.id}
                  x={day.points[pk.peakHour]?.shortLabel}
                  yAxisId={showPressure ? 'pressure' : 'temp'}
                  stroke="#F59E0B"
                  strokeOpacity={0.2}
                  strokeWidth={18}
                />
              ) : (
                <ReferenceArea
                  key={pk.id}
                  x1={day.points[pk.startHour]?.shortLabel}
                  x2={day.points[pk.endHour]?.shortLabel}
                  yAxisId={showPressure ? 'pressure' : 'temp'}
                  fill="#F59E0B"
                  fillOpacity={0.14}
                  stroke="#F59E0B"
                  strokeOpacity={0.35}
                  strokeDasharray="3 3"
                />
              )
            )}

            <XAxis
              dataKey="shortLabel"
              ticks={['00', '03', '06', '09', '12', '15', '18', '21', '23']}
              tickFormatter={(v) => `${v}ч`}
              tick={{ fontSize: 9.5, fill: '#64748B' }}
              axisLine={{ stroke: '#CBD5E1' }}
              tickLine={false}
            />

            {showPressure && (
              <YAxis
                yAxisId="pressure"
                orientation="left"
                domain={[day.pressureDomainMin, day.pressureDomainMax]}
                allowDecimals={false}
                tick={{ fontSize: 9.5, fill: '#4F46E5' }}
                axisLine={false}
                tickLine={false}
                width={42}
              />
            )}

            {showTemp && (
              <YAxis
                yAxisId="temp"
                orientation={showPressure ? 'right' : 'left'}
                domain={[day.waterTempDomainMin, day.waterTempDomainMax]}
                tickFormatter={(v) => `${Number(v).toFixed(1)}°`}
                tick={{ fontSize: 9.5, fill: tempStroke }}
                axisLine={false}
                tickLine={false}
                width={38}
              />
            )}

            {showNormalPressureLine && (
              <ReferenceLine
                yAxisId="pressure"
                y={760}
                stroke="#94A3B8"
                strokeDasharray="3 3"
                strokeOpacity={0.65}
              />
            )}

            {/* Current hour marker */}
            <ReferenceLine
              x={currentHourLabel}
              yAxisId={showPressure ? 'pressure' : 'temp'}
              stroke="#0F172A"
              strokeOpacity={0.55}
              strokeDasharray="2 2"
              label={{
                value: 'сейчас',
                position: 'top',
                fill: '#475569',
                fontSize: 9,
                fontWeight: 600,
              }}
            />

            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload || payload.length === 0) return null;
                const pt = payload[0].payload as HourlyHydrologyPoint;
                const isSharp =
                  pt.pressureTrend === 'sharp_drop' || pt.pressureTrend === 'sharp_rise';
                return (
                  <div className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-[11px] shadow-md dark:border-slate-700 dark:bg-slate-900/95">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                        {pt.label}
                        {pt.isCurrentHour ? ' · сейчас' : ''}
                      </span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          pt.isPeak
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        F-{pt.fIndex}
                      </span>
                    </div>

                    {pt.isPeak && (
                      <div className="mt-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
                        Пик активности: {pt.peakReason}
                      </div>
                    )}

                    <div className="mt-1.5 space-y-0.5 font-mono text-[10px] tabular-nums">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-indigo-700 dark:text-indigo-300">Давление:</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {pt.pressureMmhg} мм ({pt.pressureHpa} гПа)
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-slate-500">Δ6ч / тренд:</span>
                        <span
                          className={
                            isSharp
                              ? 'font-semibold text-rose-700 dark:text-rose-400'
                              : 'text-slate-700 dark:text-slate-300'
                          }
                        >
                          {fmtSigned(pt.pressureDelta6hHpa, 'гПа')} · {TREND_RU[pt.pressureTrend]}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <span style={{ color: tempStroke }}>t° воды / воздух:</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {pt.waterTempC.toFixed(1)}° / {pt.airTempC.toFixed(1)}°C
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-slate-500">Ветер / облака:</span>
                        <span className="text-slate-700 dark:text-slate-300">
                          {pt.windSpeedMs.toFixed(1)} м/с · {pt.cloudCoverPct}%
                        </span>
                      </div>
                    </div>
                  </div>
                );
              }}
            />

            {showPressure && (
              <Area
                yAxisId="pressure"
                type="monotone"
                dataKey="pressureMmhgExact"
                name="Давление"
                stroke="#4F46E5"
                strokeWidth={2}
                fill="url(#hhPressureGrad)"
                isAnimationActive={false}
                dot={(dotProps: {
                  cx?: number;
                  cy?: number;
                  payload?: HourlyHydrologyPoint;
                }) => {
                  const { cx, cy, payload } = dotProps;
                  if (typeof cx !== 'number' || typeof cy !== 'number' || !payload) {
                    return <g key="hh-p-empty" />;
                  }
                  const isSharp =
                    payload.pressureTrend === 'sharp_drop' ||
                    payload.pressureTrend === 'sharp_rise';
                  const isSelected = activePoint?.hour === payload.hour;
                  if (!payload.isPeak && !isSharp && !isSelected && !payload.isCurrentHour) {
                    return <g key={`hh-p-${payload.hour}`} />;
                  }
                  const fill = payload.isPeak
                    ? '#D97706'
                    : isSharp
                      ? '#DC2626'
                      : isSelected
                        ? '#0F172A'
                        : '#4F46E5';
                  return (
                    <circle
                      key={`hh-p-${payload.hour}`}
                      cx={cx}
                      cy={cy}
                      r={payload.isPeak ? 4.5 : isSelected ? 4 : 3.2}
                      fill={fill}
                      stroke="#FFFFFF"
                      strokeWidth={1.5}
                    />
                  );
                }}
                activeDot={{ r: 5, fill: '#4F46E5', stroke: '#FFFFFF', strokeWidth: 2 }}
              />
            )}

            {showTemp && (
              <Line
                yAxisId="temp"
                type="monotone"
                dataKey="waterTempC"
                name="t° воды"
                stroke={tempStroke}
                strokeWidth={2}
                isAnimationActive={false}
                dot={(dotProps: {
                  cx?: number;
                  cy?: number;
                  payload?: HourlyHydrologyPoint;
                }) => {
                  const { cx, cy, payload } = dotProps;
                  if (typeof cx !== 'number' || typeof cy !== 'number' || !payload) {
                    return <g key="hh-t-empty" />;
                  }
                  const isSelected = activePoint?.hour === payload.hour;
                  if (!payload.isPeak && !isSelected) {
                    return <g key={`hh-t-${payload.hour}`} />;
                  }
                  return (
                    <circle
                      key={`hh-t-${payload.hour}`}
                      cx={cx}
                      cy={cy}
                      r={payload.isPeak ? 4 : 3.5}
                      fill={payload.isPeak ? '#F59E0B' : tempStroke}
                      stroke="#FFFFFF"
                      strokeWidth={1.5}
                    />
                  );
                }}
                activeDot={{ r: 5, fill: tempStroke, stroke: '#FFFFFF', strokeWidth: 2 }}
              />
            )}

            {/* Peak F-index callouts along top of the chart */}
            {day.peaks.map((pk) => {
              const pPt = day.points[pk.peakHour];
              if (!pPt) return null;
              const yVal = showPressure ? pPt.pressureMmhgExact : pPt.waterTempC;
              return (
                <ReferenceDot
                  key={`label-${pk.id}`}
                  x={pPt.shortLabel}
                  y={yVal}
                  yAxisId={showPressure ? 'pressure' : 'temp'}
                  r={0}
                  label={{
                    value: `★ ${pk.peakLabel}`,
                    position: 'top',
                    offset: 8,
                    fill: '#B45309',
                    fontSize: 9,
                    fontWeight: 700,
                  }}
                />
              );
            })}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Clickable activity peak windows strip */}
      <div className="space-y-1.5" data-testid="hh-peaks-strip">
        <div className="flex items-center justify-between text-[10px] font-semibold text-slate-700 dark:text-slate-300">
          <span className="inline-flex items-center gap-1">
            <Activity className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>Пики активности рыбы сегодня</span>
          </span>
          <span className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
            {QUALITY_RU[day.dataQuality]}
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          {day.peaks.map((pk) => {
            const isSelected = activePoint?.hour === pk.peakHour;
            const rangeText =
              pk.startHour === pk.endHour
                ? pk.peakLabel
                : `${pk.startLabel}–${pk.endLabel}`;
            return (
              <button
                key={pk.id}
                type="button"
                data-testid={`hh-peak-btn-${pk.peakHour}`}
                onClick={() => setSelectedHour(pk.peakHour)}
                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                  isSelected
                    ? 'border-amber-500 bg-amber-100/80 text-amber-950 dark:border-amber-500 dark:bg-amber-950/60 dark:text-amber-100'
                    : 'border-amber-200/80 bg-amber-50/60 text-slate-800 hover:bg-amber-100/60 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-slate-200'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-bold whitespace-nowrap tabular-nums">
                      {rangeText}
                    </span>
                    <span className="truncate text-[10px] text-amber-900/85 dark:text-amber-200/85">
                      {pk.reason}
                    </span>
                  </div>
                </div>
                <span className="shrink-0 rounded-md bg-amber-200/70 px-1.5 py-0.5 font-mono text-[10px] font-bold whitespace-nowrap text-amber-950 tabular-nums dark:bg-amber-900/60 dark:text-amber-200">
                  F-{pk.peakFIndex}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected hour touch inspector */}
      {activePoint && (
        <div
          data-testid="hh-selected-hour"
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-slate-200/80 bg-slate-50/80 px-2.5 py-2 text-[10px] dark:border-slate-800 dark:bg-slate-800/50"
        >
          <div className="inline-flex items-center gap-1.5 font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            <span>{activePoint.label}</span>
            {activePoint.isPeak && (
              <span className="rounded bg-amber-200/80 px-1.5 py-0.5 font-sans text-[9px] font-bold text-amber-950 dark:bg-amber-900/60 dark:text-amber-200">
                Пик
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono tabular-nums text-slate-700 dark:text-slate-300">
            <span className="inline-flex items-center gap-1 text-indigo-700 dark:text-indigo-300">
              <Gauge className="h-3 w-3" aria-hidden="true" />
              {activePoint.pressureMmhg} мм ({TREND_RU[activePoint.pressureTrend].toLowerCase()})
            </span>
            <span className="inline-flex items-center gap-1" style={{ color: tempStroke }}>
              <Thermometer className="h-3 w-3" aria-hidden="true" />
              {activePoint.waterTempC.toFixed(1)}°C
            </span>
            <span className="font-bold text-slate-900 dark:text-slate-100">
              F-{activePoint.fIndex}
            </span>
          </div>
        </div>
      )}

      {/* Legend & daylight footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[10px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {showPressure && (
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-indigo-600" aria-hidden="true" />
              Давление, мм
            </span>
          )}
          {showTemp && (
            <span className="inline-flex items-center gap-1">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: tempStroke }}
                aria-hidden="true"
              />
              t° воды, °C
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-amber-400/70" aria-hidden="true" />
            Пик клёва
          </span>
        </div>

        <div className="inline-flex items-center gap-2 font-mono tabular-nums">
          <span className="inline-flex items-center gap-0.5">
            <Sunrise className="h-3 w-3 text-amber-600" aria-hidden="true" />
            {day.sunriseLabel}
          </span>
          <span className="inline-flex items-center gap-0.5">
            <Sunset className="h-3 w-3 text-orange-600" aria-hidden="true" />
            {day.sunsetLabel}
          </span>
        </div>
      </div>
    </section>
  );
};
