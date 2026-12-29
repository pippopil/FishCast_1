import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Compass,
  Copy,
  Droplets,
  RotateCcw,
  Sparkles,
  Waves,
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
  buildLureAdvisorCopyText,
  inferLureAdvisorDefaults,
  LURE_CLARITY_META,
  LURE_FAMILY_META,
  LURE_FLOW_META,
  LURE_PREDATOR_META,
  recommendLuresByConditions,
  type LureAdvisorInputs,
  type LureClarity,
  type LureFamilyScore,
  type LureFilterFamily,
  type LureFlow,
  type LurePredator,
} from '../lib/lureAdvisor';
import type { FishSpecies, WaterBody } from '../lib/types';

interface LureAdvisorCardProps {
  waterBody: WaterBody | null;
  selectedSpecies?: FishSpecies | null;
  month?: number;
  storageKey?: string;
  compact?: boolean;
}

const STORAGE_PREFIX = 'fishcast_lure_advisor_v1:';

function readStored(key: string): Partial<LureAdvisorInputs> | null {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LureAdvisorInputs>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeStored(key: string, val: LureAdvisorInputs | null): void {
  try {
    if (!val) window.localStorage.removeItem(`${STORAGE_PREFIX}${key}`);
    else window.localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(val));
  } catch {
    // Ignore restricted WebView storage errors
  }
}

const FILTER_OPTIONS: { id: LureFilterFamily; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'wobbler', label: 'Воблеры' },
  { id: 'spoon_spinner', label: 'Блёсны' },
  { id: 'silicone', label: 'Силикон' },
];

export const LureAdvisorCard: React.FC<LureAdvisorCardProps> = ({
  waterBody,
  selectedSpecies = null,
  month,
  storageKey,
  compact = false,
}) => {
  const effectiveKey = storageKey ?? waterBody?.id ?? 'global';

  const defaultInputs = useMemo(
    () =>
      inferLureAdvisorDefaults({
        waterBody,
        species: selectedSpecies,
        month,
      }),
    [waterBody, selectedSpecies, month]
  );

  const [inputs, setInputs] = useState<LureAdvisorInputs>(() => {
    const stored = readStored(effectiveKey);
    return stored ? { ...defaultInputs, ...stored } : defaultInputs;
  });
  const [isCustom, setIsCustom] = useState<boolean>(() => Boolean(readStored(effectiveKey)));
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const stored = readStored(effectiveKey);
    if (stored) {
      setInputs({ ...defaultInputs, ...stored });
      setIsCustom(true);
    } else {
      setInputs(defaultInputs);
      setIsCustom(false);
    }
  }, [effectiveKey, defaultInputs]);

  const update = (patch: Partial<LureAdvisorInputs>) => {
    setInputs((prev) => {
      const next = { ...prev, ...patch };
      writeStored(effectiveKey, next);
      return next;
    });
    setIsCustom(true);
  };

  const handleReset = () => {
    writeStored(effectiveKey, null);
    setInputs(defaultInputs);
    setIsCustom(false);
  };

  const result = useMemo(() => recommendLuresByConditions(inputs), [inputs]);

  const handleCopy = async () => {
    const text = buildLureAdvisorCopyText(inputs, result, waterBody?.name ?? undefined);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section
      data-testid="lure-advisor-card"
      aria-label="Советник по подбору воблеров, блёсен и силикона"
      className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-3 glare:border-2 glare:border-slate-950 dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5">
            <Compass className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <h3 className="text-xs font-bold leading-snug text-slate-900 dark:text-slate-100">
              Подбор воблеров, блёсен и силикона
            </h3>
          </div>
          <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            {inputs.depthM.toFixed(1).replace('.', ',')} м ·{' '}
            {LURE_CLARITY_META[inputs.clarity].shortLabel.toLowerCase()} вода ·{' '}
            {LURE_FLOW_META[inputs.flow].label.toLowerCase()}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isCustom && (
            <button
              type="button"
              data-testid="lure-reset-btn"
              onClick={handleReset}
              aria-label="Сбросить условия к параметрам водоёма"
              title="Сбросить к параметрам водоёма"
              className="inline-flex min-h-[28px] items-center justify-center rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            data-testid="lure-copy-btn"
            onClick={handleCopy}
            className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                Скопировано
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" aria-hidden="true" />
                Список
              </>
            )}
          </button>
        </div>
      </div>

      {/* Category Filter Switcher */}
      <div
        role="group"
        aria-label="Фильтр типа приманки"
        className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800"
      >
        {FILTER_OPTIONS.map((opt) => {
          const active = inputs.familyFilter === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              data-testid={`lure-filter-${opt.id}`}
              onClick={() => update({ familyFilter: opt.id })}
              className={`min-h-[30px] rounded-lg px-1.5 py-1 text-[10.5px] font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Condition Controls */}
      <div className="space-y-2.5 rounded-xl bg-slate-50 p-2.5 dark:bg-slate-800/50">
        {/* Depth Slider */}
        <label className="block space-y-1">
          <div className="flex items-center justify-between gap-2 text-[10px] font-medium text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Waves className="h-3 w-3 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              Глубина в точке ловли
            </span>
            <span className="font-mono text-[11px] font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {inputs.depthM.toFixed(1).replace('.', ',')} м · {result.waterZoneLabel}
            </span>
          </div>
          <input
            type="range"
            min={0.5}
            max={14}
            step={0.5}
            aria-label="Глубина в точке ловли, м"
            data-testid="lure-depth-slider"
            value={inputs.depthM}
            onChange={(e) => update({ depthM: Number(e.target.value) })}
            className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-sky-700 dark:bg-slate-700 dark:accent-sky-400"
          />
          <div className="flex justify-between font-mono text-[9px] text-slate-400 tabular-nums">
            <span>0,5 м</span>
            <span>4 м</span>
            <span>8 м</span>
            <span>14 м</span>
          </div>
        </label>

        {/* Clarity + Flow */}
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="flex h-3.5 items-center gap-1 text-[10px] font-medium text-slate-600 dark:text-slate-400">
              <Droplets className="h-3 w-3 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden="true" />
              Прозрачность
            </span>
            <select
              aria-label="Прозрачность воды для подбора приманок"
              data-testid="lure-clarity-select"
              value={inputs.clarity}
              onChange={(e) => update({ clarity: e.target.value as LureClarity })}
              className="w-full rounded-lg border border-slate-200 bg-white px-2 pr-6 py-1.5 text-[11px] font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {(Object.keys(LURE_CLARITY_META) as LureClarity[]).map((cl) => (
                <option key={cl} value={cl}>
                  {LURE_CLARITY_META[cl].label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="flex h-3.5 items-center text-[10px] font-medium text-slate-600 dark:text-slate-400">
              Сила течения
            </span>
            <select
              aria-label="Сила течения для подбора приманок"
              data-testid="lure-flow-select"
              value={inputs.flow}
              onChange={(e) => update({ flow: e.target.value as LureFlow })}
              className="w-full rounded-lg border border-slate-200 bg-white px-2 pr-6 py-1.5 text-[11px] font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {(Object.keys(LURE_FLOW_META) as LureFlow[]).map((fl) => (
                <option key={fl} value={fl}>
                  {LURE_FLOW_META[fl].label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Target Predator */}
        <label className="block space-y-1">
          <span className="block text-[10px] font-medium text-slate-600 dark:text-slate-400">
            Целевой хищник
          </span>
          <select
            aria-label="Целевой хищник для подбора приманок"
            data-testid="lure-predator-select"
            value={inputs.predator}
            onChange={(e) => update({ predator: e.target.value as LurePredator })}
            className="w-full rounded-lg border border-slate-200 bg-white px-2 pr-6 py-1.5 text-[11px] font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {(Object.keys(LURE_PREDATOR_META) as LurePredator[]).map((pr) => (
              <option key={pr} value={pr}>
                {LURE_PREDATOR_META[pr].label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 gap-1.5" data-testid="lure-kpi-strip">
        <div className="flex flex-col justify-between rounded-xl border border-teal-200/80 bg-teal-50/70 px-2.5 py-2 dark:border-teal-900/50 dark:bg-teal-950/30">
          <div className="text-[10px] font-medium text-teal-800 dark:text-teal-300">
            Лидер по классу
          </div>
          <div
            data-testid="lure-top-family"
            className="mt-0.5 text-xs font-bold text-teal-950 dark:text-teal-100"
          >
            {result.topFamily.shortLabel}{' '}
            <span className="font-mono tabular-nums">{result.topFamily.score}%</span>
          </div>
          <div className="text-[9.5px] text-teal-800/85 dark:text-teal-300/85 truncate">
            {result.topFamily.bestLureName}
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-sky-200/80 bg-sky-50/70 px-2.5 py-2 dark:border-sky-900/50 dark:bg-sky-950/30">
          <div className="text-[10px] font-medium text-sky-800 dark:text-sky-300">
            Огрузка / вес
          </div>
          <div
            data-testid="lure-target-weight"
            className="mt-0.5 font-mono text-xs font-bold text-sky-950 dark:text-sky-100 tabular-nums"
          >
            {result.targetWeightLabel}
          </div>
          <div className="text-[9.5px] text-sky-800/85 dark:text-sky-300/85 truncate">
            {inputs.depthM.toFixed(1).replace('.', ',')} м · {LURE_FLOW_META[inputs.flow].shortLabel.toLowerCase()}
          </div>
        </div>
      </div>

      {/* Color Palette Guidance */}
      <div
        data-testid="lure-color-panel"
        className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-slate-800/40"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-slate-900 dark:text-slate-100">
            <Sparkles className="h-3 w-3 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            {result.paletteTitle}
          </span>
        </div>
        <p className="mt-0.5 text-[10px] leading-snug text-slate-600 dark:text-slate-400">
          {result.paletteDescription}
        </p>
        <div className={`mt-2 grid gap-1.5 ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-3'}`}>
          {result.primaryColors.map((tone) => (
            <div
              key={tone.id}
              className={`flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900 ${
                compact ? 'justify-between' : ''
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="h-4 w-4 shrink-0 rounded-full border border-slate-300 dark:border-slate-600"
                  style={{
                    background: `linear-gradient(135deg, ${tone.hex} 50%, ${tone.accentHex} 50%)`,
                  }}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-[10.5px] font-semibold leading-tight text-slate-800 dark:text-slate-200">
                    {tone.label}
                  </div>
                  {!compact && (
                    <div className="text-[9px] text-slate-500 dark:text-slate-400">
                      {tone.note}
                    </div>
                  )}
                </div>
              </div>
              {compact && (
                <span className="shrink-0 text-[9.5px] text-slate-500 dark:text-slate-400">
                  {tone.note}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Category Comparison Bar Chart */}
      <div className="space-y-1.5" data-testid="lure-family-chart">
        <div className="flex items-center justify-between text-[10px]">
          <span className="font-bold text-slate-800 dark:text-slate-200">
            Сравнение классов приманок
          </span>
          <span className="text-slate-500 dark:text-slate-400">оценка из {result.allRankedCount} моделей</span>
        </div>
        <div className="h-[108px] w-full rounded-xl border border-slate-100 bg-slate-50/50 px-1 py-1.5 dark:border-slate-800 dark:bg-slate-800/30">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={result.familyScores}
              layout="vertical"
              margin={{ top: 2, right: 16, left: 4, bottom: 2 }}
            >
              <CartesianGrid strokeDasharray="3 3" horizontal={false} strokeOpacity={0.35} />
              <XAxis
                type="number"
                domain={[0, 100]}
                ticks={[0, 25, 50, 75, 100]}
                tick={{ fontSize: 9, fill: '#64748b' }}
                tickFormatter={(v) => `${v}%`}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="shortLabel"
                width={58}
                tick={{ fontSize: 10, fontWeight: 600, fill: '#334155' }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: 'rgba(148, 163, 184, 0.14)' }}
                formatter={(val: unknown, _name: unknown, entry: { payload?: LureFamilyScore }) => [
                  `${val}% · ${entry?.payload?.bestLureName ?? ''}`,
                  entry?.payload?.label ?? 'Класс',
                ]}
                contentStyle={{
                  borderRadius: '10px',
                  border: '1px solid #e2e8f0',
                  fontSize: '11px',
                }}
              />
              <Bar dataKey="score" radius={[0, 6, 6, 0]} barSize={16} isAnimationActive={false}>
                {result.familyScores.map((entry) => (
                  <Cell key={entry.family} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Ranked Lure Recommendations */}
      <div className="space-y-2" data-testid="lure-recommendations-list">
        <div className="flex items-center justify-between">
          <span className="text-[10.5px] font-bold text-slate-800 dark:text-slate-200">
            Топ-рекомендации под текущие условия
          </span>
          <span className="text-[10px] text-slate-500 dark:text-slate-400">
            {inputs.familyFilter === 'all'
              ? 'все классы'
              : LURE_FAMILY_META[inputs.familyFilter].label.toLowerCase()}
          </span>
        </div>

        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {result.recommendations.map((item, idx) => {
            const famMeta = LURE_FAMILY_META[item.family];
            return (
              <div key={item.id} className="p-2.5 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11.5px] font-bold text-slate-900 dark:text-slate-100">
                      {idx + 1}. {item.name}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[9.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span style={{ color: famMeta.fill }} className="font-sans font-semibold">
                        {famMeta.shortLabel}
                      </span>
                      <span>· {item.sizeLabel}</span>
                      <span>· {item.weightLabel}</span>
                      <span>· {item.depthRangeLabel}</span>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 font-mono text-xs font-bold tabular-nums ${
                      item.score >= 80
                        ? 'text-teal-700 dark:text-teal-400'
                        : item.score >= 60
                          ? 'text-sky-700 dark:text-sky-400'
                          : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {item.score}%
                  </span>
                </div>
                <p className="text-[10.5px] leading-snug text-slate-600 dark:text-slate-300">
                  {item.retrieve}
                </p>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] text-slate-500 dark:text-slate-400">
                  <span>Вибрация: {item.vibrationLevel}</span>
                  <span>· Течение: {item.flowStability}</span>
                  {item.reasons.length > 0 && <span>· {item.reasons.join(', ')}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Tactical Tips */}
      {result.tacticalTips.length > 0 && (
        <div className="space-y-1 rounded-xl border border-amber-200/70 bg-amber-50/50 p-2.5 text-[10px] leading-relaxed text-amber-950 dark:border-amber-900/40 dark:bg-amber-950/25 dark:text-amber-100">
          {result.tacticalTips.map((tip, i) => (
            <p key={i}>• {tip}</p>
          ))}
        </div>
      )}
    </section>
  );
};
