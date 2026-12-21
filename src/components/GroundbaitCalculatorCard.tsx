import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Droplets,
  FlaskConical,
  RotateCcw,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildGroundbaitCopyText,
  calculateGroundbaitRecipe,
  deriveDefaultGroundbaitInputs,
  GROUNDBAIT_FLOW_META,
  GROUNDBAIT_METHOD_META,
  GROUNDBAIT_SEASON_META,
  GROUNDBAIT_TARGET_META,
  type GroundbaitFlow,
  type GroundbaitFractionItem,
  type GroundbaitInputs,
  type GroundbaitMethod,
  type GroundbaitSeason,
  type GroundbaitTargetId,
} from '../lib/groundbaitCalc';
import type { WaterBody } from '../lib/types';

interface GroundbaitCalculatorCardProps {
  waterBody: WaterBody | null;
  liveWaterTempC?: number | null;
  selectedFishId?: string | null;
  month?: number;
  storageKey?: string;
}

const STORAGE_PREFIX = 'fishcast_groundbait_v1:';

function readStored(key: string): Partial<GroundbaitInputs> | null {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GroundbaitInputs>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeStored(key: string, val: GroundbaitInputs | null): void {
  try {
    if (!val) window.localStorage.removeItem(`${STORAGE_PREFIX}${key}`);
    else window.localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(val));
  } catch {
    // Ignore restricted WebView quota issues
  }
}

export const GroundbaitCalculatorCard: React.FC<GroundbaitCalculatorCardProps> = ({
  waterBody,
  liveWaterTempC = null,
  selectedFishId = null,
  month,
  storageKey,
}) => {
  const effectiveKey = storageKey ?? waterBody?.id ?? 'global';

  const defaultInputs = useMemo(
    () =>
      deriveDefaultGroundbaitInputs({
        waterBody,
        waterTempC: liveWaterTempC,
        speciesId: selectedFishId,
        month,
      }),
    [waterBody, liveWaterTempC, selectedFishId, month]
  );

  const [inputs, setInputs] = useState<GroundbaitInputs>(() => {
    const saved = readStored(effectiveKey);
    return saved ? { ...defaultInputs, ...saved } : defaultInputs;
  });
  const [isCustomized, setIsCustomized] = useState<boolean>(() => Boolean(readStored(effectiveKey)));
  const [copied, setCopied] = useState<boolean>(false);

  // Sync cleanly when water body changes
  useEffect(() => {
    const saved = readStored(effectiveKey);
    if (saved) {
      setInputs({ ...defaultInputs, ...saved });
      setIsCustomized(true);
    } else {
      setInputs(defaultInputs);
      setIsCustomized(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveKey]);

  // Keep synced with live water temp & species if user hasn't customized
  useEffect(() => {
    if (!isCustomized) {
      setInputs(defaultInputs);
    }
  }, [defaultInputs, isCustomized]);

  const update = (patch: Partial<GroundbaitInputs>) => {
    setInputs((prev) => {
      const next = { ...prev, ...patch };
      setIsCustomized(true);
      writeStored(effectiveKey, next);
      return next;
    });
  };

  const resetToLive = () => {
    writeStored(effectiveKey, null);
    setIsCustomized(false);
    setInputs(defaultInputs);
  };

  const recipe = useMemo(() => calculateGroundbaitRecipe(inputs), [inputs]);

  const handleCopy = async () => {
    const text = buildGroundbaitCopyText(inputs, recipe, waterBody?.name ?? waterBody?.display_label);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback: ignore silently in sandboxed iframe without clipboard permission
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      data-testid="groundbait-calc-card"
      data-temp-regime={recipe.tempRegimeKey}
      className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-3 glare:border-2 glare:border-slate-950 dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
            <FlaskConical className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
            <span>Калькулятор прикормки и ароматизаторов</span>
          </h3>
          <p className="mt-0.5 text-[11px] font-medium" style={{ color: recipe.tempRegimeHex }}>
            {recipe.tempRegimeLabel} · {inputs.waterTempC}°C · {GROUNDBAIT_SEASON_META[inputs.season].label}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {isCustomized && (
            <button
              type="button"
              data-testid="gb-reset-btn"
              aria-label="Сбросить к параметрам водоёма"
              onClick={resetToLive}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            data-testid="gb-copy-btn"
            onClick={() => void handleCopy()}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                <span>Готово</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" aria-hidden="true" />
                <span>Рецепт</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Season Quick Switcher */}
      <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
        {(['winter', 'spring', 'summer', 'autumn'] as GroundbaitSeason[]).map((s) => (
          <button
            key={s}
            type="button"
            data-testid={`gb-season-${s}`}
            onClick={() =>
              update({
                season: s,
                waterTempC: GROUNDBAIT_SEASON_META[s].defaultTempC,
                method: s === 'winter' ? 'winter_hole' : inputs.method === 'winter_hole' ? 'feeder' : inputs.method,
              })
            }
            className={`min-h-[30px] rounded-lg px-1.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
              inputs.season === s
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
            }`}
          >
            {GROUNDBAIT_SEASON_META[s].label}
          </button>
        ))}
      </div>

      {/* Core Controls */}
      <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/75 p-2.5 dark:border-slate-800 dark:bg-slate-800/45">
        {/* Target fish & method */}
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
            <span className="block">Целевая рыба</span>
            <select
              aria-label="Целевая рыба для прикормки"
              data-testid="gb-target-select"
              value={inputs.targetId}
              onChange={(e) => update({ targetId: e.target.value as GroundbaitTargetId })}
              className="w-full rounded-lg border border-slate-200 bg-white px-2 pr-6 py-1.5 text-[11px] font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {(Object.keys(GROUNDBAIT_TARGET_META) as GroundbaitTargetId[]).map((id) => (
                <option key={id} value={id} title={GROUNDBAIT_TARGET_META[id].label}>
                  {GROUNDBAIT_TARGET_META[id].shortLabel}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
            <span className="block">Способ ловли</span>
            <select
              aria-label="Способ ловли"
              data-testid="gb-method-select"
              value={inputs.method}
              onChange={(e) => update({ method: e.target.value as GroundbaitMethod })}
              className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {(Object.keys(GROUNDBAIT_METHOD_META) as GroundbaitMethod[]).map((id) => (
                <option key={id} value={id}>
                  {GROUNDBAIT_METHOD_META[id].label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Sliders: Water Temp & Dry Mix Kg */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
            <div className="flex justify-between">
              <span>Температура воды</span>
              <span
                className="font-mono font-bold tabular-nums"
                style={{ color: recipe.tempRegimeHex }}
              >
                {inputs.waterTempC}°C
              </span>
            </div>
            <input
              type="range"
              aria-label="Температура воды, °C"
              data-testid="gb-temp-slider"
              min={1}
              max={28}
              step={1}
              value={inputs.waterTempC}
              onChange={(e) => update({ waterTempC: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-sky-700"
            />
          </label>

          <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
            <div className="flex justify-between">
              <span>Сухая база</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                {inputs.dryMixKg.toFixed(1).replace('.', ',')} кг
              </span>
            </div>
            <input
              type="range"
              aria-label="Масса сухой базы, кг"
              data-testid="gb-weight-slider"
              min={0.5}
              max={6}
              step={0.5}
              value={inputs.dryMixKg}
              onChange={(e) => update({ dryMixKg: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-teal-600"
            />
          </label>
        </div>

        {/* Flow & Session */}
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
            <span className="block">Течение</span>
            <select
              aria-label="Сила течения"
              data-testid="gb-flow-select"
              value={inputs.waterFlow}
              onChange={(e) => update({ waterFlow: e.target.value as GroundbaitFlow })}
              className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {(Object.keys(GROUNDBAIT_FLOW_META) as GroundbaitFlow[]).map((id) => (
                <option key={id} value={id}>
                  {GROUNDBAIT_FLOW_META[id].label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
            <span className="block">Прозрачность воды</span>
            <select
              aria-label="Прозрачность воды"
              data-testid="gb-clarity-select"
              value={inputs.clarity}
              onChange={(e) =>
                update({ clarity: e.target.value as 'clear' | 'moderate' | 'murky' })
              }
              className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="clear">Прозрачная</option>
              <option value="moderate">Средняя</option>
              <option value="murky">Мутная</option>
            </select>
          </label>
        </div>
      </div>

      {/* Hero KPI Strip */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" data-testid="gb-kpi-strip">
        <div className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/60">
          <div className="inline-flex items-center gap-1 text-[10px] whitespace-nowrap text-slate-500 dark:text-slate-400">
            <Droplets className="h-3 w-3 shrink-0 text-sky-600" aria-hidden="true" />
            <span>Вода</span>
          </div>
          <div
            data-testid="gb-water-ml"
            className="mt-0.5 font-mono text-xs font-bold whitespace-nowrap text-sky-800 dark:text-sky-300 tabular-nums"
          >
            {recipe.waterMl} мл
          </div>
        </div>
        <div className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/60">
          <div className="text-[10px] whitespace-nowrap text-slate-500 dark:text-slate-400">Итого</div>
          <div className="mt-0.5 font-mono text-xs font-bold whitespace-nowrap text-slate-900 dark:text-white tabular-nums">
            ~{recipe.totalWetKg.toFixed(1).replace('.', ',')} кг
          </div>
        </div>
        <div className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/60">
          <div className="text-[10px] whitespace-nowrap text-slate-500 dark:text-slate-400">Арома</div>
          <div
            data-testid="gb-aroma-ml"
            className="mt-0.5 font-mono text-xs font-bold whitespace-nowrap text-amber-700 dark:text-amber-300 tabular-nums"
          >
            {recipe.aromaTotalMl} мл
          </div>
        </div>
        <div className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/60">
          <div className="text-[10px] whitespace-nowrap text-slate-500 dark:text-slate-400">Жив. корм</div>
          <div className="mt-0.5 font-mono text-xs font-bold whitespace-nowrap text-rose-700 dark:text-rose-300 tabular-nums">
            {recipe.animalG} г
          </div>
        </div>
      </div>

      {/* Fractions Chart + Exact Weight Breakdown */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-bold text-slate-900 dark:text-slate-100">
            Состав и фракции
          </span>
          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
            ~{recipe.feedRateGPerHour} г/ч
          </span>
        </div>

        <div className="h-[150px] w-full" data-testid="gb-fractions-chart">
          <ResponsiveContainer width="100%" height={145}>
            <BarChart
              data={recipe.fractions}
              layout="vertical"
              margin={{ top: 4, right: 14, left: 6, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#CBD5E1" strokeOpacity={0.45} />
              <XAxis
                type="number"
                domain={[0, (dataMax: number) => Math.max(40, Math.ceil(dataMax / 10) * 10)]}
                tickFormatter={(v) => `${v}%`}
                tick={{ fontSize: 9, fill: '#64748B' }}
                axisLine={{ stroke: '#CBD5E1' }}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="label"
                width={108}
                tick={{ fontSize: 10, fill: '#334155', fontWeight: 600 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const f = payload[0].payload as GroundbaitFractionItem;
                  return (
                    <div className="rounded-xl border border-slate-200 bg-white/95 px-2.5 py-2 text-[10px] shadow-md dark:border-slate-700 dark:bg-slate-900/95">
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {f.label} ({f.sizeNote})
                      </div>
                      <div className="mt-0.5 font-mono text-sky-700 dark:text-sky-300 tabular-nums">
                        {f.sharePct}% · {f.weightG} г
                      </div>
                    </div>
                  );
                }}
              />
              <Bar dataKey="sharePct" radius={[0, 6, 6, 0]} isAnimationActive={false}>
                {recipe.fractions.map((item) => (
                  <Cell key={item.id} fill={item.colorHex} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
          {recipe.fractions.map((f) => (
            <div key={f.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-sm"
                  style={{ backgroundColor: f.colorHex }}
                  aria-hidden="true"
                />
                <span className="truncate font-semibold text-slate-800 dark:text-slate-200">
                  {f.label}
                </span>
                <span className="hidden text-[10px] text-slate-500 sm:inline">{f.sizeNote}</span>
              </div>
              <span className="shrink-0 font-mono text-[11px] font-semibold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                {f.sharePct}% · {f.weightG} г
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Top Recommended Aromas */}
      <div className="space-y-1.5" data-testid="gb-aromas-list">
        <div className="text-[11px] font-bold text-slate-900 dark:text-slate-100">
          Лучшие ароматизаторы под {inputs.waterTempC}°C
        </div>
        <div className="space-y-1.5">
          {recipe.aromas.map((a, idx) => (
            <div
              key={a.id}
              className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/45"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[11px] font-bold text-slate-900 dark:text-slate-100">
                    {idx + 1}. {a.name}
                  </span>
                  <span className="ml-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                    ({a.baseLabel})
                  </span>
                </div>
                <span className="shrink-0 font-mono text-[11px] font-bold text-teal-700 dark:text-teal-300 tabular-nums whitespace-nowrap">
                  {a.totalDosageMl} мл · {a.score}%
                </span>
              </div>
              <p className="mt-0.5 text-[10px] leading-snug text-slate-600 dark:text-slate-300">
                {a.note} ({a.dosageMlPerKg} мл/кг)
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Color, Mechanics & Hydration Schedule */}
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 space-y-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-800/45">
        <div className="flex items-start gap-2">
          <span
            className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full border border-white/60"
            style={{ backgroundColor: recipe.recommendedColorHex }}
            aria-hidden="true"
          />
          <div className="text-slate-700 dark:text-slate-300">
            <strong className="text-slate-900 dark:text-slate-100">Цвет: </strong>
            {recipe.recommendedColor}
          </div>
        </div>
        <div className="text-slate-700 dark:text-slate-300">
          <strong className="text-slate-900 dark:text-slate-100">Механика: </strong>
          {recipe.mechanicsLabel} — {recipe.mechanicsNote}
        </div>
        <div className="border-t border-slate-200/70 pt-1.5 dark:border-slate-700/70">
          <div className="font-semibold text-slate-900 dark:text-slate-100">Схема замеса</div>
          <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-[10px] leading-snug text-slate-600 dark:text-slate-300">
            {recipe.mixingSteps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </div>
      </div>

      {/* Avoid Warnings */}
      {recipe.avoidNotes.length > 0 && (
        <ul className="space-y-1 rounded-xl border border-amber-200/80 bg-amber-50/75 px-2.5 py-2 text-[10px] leading-snug text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          {recipe.avoidNotes.map((w, i) => (
            <li key={i} className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-600" aria-hidden="true" />
              <span>{w}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
