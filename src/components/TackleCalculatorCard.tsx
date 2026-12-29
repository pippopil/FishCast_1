import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  RotateCcw,
  ShieldCheck,
  Wrench,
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
  buildTackleCopyText,
  calculateTackleSetup,
  inferTackleDefaults,
  TACKLE_CLARITY_META,
  TACKLE_COVER_META,
  TACKLE_FISH_CLASS_META,
  TACKLE_FLOW_META,
  TACKLE_LINE_TYPE_META,
  TACKLE_TECHNIQUE_META,
  type TackleChainBar,
  type TackleClarity,
  type TackleCover,
  type TackleFishClass,
  type TackleFlow,
  type TackleInputs,
  type TackleLineType,
  type TackleTechnique,
} from '../lib/tackleCalc';
import type { FishSpecies, WaterBody } from '../lib/types';

interface TackleCalculatorCardProps {
  waterBody: WaterBody | null;
  selectedSpecies?: FishSpecies | null;
  month?: number;
  storageKey?: string;
}

const STORAGE_PREFIX = 'fishcast_tackle_v1:';

function readStored(key: string): Partial<TackleInputs> | null {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TackleInputs>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeStored(key: string, val: TackleInputs | null): void {
  try {
    if (!val) window.localStorage.removeItem(`${STORAGE_PREFIX}${key}`);
    else window.localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(val));
  } catch {
    // Ignore restricted WebView quota issues
  }
}

export const TackleCalculatorCard: React.FC<TackleCalculatorCardProps> = ({
  waterBody,
  selectedSpecies = null,
  month,
  storageKey,
}) => {
  const effectiveKey = storageKey ?? waterBody?.id ?? 'global';

  const defaultInputs = useMemo(
    () =>
      inferTackleDefaults({
        waterBody,
        species: selectedSpecies,
        month,
      }),
    [waterBody, selectedSpecies, month]
  );

  const [inputs, setInputs] = useState<TackleInputs>(() => {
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

  const update = (patch: Partial<TackleInputs>) => {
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

  const maxRigForTech = TACKLE_TECHNIQUE_META[inputs.technique].maxRigG;
  const clampedInputs = useMemo<TackleInputs>(
    () => ({
      ...inputs,
      rigWeightG: Math.min(inputs.rigWeightG, maxRigForTech),
    }),
    [inputs, maxRigForTech]
  );

  const rec = useMemo(() => calculateTackleSetup(clampedInputs), [clampedInputs]);

  const handleCopy = async () => {
    const text = buildTackleCopyText(clampedInputs, rec, waterBody?.name ?? undefined);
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
      data-testid="tackle-calc-card"
      aria-label="Калькулятор подбора лески, поводка и теста удилища"
      className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-3 glare:border-2 glare:border-slate-950 dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5">
            <Wrench className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-400" aria-hidden="true" />
            <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Подбор лески, поводка и теста удилища
            </h3>
          </div>
          <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            {TACKLE_TECHNIQUE_META[clampedInputs.technique].shortLabel} · трофей до{' '}
            {clampedInputs.trophyWeightKg.toFixed(1).replace('.', ',')} кг ·{' '}
            {TACKLE_COVER_META[clampedInputs.cover].label.toLowerCase()}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isCustom && (
            <button
              type="button"
              data-testid="tackle-reset-btn"
              onClick={handleReset}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              title="Сбросить к параметрам водоёма"
              aria-label="Сбросить параметры снасти"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            data-testid="tackle-copy-btn"
            onClick={() => void handleCopy()}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                <span>Скопировано</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Снасть</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main line type quick switcher */}
      <div
        className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800"
        role="group"
        aria-label="Тип основной лески"
      >
        {(Object.keys(TACKLE_LINE_TYPE_META) as TackleLineType[]).map((lt) => {
          const active = clampedInputs.lineType === lt;
          return (
            <button
              key={lt}
              type="button"
              data-testid={`tackle-line-${lt}`}
              onClick={() => update({ lineType: lt })}
              className={`rounded-lg py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {TACKLE_LINE_TYPE_META[lt].shortLabel}
            </button>
          );
        })}
      </div>

      {/* Controls */}
      <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/75 p-2.5 dark:border-slate-800 dark:bg-slate-800/45">
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
            <span className="block">Вид ловли</span>
            <select
              aria-label="Вид ловли"
              data-testid="tackle-technique-select"
              value={clampedInputs.technique}
              onChange={(e) => {
                const tech = e.target.value as TackleTechnique;
                update({
                  technique: tech,
                  rigWeightG: TACKLE_TECHNIQUE_META[tech].defaultRigG,
                });
              }}
              className="w-full rounded-lg border border-slate-200 bg-white px-2 pr-6 py-1.5 text-[11px] font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {(Object.keys(TACKLE_TECHNIQUE_META) as TackleTechnique[]).map((t) => (
                <option key={t} value={t} title={TACKLE_TECHNIQUE_META[t].label}>
                  {TACKLE_TECHNIQUE_META[t].shortLabel}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
            <span className="block">Класс рыбы</span>
            <select
              aria-label="Класс целевой рыбы"
              data-testid="tackle-fish-select"
              value={clampedInputs.fishClass}
              onChange={(e) => {
                const fc = e.target.value as TackleFishClass;
                update({
                  fishClass: fc,
                  trophyWeightKg: TACKLE_FISH_CLASS_META[fc].defaultTrophyKg,
                });
              }}
              className="w-full rounded-lg border border-slate-200 bg-white px-2 pr-6 py-1.5 text-[11px] font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {(Object.keys(TACKLE_FISH_CLASS_META) as TackleFishClass[]).map((fc) => (
                <option key={fc} value={fc} title={TACKLE_FISH_CLASS_META[fc].label}>
                  {TACKLE_FISH_CLASS_META[fc].shortLabel}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Sliders: Trophy weight & Rig weight */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
            <div className="flex justify-between">
              <span>Вес трофея</span>
              <span
                data-testid="tackle-trophy-value"
                className="font-mono font-bold text-sky-700 dark:text-sky-300 tabular-nums"
              >
                {clampedInputs.trophyWeightKg.toFixed(1).replace('.', ',')} кг
              </span>
            </div>
            <input
              type="range"
              aria-label="Вес предполагаемого трофея, кг"
              data-testid="tackle-trophy-slider"
              min={0.5}
              max={20}
              step={0.5}
              value={clampedInputs.trophyWeightKg}
              onChange={(e) => update({ trophyWeightKg: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-sky-700"
            />
          </label>

          <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
            <div className="flex justify-between">
              <span>Вес монтажа / приманки</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                {clampedInputs.rigWeightG} г
              </span>
            </div>
            <input
              type="range"
              aria-label="Рабочий вес приманки или кормушки, г"
              data-testid="tackle-rig-slider"
              min={2}
              max={maxRigForTech}
              step={clampedInputs.rigWeightG >= 20 ? 5 : 2}
              value={clampedInputs.rigWeightG}
              onChange={(e) => update({ rigWeightG: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-teal-600"
            />
          </label>
        </div>

        {/* Cover (full width for readable Russian labels), Flow + Clarity */}
        <label className="block space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
          <span className="block">Дно и препятствия</span>
          <select
            aria-label="Дно и препятствия"
            data-testid="tackle-cover-select"
            value={clampedInputs.cover}
            onChange={(e) => update({ cover: e.target.value as TackleCover })}
            className="w-full rounded-lg border border-slate-200 bg-white px-2 pr-6 py-1.5 text-[11px] font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {(Object.keys(TACKLE_COVER_META) as TackleCover[]).map((c) => (
              <option key={c} value={c}>
                {TACKLE_COVER_META[c].label}
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
            <span className="block">Течение</span>
            <select
              aria-label="Сила течения"
              data-testid="tackle-flow-select"
              value={clampedInputs.flow}
              onChange={(e) => update({ flow: e.target.value as TackleFlow })}
              className="w-full rounded-lg border border-slate-200 bg-white px-2 pr-6 py-1.5 text-[11px] font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {(Object.keys(TACKLE_FLOW_META) as TackleFlow[]).map((f) => (
                <option key={f} value={f}>
                  {TACKLE_FLOW_META[f].label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
            <span className="block">Прозрачность</span>
            <select
              aria-label="Прозрачность воды"
              data-testid="tackle-clarity-select"
              value={clampedInputs.clarity}
              onChange={(e) => update({ clarity: e.target.value as TackleClarity })}
              className="w-full rounded-lg border border-slate-200 bg-white px-2 pr-6 py-1.5 text-[11px] font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {(Object.keys(TACKLE_CLARITY_META) as TackleClarity[]).map((cl) => (
                <option key={cl} value={cl}>
                  {TACKLE_CLARITY_META[cl].label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Hero KPI Strip: Main Line, Leader, Rod Test, Drag */}
      <div className="grid grid-cols-2 gap-1.5" data-testid="tackle-kpi-strip">
        <div className="flex flex-col justify-between rounded-xl border border-sky-200/80 bg-sky-50/70 px-2.5 py-2 dark:border-sky-900/50 dark:bg-sky-950/30">
          <div className="text-[10px] font-medium whitespace-nowrap text-sky-800 dark:text-sky-300">
            Основа ({TACKLE_LINE_TYPE_META[rec.mainLine.type].shortLabel})
          </div>
          <div
            data-testid="tackle-main-line"
            className="mt-0.5 font-mono text-xs font-bold whitespace-nowrap text-sky-950 dark:text-sky-100 tabular-nums"
          >
            {rec.mainLine.minKg}–{rec.mainLine.maxKg} кг
          </div>
          <div className="text-[9.5px] font-mono text-sky-800/85 dark:text-sky-300/85 tabular-nums truncate">
            {rec.mainLine.peRange ? `${rec.mainLine.peRange} · ` : ''}
            {rec.mainLine.minMm.toFixed(2)}–{rec.mainLine.maxMm.toFixed(2)} мм
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-teal-200/80 bg-teal-50/70 px-2.5 py-2 dark:border-teal-900/50 dark:bg-teal-950/30">
          <div className="flex items-center justify-between gap-1 text-[10px] font-medium whitespace-nowrap text-teal-800 dark:text-teal-300">
            <span>Поводок</span>
            {rec.leader.isBiteProof && (
              <ShieldCheck className="h-3 w-3 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden="true" />
            )}
          </div>
          <div
            data-testid="tackle-leader"
            className="mt-0.5 font-mono text-xs font-bold whitespace-nowrap text-teal-950 dark:text-teal-100 tabular-nums"
          >
            {rec.leader.minMm.toFixed(2)}–{rec.leader.maxMm.toFixed(2)} мм
          </div>
          <div className="text-[9.5px] font-mono text-teal-800/85 dark:text-teal-300/85 tabular-nums truncate">
            {rec.leader.minKg}–{rec.leader.maxKg} кг · {rec.leader.lengthCm}
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-800/60">
          <div className="text-[10px] font-medium whitespace-nowrap text-slate-600 dark:text-slate-400">
            Тест удилища ({rec.rod.powerCode})
          </div>
          <div
            data-testid="tackle-rod-test"
            className="mt-0.5 font-mono text-xs font-bold whitespace-nowrap text-slate-900 dark:text-white tabular-nums"
          >
            {rec.rod.carpTestLb ? rec.rod.carpTestLb : `${rec.rod.testMinG}–${rec.rod.testMaxG} г`}
          </div>
          <div className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 tabular-nums truncate">
            {rec.rod.lineClassLbMin}–{rec.rod.lineClassLbMax} lb · {rec.rod.lengthLabel.replace(/\s*\([^)]*\)/g, '')}
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-rose-200/80 bg-rose-50/60 px-2.5 py-2 dark:border-rose-900/50 dark:bg-rose-950/25">
          <div className="text-[10px] font-medium whitespace-nowrap text-rose-800 dark:text-rose-300">
            Фрикцион катушки
          </div>
          <div
            data-testid="tackle-drag"
            className="mt-0.5 font-mono text-xs font-bold whitespace-nowrap text-rose-950 dark:text-rose-100 tabular-nums"
          >
            {rec.drag.minKg}–{rec.drag.maxKg} кг
          </div>
          <div className="text-[9.5px] text-rose-800/85 dark:text-rose-300/85 truncate tabular-nums">
            ~{rec.drag.pctOfWeakLink}% от слабого звена
          </div>
        </div>
      </div>

      {/* Strength Chain Bar Chart */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-bold text-slate-900 dark:text-slate-100">
            Цепь прочности снасти (кг)
          </span>
          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
            узел ~{rec.mainLine.knotEfficiencyPct}%
          </span>
        </div>

        <div className="h-[126px] w-full" data-testid="tackle-chain-chart">
          <ResponsiveContainer width="100%" height={122}>
            <BarChart
              data={rec.chainBars}
              layout="vertical"
              margin={{ top: 2, right: 18, left: 4, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#CBD5E1" strokeOpacity={0.45} />
              <XAxis
                type="number"
                domain={[0, (max: number) => Math.max(4, Math.ceil(max * 1.15))]}
                tickFormatter={(v) => `${v} кг`}
                tick={{ fontSize: 9, fill: '#64748B' }}
                axisLine={{ stroke: '#CBD5E1' }}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="label"
                width={66}
                tick={{ fontSize: 10, fill: '#334155', fontWeight: 600 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const b = payload[0].payload as TackleChainBar;
                  return (
                    <div className="rounded-xl border border-slate-200 bg-white/95 px-2.5 py-2 text-[10px] shadow-md dark:border-slate-700 dark:bg-slate-900/95">
                      <div className="font-bold text-slate-900 dark:text-slate-100">{b.label}</div>
                      <div className="mt-0.5 font-mono text-sky-700 dark:text-sky-300 tabular-nums">
                        {b.kg} кг · {b.note}
                      </div>
                    </div>
                  );
                }}
              />
              <Bar dataKey="kg" radius={[0, 6, 6, 0]} isAnimationActive={false} barSize={16}>
                {rec.chainBars.map((bar) => (
                  <Cell key={bar.id} fill={bar.colorHex} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Detailed specs summary */}
      <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-2.5 text-[11px] dark:border-slate-800 dark:bg-slate-800/40">
        <div>
          <strong className="text-slate-900 dark:text-slate-100">Поводок: </strong>
          <span className="text-slate-700 dark:text-slate-300">
            {rec.leader.materialLabel}. {rec.leader.roleNote}
          </span>
        </div>
        <div>
          <strong className="text-slate-900 dark:text-slate-100">Бланк: </strong>
          <span className="text-slate-700 dark:text-slate-300">
            {rec.rod.powerLabel}, строй {rec.rod.actionLabel.toLowerCase()}, длина {rec.rod.lengthLabel}.
          </span>
        </div>
        {rec.tips.map((tip, i) => (
          <p key={i} className="text-[10.5px] text-slate-600 dark:text-slate-400">
            • {tip}
          </p>
        ))}
      </div>

      {/* Warnings */}
      {rec.warnings.length > 0 && (
        <ul className="space-y-1 rounded-xl border border-amber-200/90 bg-amber-50/70 p-2.5 text-[10.5px] text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          {rec.warnings.map((w, i) => (
            <li key={i} className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <span>{w}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
