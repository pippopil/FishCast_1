import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Box, Layers, LineChart, RotateCcw, Thermometer, X } from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildAnnualThermoclineTimeline,
  evaluateSeasonalBathymetryIntel,
  formatFractionalMonthRu,
  wrapMonthPos,
} from '../lib/seasonalThermocline';
import {
  SeasonalThermoclineControls,
  type SeasonalPlaySpeed,
} from './SeasonalThermoclineControls';
import type {
  BathymetryIntelligence,
  BathymetryPoint,
  FishSpecies,
  ProspectiveZone,
  ThermoclineLayerPoint,
  WaterBody,
  WeatherSnapshot,
} from '../lib/types';

const Thermocline3DViewer = lazy(() =>
  import('./Thermocline3DViewer').then((m) => ({ default: m.Thermocline3DViewer }))
);

interface ThermoclinePanelProps {
  waterBody: WaterBody;
  depthPoints: BathymetryPoint[];
  prospectiveZones?: ProspectiveZone[];
  weather?: WeatherSnapshot | null;
  species?: FishSpecies | null;
  liveMonth?: number;
  intel: BathymetryIntelligence;
  liveWaterTempC: number;
  waterTempOverrideC: number | null;
  onChangeWaterTempOverride: (tempC: number | null) => void;
}

const STATUS_LABELS: Record<BathymetryIntelligence['thermocline_status'], string> = {
  stratified: 'Прямая летняя стратификация',
  winter_inverse: 'Зимняя обратная стратификация',
  mixing: 'Свободное перемешивание',
  shallow_uniform: 'Мелководный прогрев',
};

const STRENGTH_LABELS: Record<BathymetryIntelligence['thermocline_profile']['strength'], string> = {
  strong: 'резкий скачок',
  moderate: 'умеренный переход',
  weak: 'слабый градиент',
  none: 'без выраженного слоя',
};

export const ThermoclinePanel: React.FC<ThermoclinePanelProps> = ({
  waterBody,
  depthPoints,
  prospectiveZones = [],
  weather = null,
  species = null,
  liveMonth,
  intel,
  liveWaterTempC,
  waterTempOverrideC,
  onChangeWaterTempOverride,
}) => {
  const defaultMonth = liveMonth ?? new Date().getMonth() + 1;
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [selectedDepthM, setSelectedDepthM] = useState<number | null>(null);
  const [expanded3d, setExpanded3d] = useState(false);

  // Seasonal 12-month animation state
  const [seasonalMode, setSeasonalMode] = useState(false);
  const [isPlayingSeason, setIsPlayingSeason] = useState(false);
  const [seasonSpeed, setSeasonSpeed] = useState<SeasonalPlaySpeed>(1);
  const [monthPos, setMonthPos] = useState<number>(defaultMonth + 0.5);

  // Precompute 12-month curve & fixed annual temperature bounds for the selected water body
  const annualTimeline = useMemo(
    () =>
      buildAnnualThermoclineTimeline({
        waterBody,
        depthPoints,
        prospectiveZones,
        weather,
        species,
        liveMonth: defaultMonth,
        liveWaterTempC,
      }),
    [waterBody, depthPoints, prospectiveZones, weather, species, defaultMonth, liveWaterTempC]
  );

  // Live seasonal evaluation when scrubbing or playing the year
  const seasonalSnapshot = useMemo(
    () =>
      seasonalMode
        ? evaluateSeasonalBathymetryIntel({
            waterBody,
            depthPoints,
            prospectiveZones,
            weather,
            species,
            monthPos,
            liveMonth: defaultMonth,
            liveWaterTempC,
          })
        : null,
    [
      seasonalMode,
      waterBody,
      depthPoints,
      prospectiveZones,
      weather,
      species,
      monthPos,
      defaultMonth,
      liveWaterTempC,
    ]
  );

  const activeIntel = seasonalSnapshot ? seasonalSnapshot.intel : intel;
  const profile = activeIntel.thermocline_profile;
  const activeTemp = seasonalSnapshot ? seasonalSnapshot.surfaceTempC : (waterTempOverrideC ?? profile.surface_temp_c);
  const isOverridden = !seasonalMode && waterTempOverrideC !== null;
  const fallbackPhase = {
    label: STATUS_LABELS[profile.status],
    shortLabel: STATUS_LABELS[profile.status],
    hex: profile.status === 'stratified' ? '#EA580C' : profile.status === 'winter_inverse' ? '#2563EB' : '#0D9488',
  };
  const activePhase = seasonalSnapshot ? seasonalSnapshot.phase : fallbackPhase;

  const activeSeasonBadge = seasonalSnapshot
    ? {
        label: formatFractionalMonthRu(seasonalSnapshot.monthPos),
        phaseShort: seasonalSnapshot.phase.shortLabel,
        tempText: `${profile.surface_temp_c.toFixed(1)}° → ${profile.bottom_temp_c.toFixed(1)}°`,
        hex: seasonalSnapshot.phase.hex,
      }
    : null;

  // Reset depth slice & seasonal playback when switching water body
  useEffect(() => {
    setSelectedDepthM(null);
    setIsPlayingSeason(false);
    setSeasonalMode(false);
    setMonthPos(defaultMonth + 0.5);
  }, [waterBody.id, defaultMonth]);

  useEffect(() => {
    if (selectedDepthM !== null && selectedDepthM > profile.max_depth_m) {
      setSelectedDepthM(profile.max_depth_m);
    }
  }, [profile.max_depth_m, selectedDepthM]);

  // Smooth continuous seasonal animation loop (180ms cadence balances smoothness & WebGL redraw budget)
  useEffect(() => {
    if (!isPlayingSeason) return;
    const stepMs = 180;
    const monthsPerSecond = 0.8 * seasonSpeed;
    const timer = window.setInterval(() => {
      setMonthPos((prev) => wrapMonthPos(prev + (monthsPerSecond * stepMs) / 1000));
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [isPlayingSeason, seasonSpeed]);

  // Allow closing fullscreen 3D modal with Escape
  useEffect(() => {
    if (!expanded3d) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded3d(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expanded3d]);

  const handleTogglePlaySeason = () => {
    setSeasonalMode(true);
    setIsPlayingSeason((prev) => !prev);
  };

  const handleChangeMonthPos = (next: number) => {
    setSeasonalMode(true);
    setMonthPos(wrapMonthPos(next));
  };

  const handleResetSeasonal = () => {
    setIsPlayingSeason(false);
    setSeasonalMode(false);
    setMonthPos(defaultMonth + 0.5);
  };

  const handleManualTempChange = (tempC: number | null) => {
    setIsPlayingSeason(false);
    setSeasonalMode(false);
    onChangeWaterTempOverride(tempC);
  };

  const jumpToZoneDepth = (zoneId: 'above' | 'thermocline' | 'below') => {
    if (zoneId === 'above') {
      const target =
        profile.thermocline_top_m !== null
          ? Math.max(0.5, Number((profile.thermocline_top_m * 0.5).toFixed(1)))
          : Number(Math.min(1.2, profile.max_depth_m * 0.25).toFixed(1));
      setSelectedDepthM(target);
      return;
    }
    if (zoneId === 'thermocline') {
      const target =
        profile.thermocline_depth_m !== null
          ? profile.thermocline_depth_m
          : Number((profile.max_depth_m * 0.5).toFixed(1));
      setSelectedDepthM(target);
      return;
    }
    const target =
      profile.thermocline_bottom_m !== null
        ? Number(((profile.thermocline_bottom_m + profile.max_depth_m) * 0.5).toFixed(1))
        : Number((profile.max_depth_m * 0.85).toFixed(1));
    setSelectedDepthM(target);
  };

  const tempValues = profile.layers.map((l) => l.temp_c);
  const minT = seasonalMode
    ? annualTimeline.annualTempBounds.minTempC
    : Math.min(...tempValues, 0);
  const maxT = seasonalMode
    ? annualTimeline.annualTempBounds.maxTempC
    : Math.max(...tempValues, 6);
  const tempDomain: [number, number] = [
    Math.floor(Math.max(-1, minT - 1)),
    Math.ceil(maxT + 2),
  ];

  return (
    <div
      data-testid="thermocline-visualization-card"
      className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-3 glare:border-2 glare:border-slate-950 dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Header + Precision Telemetry Readout */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
            <Thermometer className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
            <span>Расчёт и профиль термоклина</span>
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
            {STATUS_LABELS[profile.status]} · {STRENGTH_LABELS[profile.strength]}
          </p>
        </div>

        <div className="shrink-0 text-right font-mono text-[11px] text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
          <div className="font-bold text-slate-900 dark:text-white">
            {profile.thermocline_depth_m !== null &&
            profile.thermocline_top_m !== null &&
            profile.thermocline_bottom_m !== null
              ? `${profile.thermocline_top_m.toFixed(1).replace('.', ',')}–${profile.thermocline_bottom_m.toFixed(1).replace('.', ',')} м`
              : 'без скачка'}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">
            {profile.surface_temp_c.toFixed(1)}° → {profile.bottom_temp_c.toFixed(1)}°
          </div>
        </div>
      </div>

      {/* Key Metrics Strip (Tabular Monospace) */}
      <div className="grid grid-cols-3 gap-2 text-xs">
        <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/60">
          <div className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Градиент ΔT</div>
          <div className="mt-0.5 font-mono text-[11px] font-bold text-amber-700 dark:text-amber-300 tabular-nums whitespace-nowrap">
            {profile.peak_gradient_c_per_m.toFixed(1).replace('.', ',')} °C/м
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/60">
          <div className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Промеры дна</div>
          <div className="mt-0.5 font-mono text-[11px] font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
            {profile.bathymetry_points_used} т. · {profile.max_depth_m.toFixed(1).replace('.', ',')} м
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/60">
          <div className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">Горизонт ловли</div>
          <div className="mt-0.5 font-mono text-[11px] font-bold text-teal-700 dark:text-teal-300 tabular-nums whitespace-nowrap">
            {activeIntel.target_horizon_label}
          </div>
        </div>
      </div>

      {/* Seasonal 12-Month Thermocline Dynamics Animation & Timeline */}
      <SeasonalThermoclineControls
        timeline={annualTimeline}
        monthPos={monthPos}
        isActive={seasonalMode}
        isPlaying={isPlayingSeason}
        speed={seasonSpeed}
        activeProfile={profile}
        activePhase={activePhase}
        onTogglePlay={handleTogglePlaySeason}
        onChangeMonthPos={handleChangeMonthPos}
        onChangeSpeed={setSeasonSpeed}
        onResetToLive={handleResetSeasonal}
      />

      {/* Interactive Surface Water Temperature Control */}
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 space-y-2 dark:border-slate-800 dark:bg-slate-800/40">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <label
            htmlFor="thermocline-water-temp-slider"
            className="font-semibold text-slate-700 dark:text-slate-200"
          >
            Т° поверхности воды:{' '}
            <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
              {activeTemp.toFixed(1)}°C
            </span>
            {isOverridden && (
              <span className="ml-1.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                (модель)
              </span>
            )}
            {seasonalMode && (
              <span className="ml-1.5 text-[10px] font-medium text-sky-700 dark:text-sky-300">
                (сезон)
              </span>
            )}
          </label>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => handleManualTempChange(null)}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                !isOverridden && !seasonalMode
                  ? 'bg-sky-700 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              {(isOverridden || seasonalMode) && <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />}
              <span>Погода {liveWaterTempC.toFixed(1)}°</span>
            </button>
            <button
              type="button"
              data-testid="thermocline-preset-autumn"
              onClick={() => handleManualTempChange(9.5)}
              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                !seasonalMode && waterTempOverrideC === 9.5
                  ? 'bg-sky-700 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              +9,5° перемеш.
            </button>
            <button
              type="button"
              data-testid="thermocline-preset-summer"
              onClick={() => handleManualTempChange(22.0)}
              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                !seasonalMode && waterTempOverrideC === 22.0
                  ? 'bg-amber-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              +22° лето
            </button>
          </div>
        </div>

        <input
          id="thermocline-water-temp-slider"
          data-testid="thermocline-water-temp-slider"
          type="range"
          min={0}
          max={28}
          step={0.5}
          value={activeTemp}
          onChange={(e) => handleManualTempChange(Number(e.target.value))}
          className="h-1.5 w-full cursor-pointer accent-amber-600"
        />
      </div>

      {/* View Switcher: Interactive 3D Strata vs 2D Profile */}
      <div
        className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800"
        role="tablist"
        aria-label="Режим визуализации термоклина"
      >
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === '3d'}
          data-testid="thermocline-tab-3d"
          onClick={() => setViewMode('3d')}
          className={`inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
            viewMode === '3d'
              ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
          }`}
        >
          <Box className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>3D-слои</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === '2d'}
          data-testid="thermocline-tab-2d"
          onClick={() => setViewMode('2d')}
          className={`inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
            viewMode === '2d'
              ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
          }`}
        >
          <LineChart className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>2D-профиль</span>
        </button>
      </div>

      {/* Primary Visualization Area */}
      {viewMode === '3d' ? (
        expanded3d ? (
          <div className="flex h-[180px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 text-center text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
            <span>3D-график открыт в полноэкранном режиме</span>
            <button
              type="button"
              onClick={() => setExpanded3d(false)}
              className="rounded-lg bg-sky-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-800"
            >
              Вернуть в карточку
            </button>
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="flex h-[268px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                Загрузка 3D-сцены термоклина...
              </div>
            }
          >
            <Thermocline3DViewer
              waterBody={waterBody}
              depthPoints={depthPoints}
              intel={activeIntel}
              selectedDepthM={selectedDepthM}
              onSelectDepthM={setSelectedDepthM}
              onToggleExpand={() => setExpanded3d(true)}
              heightClassName="h-[268px]"
              tempScaleOverride={seasonalMode ? annualTimeline.annualTempBounds : null}
              seasonBadge={activeSeasonBadge}
            />
          </Suspense>
        )
      ) : (
        <>
          {/* Vertical Depth-vs-Temperature & Oxygen Chart (Depth Top->Bottom like Echo Sounder) */}
          <div className="h-[238px] w-full" data-testid="thermocline-profile-chart">
            <ResponsiveContainer width="100%" height={234}>
              <ComposedChart
                layout="vertical"
                data={profile.layers}
                margin={{ top: 18, right: 14, left: -4, bottom: 14 }}
              >
                <defs>
                  <linearGradient id="thermoclineTempAreaGrad" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#0284C7" stopOpacity={0.14} />
                    <stop offset="100%" stopColor="#EA580C" stopOpacity={0.34} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" strokeOpacity={0.45} />
                <XAxis
                  xAxisId="temp"
                  type="number"
                  domain={tempDomain}
                  tickFormatter={(v) => `${v}°`}
                  tick={{ fontSize: 10, fill: '#64748B' }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <XAxis
                  xAxisId="o2"
                  type="number"
                  orientation="top"
                  domain={[0, 15]}
                  tickFormatter={(v) => `${v} мг/л`}
                  tick={{ fontSize: 9, fill: '#0284C7' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  type="number"
                  dataKey="depth_m"
                  domain={[0, profile.max_depth_m]}
                  tickFormatter={(v) => `${Math.round(Number(v) * 10) / 10} м`}
                  tick={{ fontSize: 10, fill: '#64748B' }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                  width={48}
                />

                {/* Target species depth band */}
                <ReferenceArea
                  xAxisId="temp"
                  y1={activeIntel.target_depth_band_m[0]}
                  y2={activeIntel.target_depth_band_m[1]}
                  fill="#0D9488"
                  fillOpacity={0.1}
                  ifOverflow="extendDomain"
                />

                {/* Calculated Thermocline Band */}
                {profile.thermocline_top_m !== null && profile.thermocline_bottom_m !== null && (
                  <ReferenceArea
                    xAxisId="temp"
                    y1={profile.thermocline_top_m}
                    y2={profile.thermocline_bottom_m}
                    fill="#F59E0B"
                    fillOpacity={0.22}
                    ifOverflow="extendDomain"
                  />
                )}

                {/* Thermocline core line */}
                {profile.thermocline_depth_m !== null && (
                  <ReferenceLine
                    xAxisId="temp"
                    y={profile.thermocline_depth_m}
                    stroke="#D97706"
                    strokeWidth={1.8}
                    strokeDasharray="4 3"
                    label={{
                      value: `Термоклин ~${profile.thermocline_depth_m.toFixed(1).replace('.', ',')} м`,
                      position: 'insideTopRight',
                      fill: '#B45309',
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  />
                )}

                {/* Synced active depth slice marker from 3D viewer */}
                {selectedDepthM !== null && (
                  <ReferenceLine
                    xAxisId="temp"
                    y={selectedDepthM}
                    stroke="#0284C7"
                    strokeWidth={2}
                    label={{
                      value: `Срез ${selectedDepthM.toFixed(1).replace('.', ',')} м`,
                      position: 'insideBottomLeft',
                      fill: '#0369A1',
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  />
                )}

                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const pt = payload[0].payload as ThermoclineLayerPoint;
                    return (
                      <div className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-[11px] shadow-md dark:border-slate-700 dark:bg-slate-900/95">
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                            Глубина: {pt.depth_label}
                          </span>
                          <span className="font-mono font-bold text-orange-700 dark:text-orange-300 tabular-nums">
                            {pt.temp_c.toFixed(1)}°C
                          </span>
                        </div>
                        <div className="mt-0.5 text-slate-700 dark:text-slate-300">{pt.zone_label}</div>
                        <div className="mt-1 font-mono text-[10px] text-sky-700 dark:text-sky-300 tabular-nums">
                          O₂ ≈ {pt.oxygen_mg_l.toFixed(1)} мг/л · ΔT {pt.gradient_c_per_m.toFixed(1)}°C/м
                        </div>
                        {pt.measured_points_near > 0 && (
                          <div className="mt-0.5 text-[10px] font-semibold text-teal-700 dark:text-teal-300">
                            Промеры на этом горизонте: {pt.measured_points_near} точ.
                          </div>
                        )}
                      </div>
                    );
                  }}
                />

                <Area
                  xAxisId="temp"
                  type="monotone"
                  dataKey="temp_c"
                  stroke="#EA580C"
                  strokeWidth={2.6}
                  fill="url(#thermoclineTempAreaGrad)"
                  isAnimationActive={false}
                  dot={(dotProps: { cx?: number; cy?: number; payload?: ThermoclineLayerPoint }) => {
                    const { cx, cy, payload } = dotProps;
                    if (typeof cx !== 'number' || typeof cy !== 'number' || !payload) {
                      return <g key="empty-t" />;
                    }
                    const hasMeasuredPoints = payload.measured_points_near > 0;
                    const isThermo = payload.zone === 'thermocline';
                    return (
                      <circle
                        key={`t-${payload.depth_m}`}
                        cx={cx}
                        cy={cy}
                        r={hasMeasuredPoints ? 4.5 : isThermo ? 3.5 : 2.5}
                        fill={hasMeasuredPoints ? '#0D9488' : isThermo ? '#D97706' : '#EA580C'}
                        stroke="#FFFFFF"
                        strokeWidth={1.4}
                      />
                    );
                  }}
                />

                <Line
                  xAxisId="o2"
                  type="monotone"
                  dataKey="oxygen_mg_l"
                  stroke="#0284C7"
                  strokeWidth={1.8}
                  strokeDasharray="4 3"
                  dot={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Compact Scientific Legend (zero pills) */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-600 dark:text-slate-400">
            <span>Оранжевая: Т° воды (°C) · Синий пунктир: O₂ (мг/л)</span>
            <span className="inline-flex items-center gap-1 font-medium text-teal-700 dark:text-teal-300">
              <Layers className="h-3 w-3" aria-hidden="true" />
              Зелёные точки — реальные промеры батиметрии
            </span>
          </div>
        </>
      )}

      {/* 3-Zone Thermal Water Column Breakdown (clickable to slice that depth!) */}
      <div
        data-testid="thermocline-zones-table"
        className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800"
      >
        {profile.zones.map((zone) => (
          <button
            key={zone.id}
            type="button"
            onClick={() => jumpToZoneDepth(zone.id)}
            className="w-full p-2.5 text-left space-y-1 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
              <span
                className={`font-semibold ${
                  zone.id === 'thermocline' && profile.thermocline_depth_m !== null
                    ? 'text-amber-800 dark:text-amber-300'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {zone.label}
              </span>
              <span className="font-mono text-[10px] text-slate-600 dark:text-slate-300 tabular-nums">
                {zone.depth_range_label} · {zone.temp_range_label} · O₂ {zone.avg_oxygen_mg_l.toFixed(1)} мг/л
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
              <span>{zone.fishing_verdict}</span>
              <span className="font-mono font-semibold text-slate-700 dark:text-slate-300 tabular-nums shrink-0">
                промеров: {zone.bathymetry_points_count}
              </span>
            </div>
          </button>
        ))}
      </div>

      <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
        {activeIntel.thermocline_note} ({profile.clarity_label.toLowerCase()}).
      </p>

      {/* Fullscreen Interactive 3D Thermocline Modal */}
      {expanded3d && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`3D-модель термоклина: ${waterBody.display_label}`}
          data-testid="thermocline-3d-modal"
          className="fixed inset-0 z-50 flex flex-col bg-slate-950/70 p-3 sm:p-6"
        >
          <div className="mx-auto flex h-full w-full max-w-5xl flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xl sm:p-4 dark:border-slate-700 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                  3D-термоклин — {waterBody.display_label}
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  {STATUS_LABELS[profile.status]} · {profile.surface_temp_c.toFixed(1)}° →{' '}
                  {profile.bottom_temp_c.toFixed(1)}° · макс. {profile.max_depth_m.toFixed(1).replace('.', ',')} м
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleManualTempChange(null)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                    !isOverridden && !seasonalMode
                      ? 'bg-sky-700 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  Погода {liveWaterTempC.toFixed(1)}°
                </button>
                <button
                  type="button"
                  onClick={() => handleManualTempChange(9.5)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                    !seasonalMode && waterTempOverrideC === 9.5
                      ? 'bg-sky-700 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  +9,5° перемеш.
                </button>
                <button
                  type="button"
                  onClick={() => handleManualTempChange(22.0)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                    !seasonalMode && waterTempOverrideC === 22.0
                      ? 'bg-amber-600 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  +22° лето
                </button>
                <button
                  type="button"
                  data-testid="close-3d-thermocline-modal-btn"
                  aria-label="Закрыть 3D-окно"
                  onClick={() => setExpanded3d(false)}
                  className="ml-1 flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <SeasonalThermoclineControls
              timeline={annualTimeline}
              monthPos={monthPos}
              isActive={seasonalMode}
              isPlaying={isPlayingSeason}
              speed={seasonSpeed}
              activeProfile={profile}
              activePhase={activePhase}
              onTogglePlay={handleTogglePlaySeason}
              onChangeMonthPos={handleChangeMonthPos}
              onChangeSpeed={setSeasonSpeed}
              onResetToLive={handleResetSeasonal}
              compact
            />

            <div className="min-h-0 flex-1">
              <Suspense
                fallback={
                  <div className="flex h-full min-h-[340px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                    Загрузка 3D-сцены термоклина...
                  </div>
                }
              >
                <Thermocline3DViewer
                  waterBody={waterBody}
                  depthPoints={depthPoints}
                  intel={activeIntel}
                  selectedDepthM={selectedDepthM}
                  onSelectDepthM={setSelectedDepthM}
                  expanded
                  onToggleExpand={() => setExpanded3d(false)}
                  tempScaleOverride={seasonalMode ? annualTimeline.annualTempBounds : null}
                  seasonBadge={activeSeasonBadge}
                />
              </Suspense>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
