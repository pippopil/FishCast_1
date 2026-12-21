import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Car,
  ChevronDown,
  ChevronUp,
  Footprints,
  Minus,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Snowflake,
  Users,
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
  deriveDefaultIceInputs,
  ICE_FLOW_META,
  ICE_STRUCTURE_META,
  simulateIceGrowthAndSafety,
  SNOW_DENSITY_META,
  type IceDayPoint,
  type IceFlowCondition,
  type IceLoadAllowance,
  type IceSafetyInputs,
  type IceSafetyLevel,
  type IceStructureType,
  type SnowDensityType,
} from '../lib/iceSafety';
import type { BiteForecastResponse, WaterBody, WeatherSnapshot } from '../lib/types';

export interface AppliedIceDecadePayload {
  nonce: number;
  initialIceCm: number;
  snowDepthCm: number;
  iceStructure: IceStructureType;
  airTempC: number;
  label: string;
}

interface IceSafetyCalculatorCardProps {
  waterBody: WaterBody;
  weather: WeatherSnapshot | null;
  forecast: BiteForecastResponse | null;
  externalApply?: AppliedIceDecadePayload | null;
}

const STORAGE_PREFIX = 'fishcast_ice_calc_v1:';

interface StoredIceOverride {
  initialIceCm: number;
  snowDepthCm: number;
  snowDensity: SnowDensityType;
  iceStructure: IceStructureType;
  flowCondition: IceFlowCondition;
  forecastDays: 7 | 14;
  dailyTempsC: number[];
}

function readStoredOverride(waterBodyId: string): StoredIceOverride | null {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${waterBodyId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredIceOverride>;
    if (
      typeof parsed.initialIceCm !== 'number' ||
      typeof parsed.snowDepthCm !== 'number' ||
      !Array.isArray(parsed.dailyTempsC)
    ) {
      return null;
    }
    return {
      initialIceCm: parsed.initialIceCm,
      snowDepthCm: parsed.snowDepthCm,
      snowDensity:
        parsed.snowDensity === 'fluffy' ||
        parsed.snowDensity === 'compacted' ||
        parsed.snowDensity === 'wet'
          ? parsed.snowDensity
          : 'compacted',
      iceStructure:
        parsed.iceStructure === 'clear' ||
        parsed.iceStructure === 'layered' ||
        parsed.iceStructure === 'white_snow' ||
        parsed.iceStructure === 'spring_porous'
          ? parsed.iceStructure
          : 'clear',
      flowCondition:
        parsed.flowCondition === 'calm' ||
        parsed.flowCondition === 'mild_current' ||
        parsed.flowCondition === 'strong_current' ||
        parsed.flowCondition === 'springs'
          ? parsed.flowCondition
          : 'calm',
      forecastDays: parsed.forecastDays === 14 ? 14 : 7,
      dailyTempsC: parsed.dailyTempsC.filter((t) => typeof t === 'number' && Number.isFinite(t)),
    };
  } catch {
    return null;
  }
}

function writeStoredOverride(waterBodyId: string, data: StoredIceOverride | null): void {
  try {
    if (!data) {
      window.localStorage.removeItem(`${STORAGE_PREFIX}${waterBodyId}`);
    } else {
      window.localStorage.setItem(`${STORAGE_PREFIX}${waterBodyId}`, JSON.stringify(data));
    }
  } catch {
    // Ignore storage quota errors in restricted WebViews
  }
}

const SAFETY_STYLES: Record<
  IceSafetyLevel,
  { container: string; accentText: string; badge: string; icon: 'danger' | 'warn' | 'ok' }
> = {
  danger: {
    container: 'border-rose-300 bg-rose-50/90 dark:border-rose-900/70 dark:bg-rose-950/35',
    accentText: 'text-rose-800 dark:text-rose-200',
    badge: 'bg-rose-700 text-white',
    icon: 'danger',
  },
  caution_solo: {
    container: 'border-amber-300 bg-amber-50/90 dark:border-amber-900/70 dark:bg-amber-950/35',
    accentText: 'text-amber-900 dark:text-amber-200',
    badge: 'bg-amber-600 text-white',
    icon: 'warn',
  },
  safe_solo: {
    container: 'border-teal-300 bg-teal-50/90 dark:border-teal-900/70 dark:bg-teal-950/35',
    accentText: 'text-teal-900 dark:text-teal-200',
    badge: 'bg-teal-700 text-white',
    icon: 'ok',
  },
  safe_group: {
    container: 'border-emerald-300 bg-emerald-50/90 dark:border-emerald-900/70 dark:bg-emerald-950/35',
    accentText: 'text-emerald-900 dark:text-emerald-200',
    badge: 'bg-emerald-700 text-white',
    icon: 'ok',
  },
  safe_snowmobile: {
    container: 'border-sky-300 bg-sky-50/90 dark:border-sky-900/70 dark:bg-sky-950/35',
    accentText: 'text-sky-900 dark:text-sky-200',
    badge: 'bg-sky-700 text-white',
    icon: 'ok',
  },
  safe_vehicle: {
    container: 'border-indigo-300 bg-indigo-50/90 dark:border-indigo-900/70 dark:bg-indigo-950/35',
    accentText: 'text-indigo-900 dark:text-indigo-200',
    badge: 'bg-indigo-700 text-white',
    icon: 'ok',
  },
};

function LoadIcon({ id }: { id: IceLoadAllowance['id'] }) {
  if (id === 'solo') return <Footprints className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  if (id === 'group') return <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  if (id === 'snowmobile') return <Snowflake className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  return <Car className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

function formatCmRu(val: number): string {
  return `${val.toFixed(1).replace('.', ',')} см`;
}

function formatTempRu(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toFixed(Math.abs(rounded % 1) >= 0.05 ? 1 : 0).replace('.', ',')}°`;
}

export const IceSafetyCalculatorCard: React.FC<IceSafetyCalculatorCardProps> = ({
  waterBody,
  weather,
  forecast,
  externalApply = null,
}) => {
  const defaultInputs = useMemo(
    () =>
      deriveDefaultIceInputs({
        waterBody,
        weather,
        forecast,
        forecastDays: 7,
      }),
    [waterBody, weather, forecast]
  );

  const [inputs, setInputs] = useState<IceSafetyInputs>(() => {
    const saved = readStoredOverride(waterBody.id);
    if (!saved) return defaultInputs;
    const base14 = deriveDefaultIceInputs({
      waterBody,
      weather,
      forecast,
      forecastDays: saved.forecastDays,
    });
    const mergedTemps = Array.from({ length: saved.forecastDays }, (_, i) =>
      i < saved.dailyTempsC.length ? saved.dailyTempsC[i] : base14.dailyTempsC[i]
    );
    return {
      ...base14,
      initialIceCm: saved.initialIceCm,
      snowDepthCm: saved.snowDepthCm,
      snowDensity: saved.snowDensity,
      iceStructure: saved.iceStructure,
      flowCondition: saved.flowCondition,
      forecastDays: saved.forecastDays,
      dailyTempsC: mergedTemps,
      dataSourceLabel: 'Ручные параметры (сохранено)',
    };
  });

  const [isCustomized, setIsCustomized] = useState<boolean>(() => Boolean(readStoredOverride(waterBody.id)));
  const [tempsEditorOpen, setTempsEditorOpen] = useState<boolean>(false);

  // Sync cleanly when switching water bodies
  useEffect(() => {
    const saved = readStoredOverride(waterBody.id);
    if (saved) {
      const base = deriveDefaultIceInputs({
        waterBody,
        weather,
        forecast,
        forecastDays: saved.forecastDays,
      });
      const mergedTemps = Array.from({ length: saved.forecastDays }, (_, i) =>
        i < saved.dailyTempsC.length ? saved.dailyTempsC[i] : base.dailyTempsC[i]
      );
      setInputs({
        ...base,
        initialIceCm: saved.initialIceCm,
        snowDepthCm: saved.snowDepthCm,
        snowDensity: saved.snowDensity,
        iceStructure: saved.iceStructure,
        flowCondition: saved.flowCondition,
        forecastDays: saved.forecastDays,
        dailyTempsC: mergedTemps,
        dataSourceLabel: 'Ручные параметры (сохранено)',
      });
      setIsCustomized(true);
    } else {
      setInputs(defaultInputs);
      setIsCustomized(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waterBody.id]);

  // Refresh weather-derived baseline if user has not customized inputs yet
  useEffect(() => {
    if (!isCustomized) {
      setInputs(defaultInputs);
    }
  }, [defaultInputs, isCustomized]);

  // Apply decade snapshot pushed from SeasonalIceTimelineCard
  useEffect(() => {
    if (!externalApply) return;
    setInputs((prev) => {
      const next: IceSafetyInputs = {
        ...prev,
        initialIceCm: Math.round(Math.max(0, Math.min(50, externalApply.initialIceCm))),
        snowDepthCm: Math.round(Math.max(0, Math.min(60, externalApply.snowDepthCm))),
        iceStructure: externalApply.iceStructure,
        dailyTempsC: Array.from({ length: prev.forecastDays }, () => externalApply.airTempC),
        dataSourceLabel: `Из графика: ${externalApply.label}`,
      };
      setIsCustomized(true);
      writeStoredOverride(waterBody.id, {
        initialIceCm: next.initialIceCm,
        snowDepthCm: next.snowDepthCm,
        snowDensity: next.snowDensity,
        iceStructure: next.iceStructure,
        flowCondition: next.flowCondition,
        forecastDays: next.forecastDays,
        dailyTempsC: next.dailyTempsC,
      });
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalApply?.nonce]);

  const updateInputs = (updater: (prev: IceSafetyInputs) => IceSafetyInputs) => {
    setInputs((prev) => {
      const next = updater(prev);
      const tagged: IceSafetyInputs = {
        ...next,
        dataSourceLabel: 'Ручной расчёт',
      };
      setIsCustomized(true);
      writeStoredOverride(waterBody.id, {
        initialIceCm: tagged.initialIceCm,
        snowDepthCm: tagged.snowDepthCm,
        snowDensity: tagged.snowDensity,
        iceStructure: tagged.iceStructure,
        flowCondition: tagged.flowCondition,
        forecastDays: tagged.forecastDays,
        dailyTempsC: tagged.dailyTempsC,
      });
      return tagged;
    });
  };

  const resetToWeather = () => {
    writeStoredOverride(waterBody.id, null);
    setIsCustomized(false);
    setInputs(defaultInputs);
  };

  const switchHorizon = (days: 7 | 14) => {
    const base = deriveDefaultIceInputs({
      waterBody,
      weather,
      forecast,
      forecastDays: days,
    });
    updateInputs((prev) => {
      const lastKnown =
        prev.dailyTempsC.length > 0 ? prev.dailyTempsC[prev.dailyTempsC.length - 1] : base.dailyTempsC[0];
      const nextTemps = Array.from({ length: days }, (_, i) => {
        if (i < prev.dailyTempsC.length) return prev.dailyTempsC[i];
        return isCustomized ? lastKnown : base.dailyTempsC[i];
      });
      return {
        ...prev,
        forecastDays: days,
        dailyTempsC: nextTemps,
        dayLabels: base.dayLabels,
        dayDates: base.dayDates,
      };
    });
  };

  const applyScenario = (mode: 'bare_frost' | 'snow_blanket' | 'thaw' | 'clear_now') => {
    if (mode === 'bare_frost') {
      updateInputs((prev) => ({
        ...prev,
        snowDepthCm: 0,
        iceStructure: 'clear',
        dailyTempsC: prev.dailyTempsC.map(() => -14),
      }));
    } else if (mode === 'snow_blanket') {
      updateInputs((prev) => ({
        ...prev,
        snowDepthCm: 25,
        snowDensity: 'fluffy',
        dailyTempsC: prev.dailyTempsC.map(() => -10),
      }));
    } else if (mode === 'thaw') {
      updateInputs((prev) => ({
        ...prev,
        snowDepthCm: Math.max(4, prev.snowDepthCm),
        snowDensity: 'wet',
        iceStructure: prev.initialIceCm > 0 ? 'spring_porous' : 'layered',
        dailyTempsC: prev.dailyTempsC.map((_, i) => (i < 3 ? 3 : 4)),
      }));
    } else {
      updateInputs((prev) => ({
        ...prev,
        snowDepthCm: 0,
      }));
    }
  };

  const result = useMemo(
    () => simulateIceGrowthAndSafety({ waterBody, inputs }),
    [waterBody, inputs]
  );

  const style = SAFETY_STYLES[result.safetyLevel];
  const snowBarPx = result.finalSnowCm > 0 ? Math.min(40, Math.max(22, Math.round(16 + result.finalSnowCm * 0.65))) : 0;
  const iceBarPx = result.finalRawIceCm > 0 ? Math.min(54, Math.max(24, Math.round(18 + result.finalRawIceCm * 0.9))) : 24;
  const chartMaxY = Math.max(
    18,
    Math.ceil(
      Math.max(
        result.finalRawIceCm,
        ...result.days.map((d) => d.rawIceCm),
        12
      ) / 5
    ) * 5 + 2
  );

  return (
    <div
      data-testid="ice-safety-card"
      data-safety-level={result.safetyLevel}
      className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-3 glare:border-2 glare:border-slate-950 dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
            <Snowflake className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
            <span>Толщина и безопасность льда</span>
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
            {ICE_FLOW_META[inputs.flowCondition].label} · {inputs.dataSourceLabel}
          </p>
        </div>

        {isCustomized && (
          <button
            type="button"
            data-testid="ice-reset-btn"
            onClick={resetToWeather}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>К погоде</span>
          </button>
        )}
      </div>

      {/* Verdict Banner */}
      <div
        data-testid="ice-safety-verdict"
        className={`rounded-xl border p-3 ${style.container}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className={`inline-flex items-center gap-1.5 text-xs font-bold ${style.accentText}`}>
              {style.icon === 'danger' ? (
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : style.icon === 'warn' ? (
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{result.verdictTitle}</span>
            </div>
            <p className="mt-1 text-[11px] leading-snug text-slate-700 dark:text-slate-200">
              {result.verdictDescription}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <div
              data-testid="ice-effective-cm"
              className={`font-mono text-lg font-extrabold leading-none tabular-nums ${style.accentText}`}
            >
              {formatCmRu(result.finalEffectiveIceCm)}
            </div>
            <div className="mt-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300">
              несущая
            </div>
          </div>
        </div>

        {/* Metrics Strip */}
        <div className="mt-2.5 grid grid-cols-3 gap-1.5 border-t border-slate-900/10 pt-2 text-[10px] dark:border-white/10">
          <div>
            <div className="text-slate-600 dark:text-slate-400">Физический лёд</div>
            <div
              data-testid="ice-raw-cm"
              className="font-mono text-xs font-bold text-slate-900 dark:text-white tabular-nums"
            >
              {formatCmRu(result.finalRawIceCm)}
            </div>
          </div>
          <div>
            <div className="text-slate-600 dark:text-slate-400">
              За {inputs.forecastDays} дн.
            </div>
            <div className="font-mono text-xs font-bold text-slate-900 dark:text-white tabular-nums">
              {result.totalDeltaCm >= 0 ? '+' : ''}
              {result.totalDeltaCm.toFixed(1).replace('.', ',')} см
            </div>
          </div>
          <div>
            <div className="text-slate-600 dark:text-slate-400">
              {result.totalFdd >= result.totalThawDegreeDays ? 'ГСОМ (мороз)' : 'Сумма тепла'}
            </div>
            <div className="font-mono text-xs font-bold text-slate-900 dark:text-white tabular-nums">
              {result.totalFdd >= result.totalThawDegreeDays
                ? `−${result.totalFdd.toFixed(0)}°·дн`
                : `+${result.totalThawDegreeDays.toFixed(0)}°·дн`}
            </div>
          </div>
        </div>
      </div>

      {/* Visual Snow + Ice + Water Stratification Cutaway */}
      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
          <span>Разрез покрова (к {inputs.forecastDays}-му дню)</span>
          <span className="font-mono tabular-nums">
            коэф. прочности {Math.round(result.combinedSafetyFactor * 100)}%
          </span>
        </div>
        <div className="flex flex-col">
          {/* Snow layer */}
          {snowBarPx > 0 && (
            <div
              style={{ height: `${snowBarPx}px` }}
              className="flex items-center justify-between border-b border-slate-200 bg-slate-100 px-2.5 text-[10px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-200 dark:text-slate-900"
            >
              <span>Снег ({SNOW_DENSITY_META[inputs.snowDensity].label.toLowerCase()})</span>
              <span className="font-mono tabular-nums">{formatCmRu(result.finalSnowCm)}</span>
            </div>
          )}
          {/* Ice slab */}
          <div
            style={{ height: `${Math.max(22, iceBarPx)}px` }}
            className={`flex items-center justify-between px-2.5 text-[10px] font-bold ${
              inputs.iceStructure === 'white_snow' || inputs.iceStructure === 'spring_porous'
                ? 'bg-sky-200 text-sky-950 dark:bg-sky-300/80 dark:text-slate-950'
                : 'bg-sky-400/75 text-slate-950 dark:bg-sky-500/70 dark:text-white'
            }`}
          >
            <span>
              {result.finalRawIceCm > 0
                ? ICE_STRUCTURE_META[inputs.iceStructure].shortLabel
                : 'Открытая вода'}
            </span>
            <span className="font-mono tabular-nums">{formatCmRu(result.finalRawIceCm)}</span>
          </div>
          {/* Water beneath */}
          <div className="flex h-6 items-center justify-between bg-sky-900 px-2.5 text-[10px] font-medium text-sky-100">
            <span>Вода подо льдом ~0…+4°C</span>
            <span className="font-mono tabular-nums">
              {result.estimatedDaysToSafeSolo !== null
                ? `10 см на ${result.estimatedDaysToSafeSolo}-й дн.`
                : result.finalEffectiveIceCm < 10
                  ? 'недост. 10 см'
                  : 'устойчиво'}
            </span>
          </div>
        </div>
      </div>

      {/* Load Allowance Grid */}
      <div className="grid grid-cols-2 gap-1.5" data-testid="ice-loads-grid">
        {result.loads.map((load) => (
          <div
            key={load.id}
            className="flex flex-col gap-1 rounded-xl border border-slate-200/90 bg-slate-50/70 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/50"
          >
            <div className="flex items-center justify-between gap-1.5 min-w-0">
              <div className="flex items-center gap-1 min-w-0 text-[10px] font-semibold text-slate-800 dark:text-slate-100">
                <LoadIcon id={load.id} />
                <span className="truncate">
                  {load.id === 'solo'
                    ? '1 рыбак'
                    : load.id === 'group'
                      ? 'Группа 3–5 чел.'
                      : load.id === 'snowmobile'
                        ? 'Снегоход'
                        : 'Легковой авто'}
                </span>
              </div>
              <span
                className={`shrink-0 rounded-md px-1.5 py-0.5 text-[9px] font-bold whitespace-nowrap ${
                  load.status === 'allowed'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                    : load.status === 'risk'
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                      : 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                }`}
              >
                {load.statusLabel}
              </span>
            </div>
            <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
              от {load.requiredCm} см несущ.
            </div>
          </div>
        ))}
      </div>

      {/* Quick Scenarios */}
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-0.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
          Сценарий:
        </span>
        <button
          type="button"
          data-testid="ice-preset-bare-frost"
          onClick={() => applyScenario('bare_frost')}
          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          Мороз −14° без снега
        </button>
        <button
          type="button"
          data-testid="ice-preset-snow-blanket"
          onClick={() => applyScenario('snow_blanket')}
          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          Снег 25 см
        </button>
        <button
          type="button"
          data-testid="ice-preset-thaw"
          onClick={() => applyScenario('thaw')}
          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          Оттепель +4°
        </button>
      </div>

      {/* Core Interactive Sliders */}
      <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
            <div className="flex justify-between">
              <span>Стартовая толщина льда</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                {Math.round(inputs.initialIceCm)} см
              </span>
            </div>
            <input
              type="range"
              aria-label="Стартовая толщина льда, см"
              data-testid="ice-initial-slider"
              min={0}
              max={50}
              step={1}
              value={inputs.initialIceCm}
              onChange={(e) =>
                updateInputs((prev) => ({ ...prev, initialIceCm: Number(e.target.value) }))
              }
              className="h-1.5 w-full cursor-pointer accent-sky-700"
            />
          </label>

          <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
            <div className="flex justify-between">
              <span>Толщина снежного покрова</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                {Math.round(inputs.snowDepthCm)} см
              </span>
            </div>
            <input
              type="range"
              aria-label="Толщина снежного покрова, см"
              data-testid="ice-snow-slider"
              min={0}
              max={60}
              step={1}
              value={inputs.snowDepthCm}
              onChange={(e) =>
                updateInputs((prev) => ({ ...prev, snowDepthCm: Number(e.target.value) }))
              }
              className="h-1.5 w-full cursor-pointer accent-teal-600"
            />
          </label>
        </div>

        {/* Selectors row (full-width structure select + 2-col snow/flow so labels never truncate) */}
        <div className="space-y-2">
          <label className="block space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
            <span className="block">Структура льда</span>
            <select
              aria-label="Структура льда"
              data-testid="ice-structure-select"
              value={inputs.iceStructure}
              onChange={(e) =>
                updateInputs((prev) => ({
                  ...prev,
                  iceStructure: e.target.value as IceStructureType,
                }))
              }
              className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {(Object.keys(ICE_STRUCTURE_META) as IceStructureType[]).map((key) => (
                <option key={key} value={key}>
                  {ICE_STRUCTURE_META[key].label}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
              <span className="block">Плотность снега</span>
              <select
                aria-label="Плотность снега"
                data-testid="ice-snow-density-select"
                value={inputs.snowDensity}
                onChange={(e) =>
                  updateInputs((prev) => ({
                    ...prev,
                    snowDensity: e.target.value as SnowDensityType,
                  }))
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {(Object.keys(SNOW_DENSITY_META) as SnowDensityType[]).map((key) => (
                  <option key={key} value={key}>
                    {SNOW_DENSITY_META[key].label}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
              <span className="block">Участок / течение</span>
              <select
                aria-label="Условия течения"
                data-testid="ice-flow-select"
                value={inputs.flowCondition}
                onChange={(e) =>
                  updateInputs((prev) => ({
                    ...prev,
                    flowCondition: e.target.value as IceFlowCondition,
                  }))
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {(Object.keys(ICE_FLOW_META) as IceFlowCondition[]).map((key) => (
                  <option key={key} value={key}>
                    {ICE_FLOW_META[key].label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* Horizon Toggle & Daily Temperature Editor Disclosure */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2 dark:border-slate-700/80">
          <button
            type="button"
            data-testid="ice-temps-toggle-btn"
            aria-expanded={tempsEditorOpen}
            onClick={() => setTempsEditorOpen((prev) => !prev)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-800 hover:underline dark:text-sky-300"
          >
            {tempsEditorOpen ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              Суточные температуры (ср. {formatTempRu(result.avgAirTempC)})
            </span>
          </button>

          <div className="flex items-center rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
            {([7, 14] as const).map((h) => (
              <button
                key={h}
                type="button"
                data-testid={`ice-horizon-${h}`}
                onClick={() => switchHorizon(h)}
                className={`rounded-md px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
                  inputs.forecastDays === h
                    ? 'bg-sky-700 text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                {h} дн.
              </button>
            ))}
          </div>
        </div>

        {tempsEditorOpen && (
          <div
            data-testid="ice-daily-temps-editor"
            className="grid grid-cols-2 gap-1.5 pt-1"
          >
            {inputs.dailyTempsC.slice(0, inputs.forecastDays).map((temp, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-1 rounded-lg border border-slate-200 bg-white px-1.5 py-1 dark:border-slate-700 dark:bg-slate-900"
              >
                <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  {inputs.dayLabels[idx] ?? `Д${idx + 1}`}
                </span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    aria-label={`Понизить температуру дня ${idx + 1}`}
                    onClick={() =>
                      updateInputs((prev) => {
                        const next = [...prev.dailyTempsC];
                        next[idx] = Math.max(-40, Math.round((next[idx] - 1) * 10) / 10);
                        return { ...prev, dailyTempsC: next };
                      })
                    }
                    className="flex h-5 w-5 items-center justify-center rounded bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Minus className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <span
                    data-testid={`ice-day-temp-${idx}`}
                    className={`min-w-[34px] text-center font-mono text-[10px] font-bold tabular-nums ${
                      temp < 0
                        ? 'text-sky-700 dark:text-sky-300'
                        : temp > 0
                          ? 'text-rose-700 dark:text-rose-300'
                          : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {formatTempRu(temp)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Повысить температуру дня ${idx + 1}`}
                    onClick={() =>
                      updateInputs((prev) => {
                        const next = [...prev.dailyTempsC];
                        next[idx] = Math.min(30, Math.round((next[idx] + 1) * 10) / 10);
                        return { ...prev, dailyTempsC: next };
                      })
                    }
                    className="flex h-5 w-5 items-center justify-center rounded bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Dynamics Chart (Physical vs Load-Bearing Thickness + Safe Thresholds) */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-600 dark:text-slate-400">
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            Динамика толщины льда, см
          </span>
          <span>
            <span className="font-semibold text-sky-700 dark:text-sky-400">■</span> физ. ·{' '}
            <span className="font-semibold text-teal-700 dark:text-teal-400">---</span> несущ. ·{' '}
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">10 см</span> норма
          </span>
        </div>

        <div className="h-[185px] w-full" data-testid="ice-safety-chart">
          <ResponsiveContainer width="100%" height={180}>
            <ComposedChart data={result.days} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
              <defs>
                <linearGradient id="iceRawFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0EA5E9" stopOpacity={0.34} />
                  <stop offset="95%" stopColor="#0284C7" stopOpacity={0.08} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" strokeOpacity={0.45} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10, fill: '#64748B' }}
                axisLine={{ stroke: '#CBD5E1' }}
                tickLine={false}
              />
              <YAxis
                domain={[0, chartMaxY]}
                tickFormatter={(v) => `${v} см`}
                tick={{ fontSize: 10, fill: '#64748B' }}
                axisLine={false}
                tickLine={false}
              />
              <ReferenceLine
                y={7}
                stroke="#DC2626"
                strokeDasharray="3 3"
                strokeWidth={1.2}
              />
              <ReferenceLine
                y={10}
                stroke="#059669"
                strokeDasharray="4 3"
                strokeWidth={1.4}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const pt = payload[0].payload as IceDayPoint;
                  return (
                    <div className="rounded-xl border border-slate-200 bg-white/95 px-2.5 py-2 text-[10px] shadow-md dark:border-slate-700 dark:bg-slate-900/95">
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {pt.label} · воздух {formatTempRu(pt.airTempC)}C
                      </div>
                      <div className="mt-0.5 font-mono text-sky-700 dark:text-sky-300 tabular-nums">
                        Физический: {formatCmRu(pt.rawIceCm)} ({pt.dailyDeltaCm >= 0 ? '+' : ''}
                        {pt.dailyDeltaCm.toFixed(1).replace('.', ',')})
                      </div>
                      <div className="font-mono text-teal-700 dark:text-teal-300 tabular-nums">
                        Несущий: {formatCmRu(pt.effectiveIceCm)}
                      </div>
                      <div className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                        Снег: {formatCmRu(pt.snowCm)}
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
                fill="url(#iceRawFill)"
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="effectiveIceCm"
                stroke="#0F766E"
                strokeWidth={2.2}
                strokeDasharray="5 3"
                dot={{ r: 2.5, fill: '#0F766E' }}
                activeDot={{ r: 4.5, fill: '#F59E0B', stroke: '#FFFFFF', strokeWidth: 1.5 }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Water-body-specific warnings */}
      {result.warnings.length > 0 && (
        <ul className="space-y-1 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-[11px] leading-snug text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          {result.warnings.map((w, i) => (
            <li key={i} className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-600" aria-hidden="true" />
              <span>{w}</span>
            </li>
          ))}
        </ul>
      )}

      {/* Practical Safety Disclaimer */}
      <p className="inline-flex items-start gap-1.5 text-[10px] leading-snug text-slate-500 dark:text-slate-400">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" aria-hidden="true" />
        <span>
          Расчётная оценка по модели Стефана–Эштона. {result.verdictAction} Перед каждым шагом проверяйте лёд пешнёй.
        </span>
      </p>
    </div>
  );
};
