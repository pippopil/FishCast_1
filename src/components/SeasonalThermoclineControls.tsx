import React from 'react';
import { Calendar, Pause, Play, RotateCcw } from 'lucide-react';
import {
  Area,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  formatFractionalMonthRu,
  MONTH_NAMES_RU_SHORT,
  type AnnualThermoclineMonthPoint,
  type AnnualThermoclineTimeline,
  type SeasonPhaseInfo,
} from '../lib/seasonalThermocline';
import type { ThermoclineProfile } from '../lib/types';

export type SeasonalPlaySpeed = 0.5 | 1 | 2;

interface SeasonalThermoclineControlsProps {
  timeline: AnnualThermoclineTimeline;
  monthPos: number;
  isActive: boolean;
  isPlaying: boolean;
  speed: SeasonalPlaySpeed;
  activeProfile: ThermoclineProfile;
  activePhase: SeasonPhaseInfo;
  onTogglePlay: () => void;
  onChangeMonthPos: (monthPos: number) => void;
  onChangeSpeed: (speed: SeasonalPlaySpeed) => void;
  onResetToLive: () => void;
  compact?: boolean;
}

const SPEED_OPTIONS: SeasonalPlaySpeed[] = [0.5, 1, 2];

export const SeasonalThermoclineControls: React.FC<SeasonalThermoclineControlsProps> = ({
  timeline,
  monthPos,
  isActive,
  isPlaying,
  speed,
  activeProfile,
  activePhase,
  onTogglePlay,
  onChangeMonthPos,
  onChangeSpeed,
  onResetToLive,
  compact = false,
}) => {
  const activeMonthIdx = Math.max(0, Math.min(11, Math.floor(monthPos) - 1));
  const chartData = timeline.months.map((m) => ({
    ...m,
    xPos: m.month + 0.5,
  }));

  const handleJumpMonth = (month: number) => {
    onChangeMonthPos(month + 0.5);
  };

  const tempMin = Math.floor(Math.max(0, timeline.annualTempBounds.minTempC));
  const tempMax = Math.ceil(Math.max(14, timeline.annualTempBounds.maxTempC + 1));

  return (
    <div
      data-testid={compact ? 'seasonal-thermocline-controls-modal' : 'seasonal-thermocline-controls'}
      className="rounded-xl border border-slate-200/90 bg-slate-50/85 p-2.5 space-y-2 glare:border-2 glare:border-slate-950 dark:border-slate-800 dark:bg-slate-800/50"
    >
      {/* Top playback bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            data-testid={compact ? 'seasonal-play-btn-modal' : 'seasonal-play-btn'}
            aria-label={isPlaying ? 'Поставить сезонную анимацию на паузу' : 'Запустить анимацию по месяцам'}
            onClick={onTogglePlay}
            className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
              isPlaying
                ? 'bg-amber-600 text-white hover:bg-amber-700'
                : 'bg-sky-700 text-white hover:bg-sky-800'
            }`}
          >
            {isPlaying ? (
              <>
                <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Пауза</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Динамика года</span>
              </>
            )}
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-900 dark:text-slate-100">
              <Calendar className="h-3 w-3 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <span
                data-testid={compact ? 'seasonal-active-month-label-modal' : 'seasonal-active-month-label'}
                className="truncate"
              >
                {isActive ? formatFractionalMonthRu(monthPos) : '12 месяцев (сезонный цикл)'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-600 dark:text-slate-300 tabular-nums">
              {isActive ? (
                <>
                  <span
                    className="inline-flex items-center gap-1 font-sans font-semibold"
                    style={{ color: activePhase.hex }}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-sm shrink-0"
                      style={{ backgroundColor: activePhase.hex }}
                      aria-hidden="true"
                    />
                    {activePhase.shortLabel}
                  </span>
                  <span>
                    {activeProfile.surface_temp_c.toFixed(1)}° → {activeProfile.bottom_temp_c.toFixed(1)}°
                  </span>
                  <span>
                    ·{' '}
                    {activeProfile.thermocline_depth_m !== null
                      ? `термоклин ~${activeProfile.thermocline_depth_m.toFixed(1).replace('.', ',')} м`
                      : 'без скачка'}
                  </span>
                </>
              ) : (
                <span>
                  Лёд: {timeline.iceMonthsCount} мес. · Термоклин: {timeline.stratifiedMonthsCount} мес.
                  {timeline.maxThermoclineDepthM !== null
                    ? ` · до ~${timeline.maxThermoclineDepthM.toFixed(1).replace('.', ',')} м`
                    : ''}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Speed + Reset */}
        <div className="flex items-center gap-1 shrink-0">
          <div
            className="flex items-center rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
            role="group"
            aria-label="Скорость анимации"
          >
            {SPEED_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                data-testid={`seasonal-speed-${opt}`}
                onClick={() => onChangeSpeed(opt)}
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors whitespace-nowrap ${
                  speed === opt
                    ? 'bg-sky-700 text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {opt}×
              </button>
            ))}
          </div>

          {isActive && (
            <button
              type="button"
              data-testid={compact ? 'seasonal-reset-btn-modal' : 'seasonal-reset-btn'}
              aria-label="Вернуться к текущей погоде"
              title="К текущему прогнозу погоды"
              onClick={onResetToLive}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>К погоде</span>
            </button>
          )}
        </div>
      </div>

      {/* Continuous 12-month timeline chart (surface temp + bottom temp + live sliding marker) */}
      {!compact && (
        <div className="h-[82px] w-full" data-testid="seasonal-annual-chart">
          <ResponsiveContainer width="100%" height={80}>
            <ComposedChart
              data={chartData}
              margin={{ top: 6, right: 6, left: -24, bottom: 0 }}
              onClick={(state) => {
                const activeIdx =
                  typeof state?.activeTooltipIndex === 'number' ? state.activeTooltipIndex : null;
                if (activeIdx !== null && timeline.months[activeIdx]) {
                  handleJumpMonth(timeline.months[activeIdx].month);
                }
              }}
            >
              <defs>
                <linearGradient id="seasonalSurfaceGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#EA580C" stopOpacity={0.34} />
                  <stop offset="100%" stopColor="#0EA5E9" stopOpacity={0.08} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="xPos"
                type="number"
                domain={[1, 13]}
                ticks={[1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5, 10.5, 11.5, 12.5]}
                tickFormatter={(v) => MONTH_NAMES_RU_SHORT[Math.max(0, Math.min(11, Math.floor(v) - 1))]}
                tick={{ fontSize: 9, fill: '#64748B' }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                domain={[tempMin, tempMax]}
                tick={{ fontSize: 9, fill: '#64748B' }}
                tickFormatter={(v) => `${v}°`}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const pt = payload[0].payload as AnnualThermoclineMonthPoint;
                  return (
                    <div className="rounded-lg border border-slate-200 bg-white/95 px-2 py-1 text-[10px] shadow-sm dark:border-slate-700 dark:bg-slate-900/95">
                      <div className="font-bold text-slate-900 dark:text-slate-100">{pt.labelFull}</div>
                      <div className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                        Пов. {pt.surfaceTempC.toFixed(1)}° · Дно {pt.bottomTempC.toFixed(1)}°
                      </div>
                      <div className="text-[9px]" style={{ color: pt.phaseHex }}>
                        {pt.phaseLabel}
                        {pt.thermoclineDepthM !== null
                          ? ` · ~${pt.thermoclineDepthM.toFixed(1).replace('.', ',')} м`
                          : ''}
                      </div>
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="surfaceTempC"
                stroke="#EA580C"
                strokeWidth={2}
                fill="url(#seasonalSurfaceGrad)"
                isAnimationActive={false}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="bottomTempC"
                stroke="#0284C7"
                strokeWidth={1.6}
                strokeDasharray="3 2"
                dot={false}
                isAnimationActive={false}
              />
              <ReferenceLine
                x={monthPos}
                stroke={isActive ? activePhase.hex : '#64748B'}
                strokeWidth={isActive ? 2.2 : 1.2}
                strokeDasharray={isActive ? undefined : '2 2'}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Smooth continuous fractional-month slider */}
      <input
        type="range"
        aria-label="Выбор месяца для анимации термоклина"
        data-testid={compact ? 'seasonal-month-slider-modal' : 'seasonal-month-slider'}
        min={1}
        max={12.95}
        step={0.05}
        value={monthPos}
        onChange={(e) => onChangeMonthPos(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer accent-sky-700"
      />

      {/* Quick 12-month buttons (scrollable on narrow phones, clean 12-col on wider modals) */}
      <div className="grid grid-cols-6 gap-1 sm:grid-cols-12">
        {timeline.months.map((m, idx) => {
          const isCurrent = isActive && idx === activeMonthIdx;
          return (
            <button
              key={m.month}
              type="button"
              data-testid={compact ? `seasonal-month-modal-${m.month}` : `seasonal-month-${m.month}`}
              onClick={() => handleJumpMonth(m.month)}
              title={`${m.labelFull}: ${m.surfaceTempC.toFixed(1)}° → ${m.bottomTempC.toFixed(1)}° · ${m.phaseLabel}`}
              className={`rounded-md py-1 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                isCurrent
                  ? 'text-white shadow-xs'
                  : m.isIce
                    ? 'border border-sky-200 bg-sky-50/70 text-sky-900 hover:bg-sky-100 dark:border-sky-900/60 dark:bg-sky-950/35 dark:text-sky-200'
                    : m.status === 'stratified'
                      ? 'border border-amber-200 bg-amber-50/70 text-amber-900 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-200'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
              }`}
              style={isCurrent ? { backgroundColor: m.phaseHex } : undefined}
            >
              {m.labelShort}
            </button>
          );
        })}
      </div>
    </div>
  );
};
