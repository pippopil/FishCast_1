import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Snowflake,
} from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildSeasonalIceTimeline,
  WINTER_SNOW_REGIME_META,
  type SeasonalIceDecadePoint,
  type WinterSnowRegime,
} from '../lib/seasonalIce';
import { ICE_FLOW_META, ICE_STRUCTURE_META } from '../lib/iceSafety';
import type { WaterBody, WeatherSnapshot } from '../lib/types';

type PlaySpeed = 0.5 | 1 | 2;
const SPEED_OPTIONS: PlaySpeed[] = [0.5, 1, 2];

interface SeasonalIceTimelineCardProps {
  waterBody: WaterBody;
  weather: WeatherSnapshot | null;
  onApplyDecadeToCalculator?: (decade: SeasonalIceDecadePoint) => void;
}

function formatCmRu(val: number): string {
  return `${val.toFixed(1).replace('.', ',')} см`;
}

function formatTempRu(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toFixed(Math.abs(rounded % 1) >= 0.05 ? 1 : 0).replace('.', ',')}°`;
}

/** Deterministic pseudo-random offsets for subtle falling snow / ice cracks (no flicker). */
const SNOW_FLAKES = Array.from({ length: 18 }, (_, i) => ({
  x: (i * 23 + 11) % 348 + 6,
  yBase: (i * 19) % 44,
  r: 1.1 + (i % 3) * 0.55,
  speed: 0.7 + (i % 4) * 0.35,
}));

const SeasonalIceCrossSectionSvg: React.FC<{
  point: SeasonalIceDecadePoint;
  maxIceScaleCm: number;
  animPhase: number;
  maxDepthM: number;
}> = ({ point, maxIceScaleCm, animPhase, maxDepthM }) => {
  const W = 360;
  const H = 148;
  const waterSurfaceY = 58;
  const seabedBaseY = H - 10;

  // Sky tint reflects season & phase
  const skyGradTop =
    point.phase === 'open_water'
      ? point.airTempC >= 12
        ? '#BAE6FD'
        : '#CBD5E1'
      : point.phase === 'ice_breakup' || point.phase === 'last_ice'
        ? '#DBEAFE'
        : '#E2E8F0';
  const skyGradBottom =
    point.phase === 'open_water' && point.airTempC >= 12
      ? '#F0F9FF'
      : point.phase === 'midwinter'
        ? '#CBD5E1'
        : '#F1F5F9';

  // Water tint shifts subtly from icy cobalt (winter) to clear teal (summer)
  const waterGradTop = point.isIce ? '#0369A1' : point.airTempC >= 14 ? '#0891B2' : '#0284C7';
  const waterGradBot = point.isIce ? '#082F49' : '#0C4A6E';

  const scaleDenom = Math.max(30, maxIceScaleCm * 1.12);
  const iceHeightPx = point.rawIceCm >= 0.8 ? Math.max(5, Math.min(44, (point.rawIceCm / scaleDenom) * 44)) : 0;
  const snowHeightPx = point.snowCm >= 0.6 && point.isIce ? Math.max(3, Math.min(26, (point.snowCm / 42) * 26)) : 0;

  const isCracked = point.phase === 'ice_breakup' || point.phase === 'last_ice';
  const isSnowing = point.isIce && point.airTempC <= -0.5 && point.snowCm >= 0.5;
  const isThawingSun = point.airTempC >= 1 && (point.phase === 'last_ice' || point.phase === 'ice_breakup' || point.phase === 'open_water');

  // Dynamic seabed silhouette (gently deeper if basin maxDepthM is larger)
  const dipDepth = Math.min(26, Math.max(12, maxDepthM * 1.8));
  const bedPath = `M 0 ${seabedBaseY - 12} Q 55 ${seabedBaseY - 4}, 105 ${seabedBaseY - 18 + dipDepth * 0.4} T 205 ${seabedBaseY - 2 + dipDepth * 0.1} Q 275 ${seabedBaseY - 22}, 360 ${seabedBaseY - 10} L 360 ${H} L 0 ${H} Z`;

  // Water surface wave offset for open water
  const waveShift = Math.sin(animPhase * Math.PI * 2) * 2.5;
  const wavePath = `M 0 ${waterSurfaceY + waveShift * 0.4} Q 45 ${waterSurfaceY - 2.6 + waveShift}, 90 ${waterSurfaceY} T 180 ${waterSurfaceY - waveShift * 0.5} T 270 ${waterSurfaceY + waveShift * 0.6} T 360 ${waterSurfaceY - waveShift * 0.3}`;

  // Ice color based on structure
  const iceFill =
    point.iceStructure === 'spring_porous'
      ? '#BAE6FD'
      : point.iceStructure === 'white_snow'
        ? '#E0F2FE'
        : point.iceStructure === 'layered'
          ? '#7DD3FC'
          : '#38BDF8';

  const iceTopY = waterSurfaceY - iceHeightPx * 0.2;
  const snowTopY = iceTopY - snowHeightPx;

  // 10 cm reference tick height
  const tick10Px = Math.max(5, Math.min(44, (10 / scaleDenom) * 44));
  const tick10Y = iceTopY + tick10Px;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="block h-[142px] w-full rounded-xl border border-slate-200 dark:border-slate-700"
      role="img"
      aria-label={`Разрез ледовой обстановки: ${point.fullLabel}, лёд ${formatCmRu(point.rawIceCm)}, снег ${formatCmRu(point.snowCm)}`}
      data-testid="seasonal-ice-stage-svg"
    >
      <defs>
        <linearGradient id="siceSkyGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={skyGradTop} />
          <stop offset="100%" stopColor={skyGradBottom} />
        </linearGradient>
        <linearGradient id="siceWaterGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={waterGradTop} />
          <stop offset="100%" stopColor={waterGradBot} />
        </linearGradient>
        <linearGradient id="siceSnowGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor={point.airTempC > 0 ? '#CBD5E1' : '#E2E8F0'} />
        </linearGradient>
      </defs>

      {/* Sky */}
      <rect x={0} y={0} width={W} height={waterSurfaceY + 4} fill="url(#siceSkyGrad)" />

      {/* Distant shoreline hills */}
      <path
        d="M 0 58 Q 62 38, 128 52 T 268 46 Q 318 39, 360 54 L 360 62 L 0 62 Z"
        fill="#94A3B8"
        fillOpacity={point.isIce ? 0.28 : 0.22}
      />

      {/* Sun disk during spring thaw / open water */}
      {isThawingSun && (
        <g transform={`translate(308, ${point.airTempC >= 12 ? 22 : 25})`}>
          <circle r={16} fill="#FDE68A" fillOpacity={0.45} />
          <circle r={9.5} fill="#F59E0B" fillOpacity={0.85} />
        </g>
      )}

      {/* Animated snowfall during sub-zero winter decades */}
      {isSnowing && (
        <g>
          {SNOW_FLAKES.map((f, i) => {
            const fy = (f.yBase + animPhase * 52 * f.speed) % (waterSurfaceY - 4);
            const fx = f.x + Math.sin((animPhase + i * 0.2) * Math.PI * 2) * 4;
            return (
              <circle
                key={i}
                cx={fx}
                cy={fy}
                r={f.r}
                fill="#FFFFFF"
                fillOpacity={0.9}
              />
            );
          })}
        </g>
      )}

      {/* Water column */}
      <rect x={0} y={waterSurfaceY} width={W} height={H - waterSurfaceY} fill="url(#siceWaterGrad)" />

      {/* Gentle open-water surface ripples */}
      {!point.isIce && (
        <path
          d={wavePath}
          fill="none"
          stroke="#E0F2FE"
          strokeWidth={1.8}
          strokeOpacity={0.85}
        />
      )}

      {/* Ice slab */}
      {iceHeightPx > 0 && (
        <g>
          {isCracked ? (
            <>
              {/* Broken drifting spring ice floes */}
              <polygon
                points={`12,${iceTopY + 1} 102,${iceTopY + 2} 96,${iceTopY + iceHeightPx} 8,${iceTopY + iceHeightPx}`}
                fill={iceFill}
                fillOpacity={0.88}
                stroke="#0284C7"
                strokeWidth={0.9}
              />
              <polygon
                points={`114,${iceTopY + 3} 234,${iceTopY + 1} 226,${iceTopY + iceHeightPx} 122,${iceTopY + iceHeightPx}`}
                fill={iceFill}
                fillOpacity={0.85}
                stroke="#0284C7"
                strokeWidth={0.9}
              />
              <polygon
                points={`248,${iceTopY + 2} 348,${iceTopY + 3} 340,${iceTopY + iceHeightPx} 254,${iceTopY + iceHeightPx}`}
                fill={iceFill}
                fillOpacity={0.82}
                stroke="#0284C7"
                strokeWidth={0.9}
              />
              {/* Dark water fracture seams */}
              <line x1={146} y1={iceTopY + 2} x2={154} y2={iceTopY + iceHeightPx} stroke="#0369A1" strokeWidth={1.2} />
              <line x1={194} y1={iceTopY + 2} x2={187} y2={iceTopY + iceHeightPx} stroke="#0369A1" strokeWidth={1.2} />
              <line x1={292} y1={iceTopY + 3} x2={299} y2={iceTopY + iceHeightPx} stroke="#0369A1" strokeWidth={1.2} />
            </>
          ) : (
            <>
              <rect
                x={0}
                y={iceTopY}
                width={W}
                height={iceHeightPx}
                fill={iceFill}
                fillOpacity={point.iceStructure === 'clear' ? 0.78 : 0.92}
              />
              {/* Subtle internal stratification line for layered/white snow ice */}
              {(point.iceStructure === 'layered' || point.iceStructure === 'white_snow') && iceHeightPx >= 11 && (
                <line
                  x1={0}
                  y1={iceTopY + iceHeightPx * 0.42}
                  x2={W}
                  y2={iceTopY + iceHeightPx * 0.42}
                  stroke="#FFFFFF"
                  strokeOpacity={0.65}
                  strokeDasharray="6 4"
                  strokeWidth={1}
                />
              )}
              <line
                x1={0}
                y1={iceTopY + iceHeightPx}
                x2={W}
                y2={iceTopY + iceHeightPx}
                stroke="#E0F2FE"
                strokeWidth={1}
                strokeOpacity={0.65}
              />
            </>
          )}
        </g>
      )}

      {/* Snow blanket drifting above ice (split cleanly onto floes during spring breakup) */}
      {snowHeightPx > 0 &&
        (isCracked ? (
          <g fill="url(#siceSnowGrad)" stroke="#CBD5E1" strokeWidth={0.6}>
            <path d={`M 14 ${iceTopY + 1} L 14 ${snowTopY + 3} Q 54 ${snowTopY}, 98 ${snowTopY + 3} L 100 ${iceTopY + 2} Z`} />
            <path d={`M 118 ${iceTopY + 2} L 118 ${snowTopY + 4} Q 176 ${snowTopY + 1}, 230 ${snowTopY + 4} L 232 ${iceTopY + 1} Z`} />
            <path d={`M 252 ${iceTopY + 2} L 252 ${snowTopY + 4} Q 298 ${snowTopY + 1}, 344 ${snowTopY + 4} L 346 ${iceTopY + 3} Z`} />
          </g>
        ) : (
          <path
            d={`M 0 ${iceTopY + 0.5} L 0 ${snowTopY + 1.5} Q 52 ${snowTopY - 2.5}, 115 ${snowTopY + 1.2} T 245 ${snowTopY - 1.5} Q 305 ${snowTopY + 2}, 360 ${snowTopY + 0.5} L 360 ${iceTopY + 0.5} Z`}
            fill="url(#siceSnowGrad)"
            stroke="#CBD5E1"
            strokeWidth={0.7}
          />
        ))}

      {/* Seabed silhouette */}
      <path d={bedPath} fill="#1E293B" fillOpacity={0.65} />

      {/* 10 cm safe-walk benchmark notch along right edge when ice exists */}
      {point.isIce && tick10Y < H - 24 && (
        <g>
          <line x1={W - 46} y1={tick10Y} x2={W - 4} y2={tick10Y} stroke="#10B981" strokeWidth={1.3} strokeDasharray="3 2" />
          <rect
            x={W - 38}
            y={tick10Y + 2}
            width={34}
            height={12}
            rx={3}
            fill="#0F172A"
            fillOpacity={0.74}
          />
          <text
            x={W - 21}
            y={tick10Y + 11}
            textAnchor="middle"
            fontSize="8.2"
            fontWeight="700"
            fill="#ECFDF5"
          >
            10 см
          </text>
        </g>
      )}

      {/* Crisp Phase Label (top-left) */}
      <rect
        x={8}
        y={8}
        width={point.phaseShortRu.length * 6.7 + 22}
        height={20}
        rx={6}
        fill="#FFFFFF"
        fillOpacity={0.93}
        stroke="#CBD5E1"
        strokeWidth={0.7}
      />
      <rect x={14} y={14} width={7} height={7} rx={2} fill={point.phaseHex} />
      <text x={25} y={21.5} fontSize="10" fontWeight="700" fill="#0F172A">
        {point.phaseShortRu}
      </text>

      {/* Temperature Badge (top-right) */}
      <rect
        x={W - 62}
        y={8}
        width={54}
        height={20}
        rx={6}
        fill="#FFFFFF"
        fillOpacity={0.93}
        stroke="#CBD5E1"
        strokeWidth={0.7}
      />
      <text
        x={W - 35}
        y={21.5}
        textAnchor="middle"
        fontSize="10"
        fontWeight="700"
        fill={point.airTempC < 0 ? '#0369A1' : point.airTempC > 0 ? '#B45309' : '#334155'}
      >
        {formatTempRu(point.airTempC)}C
      </text>

      {/* Bottom left inline water depth/status text */}
      <text x={10} y={H - 5} fontSize="9" fontWeight="600" fill="#E2E8F0">
        {point.isIce
          ? `${ICE_STRUCTURE_META[point.iceStructure].shortLabel} · ${formatCmRu(point.rawIceCm)}${point.snowCm >= 1 ? ` · снег ${Math.round(point.snowCm)} см` : ''}`
          : 'Открытая вода (без ледостава)'}
      </text>
    </svg>
  );
};

export const SeasonalIceTimelineCard: React.FC<SeasonalIceTimelineCardProps> = ({
  waterBody,
  weather,
  onApplyDecadeToCalculator,
}) => {
  const [snowRegime, setSnowRegime] = useState<WinterSnowRegime>('normal');
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<PlaySpeed>(1);
  const [animPhase, setAnimPhase] = useState<number>(0);

  const timeline = useMemo(
    () =>
      buildSeasonalIceTimeline({
        waterBody,
        weather,
        snowRegime,
      }),
    [waterBody, weather, snowRegime]
  );

  // Start on current decade (or peak winter if current decade is summer open water? Starting on current decade is honest & intuitive!)
  const [activeIndex, setActiveIndex] = useState<number>(() => timeline.currentDecadeIndex);
  const floatPosRef = useRef<number>(timeline.currentDecadeIndex);

  useEffect(() => {
    floatPosRef.current = activeIndex;
  }, [activeIndex]);

  // Reset cleanly on water body change
  useEffect(() => {
    setIsPlaying(false);
    setActiveIndex(timeline.currentDecadeIndex);
    floatPosRef.current = timeline.currentDecadeIndex;
  }, [waterBody.id, timeline.currentDecadeIndex]);

  // Smooth rAF animation loop when playing (full 36-decade winter->autumn cycle ~12s at 1x)
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;
      const decadesPerSec = 3.0 * speed;
      floatPosRef.current = (floatPosRef.current + dt * decadesPerSec) % 36;
      const nextIdx = Math.floor(floatPosRef.current);
      setActiveIndex((prev) => (prev === nextIdx ? prev : nextIdx));
      setAnimPhase((prev) => (prev + dt * 0.65 * speed) % 1);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, speed]);

  const activePoint = timeline.decades[Math.max(0, Math.min(35, activeIndex))];
  const chartMaxY = Math.max(
    18,
    Math.ceil(Math.max(timeline.maxRawIceCm, timeline.maxSnowCm, 14) / 10) * 10 + 4
  );

  const milestoneText = (idx: number | null) =>
    idx !== null ? timeline.decades[idx]?.shortLabel ?? '—' : 'не образуется';

  return (
    <div
      data-testid="seasonal-ice-card"
      data-active-decade={activePoint.index}
      data-playing={isPlaying ? 'true' : 'false'}
      data-snow-regime={snowRegime}
      className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-3 glare:border-2 glare:border-slate-950 dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
            <Snowflake className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
            <span>Сезонный ледостав и таяние по декадам</span>
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
            {ICE_FLOW_META[timeline.flowCondition].label} · ~{timeline.approxIceDays} дн. льда · пик{' '}
            {formatCmRu(timeline.maxRawIceCm)}
          </p>
        </div>

        {/* Winter Snow Regime Switcher */}
        <select
          aria-label="Снежность зимы"
          data-testid="seasonal-ice-snow-select"
          value={snowRegime}
          onChange={(e) => setSnowRegime(e.target.value as WinterSnowRegime)}
          className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          {(Object.keys(WINTER_SNOW_REGIME_META) as WinterSnowRegime[]).map((k) => (
            <option key={k} value={k}>
              {WINTER_SNOW_REGIME_META[k].shortLabel}
            </option>
          ))}
        </select>
      </div>

      {/* Animated SVG Cross-Section Stage */}
      <SeasonalIceCrossSectionSvg
        point={activePoint}
        maxIceScaleCm={Math.max(28, timeline.maxRawIceCm)}
        animPhase={animPhase}
        maxDepthM={waterBody.max_depth_m ?? 6}
      />

      {/* Playback Controls & Scrubber */}
      <div className="rounded-xl border border-slate-200/90 bg-slate-50/85 p-2.5 space-y-2 dark:border-slate-800 dark:bg-slate-800/50">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="seasonal-ice-play-btn"
              aria-label={isPlaying ? 'Поставить анимацию льда на паузу' : 'Запустить анимацию ледостава'}
              onClick={() => setIsPlaying((prev) => !prev)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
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
                  <span>Старт</span>
                </>
              )}
            </button>

            <button
              type="button"
              aria-label="Предыдущая декада"
              data-testid="seasonal-ice-prev-btn"
              onClick={() => {
                setIsPlaying(false);
                setActiveIndex((prev) => (prev + 35) % 36);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Следующая декада"
              data-testid="seasonal-ice-next-btn"
              onClick={() => {
                setIsPlaying(false);
                setActiveIndex((prev) => (prev + 1) % 36);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Speed selector */}
          <div
            className="flex items-center rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
            role="group"
            aria-label="Скорость анимации ледостава"
          >
            {SPEED_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                data-testid={`seasonal-ice-speed-${opt}`}
                onClick={() => setSpeed(opt)}
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold whitespace-nowrap ${
                  speed === opt
                    ? 'bg-sky-700 text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                {opt}×
              </button>
            ))}
          </div>
        </div>

        {/* Active decade title & scrubber */}
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span
              data-testid="seasonal-ice-decade-label"
              className="inline-flex items-center gap-1 font-bold text-slate-900 dark:text-slate-100"
            >
              <Calendar className="h-3 w-3 text-slate-500 shrink-0" aria-hidden="true" />
              <span>{activePoint.fullLabel}</span>
            </span>
            {onApplyDecadeToCalculator && (
              <button
                type="button"
                data-testid="seasonal-ice-apply-btn"
                onClick={() => onApplyDecadeToCalculator(activePoint)}
                className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-bold text-sky-700 hover:underline dark:text-sky-400"
              >
                <span>В калькулятор</span>
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </div>

          <input
            type="range"
            aria-label="Декада сезона"
            data-testid="seasonal-ice-scrubber"
            min={0}
            max={35}
            step={1}
            value={activeIndex}
            onChange={(e) => {
              setIsPlaying(false);
              setActiveIndex(Number(e.target.value));
            }}
            className="h-1.5 w-full cursor-pointer accent-sky-700"
          />

          <div className="flex justify-between font-mono text-[9px] text-slate-500 dark:text-slate-400">
            <span>Окт</span>
            <span>Ноя</span>
            <span>Дек</span>
            <span>Янв</span>
            <span>Фев</span>
            <span>Мар</span>
            <span>Апр</span>
            <span>Май</span>
            <span>Июн</span>
            <span>Июл</span>
            <span>Авг</span>
            <span>Сен</span>
          </div>
        </div>
      </div>

      {/* Active Decade Telemetry & Tip */}
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 space-y-2 dark:border-slate-800 dark:bg-slate-800/40">
        <div className="grid grid-cols-4 gap-1.5 text-center">
          <div>
            <div className="text-[9px] text-slate-500 dark:text-slate-400">Физ. лёд</div>
            <div
              data-testid="seasonal-ice-raw-cm"
              className="font-mono text-[11px] font-bold text-slate-900 dark:text-white tabular-nums"
            >
              {formatCmRu(activePoint.rawIceCm)}
            </div>
          </div>
          <div>
            <div className="text-[9px] text-slate-500 dark:text-slate-400">Несущий</div>
            <div className="font-mono text-[11px] font-bold text-teal-700 dark:text-teal-300 tabular-nums">
              {formatCmRu(activePoint.effectiveIceCm)}
            </div>
          </div>
          <div>
            <div className="text-[9px] text-slate-500 dark:text-slate-400">Снег</div>
            <div className="font-mono text-[11px] font-bold text-slate-700 dark:text-slate-200 tabular-nums">
              {formatCmRu(activePoint.snowCm)}
            </div>
          </div>
          <div>
            <div className="text-[9px] text-slate-500 dark:text-slate-400">Кислород</div>
            <div className="text-[11px] font-bold text-sky-800 dark:text-sky-300">
              {activePoint.oxygenLabelRu}
            </div>
          </div>
        </div>

        <p className="border-t border-slate-200/70 pt-1.5 text-[11px] leading-snug text-slate-700 dark:border-slate-700/70 dark:text-slate-300">
          <strong style={{ color: activePoint.phaseHex }}>{activePoint.phaseLabelRu}:</strong>{' '}
          {activePoint.fishingTip}
        </p>
      </div>

      {/* 36-Decade Recharts Curve */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-600 dark:text-slate-400">
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            Годовой ход льда и снега (36 декад)
          </span>
          <span>
            <span className="font-semibold text-sky-600">■</span> лёд ·{' '}
            <span className="font-semibold text-teal-700 dark:text-teal-400">---</span> несущ. ·{' '}
            <span className="font-semibold text-slate-500">···</span> снег
          </span>
        </div>

        <div className="h-[170px] w-full" data-testid="seasonal-ice-chart">
          <ResponsiveContainer width="100%" height={165}>
            <ComposedChart
              data={timeline.decades}
              margin={{ top: 8, right: 6, left: -18, bottom: 0 }}
              onClick={(state) => {
                if (state && typeof state.activeTooltipIndex === 'number') {
                  setIsPlaying(false);
                  setActiveIndex(state.activeTooltipIndex);
                }
              }}
            >
              <defs>
                <linearGradient id="siceChartArea" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0EA5E9" stopOpacity={0.34} />
                  <stop offset="95%" stopColor="#0284C7" stopOpacity={0.05} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" strokeOpacity={0.45} />
              <XAxis
                dataKey="shortLabel"
                interval={2}
                tickFormatter={(val: string) => val.split(' ')[0]}
                tick={{ fontSize: 9, fill: '#64748B' }}
                axisLine={{ stroke: '#CBD5E1' }}
                tickLine={false}
              />
              <YAxis
                domain={[0, chartMaxY]}
                tickFormatter={(v) => `${v}`}
                tick={{ fontSize: 9, fill: '#64748B' }}
                axisLine={false}
                tickLine={false}
              />
              <ReferenceLine y={10} stroke="#059669" strokeDasharray="4 3" strokeWidth={1.1} />
              <ReferenceLine
                x={activePoint.shortLabel}
                stroke="#F59E0B"
                strokeWidth={2}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const pt = payload[0].payload as SeasonalIceDecadePoint;
                  return (
                    <div className="rounded-xl border border-slate-200 bg-white/95 px-2.5 py-2 text-[10px] shadow-md dark:border-slate-700 dark:bg-slate-900/95">
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {pt.shortLabel} · воздух {formatTempRu(pt.airTempC)}C
                      </div>
                      <div className="mt-0.5 font-mono text-sky-700 dark:text-sky-300 tabular-nums">
                        Лёд физ.: {formatCmRu(pt.rawIceCm)}
                      </div>
                      <div className="font-mono text-teal-700 dark:text-teal-300 tabular-nums">
                        Несущий: {formatCmRu(pt.effectiveIceCm)}
                      </div>
                      <div className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                        Снег: {formatCmRu(pt.snowCm)}
                      </div>
                      <div className="mt-0.5 font-semibold" style={{ color: pt.phaseHex }}>
                        {pt.phaseShortRu}
                      </div>
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="rawIceCm"
                stroke="#0284C7"
                strokeWidth={2}
                fill="url(#siceChartArea)"
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="effectiveIceCm"
                stroke="#0F766E"
                strokeWidth={1.8}
                strokeDasharray="4 3"
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="snowCm"
                stroke="#64748B"
                strokeWidth={1.3}
                strokeDasharray="2 2"
                dot={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Key Hydrological Milestones (2x2 clean grid) */}
      <div className="grid grid-cols-2 gap-1.5 text-[10px]" data-testid="seasonal-ice-milestones">
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="text-slate-500 dark:text-slate-400">Становление</div>
          <div className="mt-0.5 font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {milestoneText(timeline.freezeUpIndex)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="text-slate-500 dark:text-slate-400">Пешком ≥ 10 см</div>
          <div className="mt-0.5 font-mono font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
            {timeline.safeSoloIndex !== null
              ? `${milestoneText(timeline.safeSoloIndex)} (~${timeline.approxSafeWalkDays} дн.)`
              : 'не достигает'}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="text-slate-500 dark:text-slate-400">Пик толщины</div>
          <div className="mt-0.5 font-mono font-bold text-sky-800 dark:text-sky-300 tabular-nums">
            {timeline.peakIceIndex !== null
              ? `${milestoneText(timeline.peakIceIndex)} · ${formatCmRu(timeline.maxRawIceCm)}`
              : '—'}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="text-slate-500 dark:text-slate-400">Очищение ото льда</div>
          <div className="mt-0.5 font-mono font-bold text-amber-700 dark:text-amber-300 tabular-nums">
            {milestoneText(timeline.iceFreeIndex)}
          </div>
        </div>
      </div>
    </div>
  );
};
