import {
  ICE_FLOW_META,
  ICE_STRUCTURE_META,
  type IceFlowCondition,
  type IceSafetyLevel,
  type IceStructureType,
} from './iceSafety';
import { MONTH_NAMES_RU_FULL, MONTH_NAMES_RU_SHORT } from './seasonalThermocline';
import type { WaterBody, WeatherSnapshot } from './types';

export type SeasonalIcePhase =
  | 'open_water'
  | 'freeze_up'
  | 'first_ice'
  | 'midwinter'
  | 'last_ice'
  | 'ice_breakup';

export type WinterSnowRegime = 'low' | 'normal' | 'heavy';

export interface SeasonalIceDecadePoint {
  /** 0..35 chronological index starting Oct I -> Sep III */
  index: number;
  month: number; // 1..12
  decade: 1 | 2 | 3;
  monthShort: string;
  shortLabel: string; // e.g. "Фев II"
  fullLabel: string; // e.g. "Февраль · 2-я декада (11–20 фев.)"
  airTempC: number;
  snowCm: number;
  rawIceCm: number;
  effectiveIceCm: number;
  dailyDeltaCm: number;
  iceStructure: IceStructureType;
  phase: SeasonalIcePhase;
  phaseLabelRu: string;
  phaseShortRu: string;
  phaseHex: string;
  safetyLevel: IceSafetyLevel;
  safetyShortRu: string;
  oxygenLabelRu: string;
  fishingTip: string;
  isIce: boolean;
}

export interface SeasonalIceTimeline {
  decades: SeasonalIceDecadePoint[];
  snowRegime: WinterSnowRegime;
  flowCondition: IceFlowCondition;
  maxRawIceCm: number;
  maxEffectiveIceCm: number;
  maxSnowCm: number;
  freezeUpIndex: number | null;
  safeSoloIndex: number | null;
  peakIceIndex: number | null;
  lastSafeSoloIndex: number | null;
  iceFreeIndex: number | null;
  totalIceDecades: number;
  approxIceDays: number;
  safeWalkDecades: number;
  approxSafeWalkDays: number;
  currentDecadeIndex: number;
}

export const WINTER_SNOW_REGIME_META: Record<
  WinterSnowRegime,
  { label: string; shortLabel: string; multiplier: number }
> = {
  low: { label: 'Малоснежная зима', shortLabel: 'Мало снега', multiplier: 0.42 },
  normal: { label: 'Обычная зима', shortLabel: 'Норма', multiplier: 1.0 },
  heavy: { label: 'Снежная зима', shortLabel: 'Много снега', multiplier: 1.75 },
};

// Hydrological winter-centered month order: Oct -> Sep (36 unbroken decades)
const HYDRO_MONTHS: readonly number[] = [10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const ROMAN_DECADES: Record<1 | 2 | 3, string> = { 1: 'I', 2: 'II', 3: 'III' };

const K_ICE_WMK = 2.2;
const RHO_L_JM3 = 306_000_000;
const SECONDS_PER_DAY = 86_400;
const BOUNDARY_ICE_EQ_M = 0.095;
const STEFAN_COEFF = (K_ICE_WMK * SECONDS_PER_DAY) / RHO_L_JM3;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function getDecadeDayRange(month: number, decade: 1 | 2 | 3): string {
  if (decade === 1) return `1–10 ${MONTH_NAMES_RU_SHORT[month - 1].toLowerCase()}.`;
  if (decade === 2) return `11–20 ${MONTH_NAMES_RU_SHORT[month - 1].toLowerCase()}.`;
  const lastDay = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 30;
  return `21–${lastDay} ${MONTH_NAMES_RU_SHORT[month - 1].toLowerCase()}.`;
}

/** Maps a calendar Date to its hydrological decade index (0 = Oct I .. 35 = Sep III). */
export function getHydroDecadeIndexFromDate(date: Date = new Date()): number {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hydroMonthPos = HYDRO_MONTHS.indexOf(month);
  const safeMonthPos = hydroMonthPos >= 0 ? hydroMonthPos : 0;
  const dec: 0 | 1 | 2 = day <= 10 ? 0 : day <= 20 ? 1 : 2;
  return safeMonthPos * 3 + dec;
}

function inferFlowCondition(waterBody: Pick<WaterBody, 'type' | 'connected_to'>): IceFlowCondition {
  if (waterBody.type === 'river') return 'strong_current';
  if (waterBody.type === 'reservoir' || Boolean(waterBody.connected_to)) return 'mild_current';
  return 'calm';
}

function estimateDecadeAirTempC(params: {
  decadeIndex: number; // 0..35 (Oct I .. Sep III)
  lat: number;
  liveDecadeIndex?: number;
  liveAirTempC?: number | null;
}): number {
  const { decadeIndex, lat, liveDecadeIndex, liveAirTempC } = params;
  // Latitude offset relative to Central Russia (55.7°N)
  // North (e.g. 60°N) ~ -3.2°C colder in winter; South (e.g. 51.7°N Kursk) ~ +2.8°C warmer; 46°N ~ +7°C
  const latSafe = Number.isFinite(lat) ? lat : 55.7;
  const winterLatShift = clamp((55.7 - latSafe) * 0.72, -6.5, 9.5);
  const summerLatShift = clamp((55.7 - latSafe) * 0.45, -3.5, 5.5);

  // Typical Central Russia curve across Oct I (0) .. Jan II (10, coldest) .. Jul II (28, warmest) .. Sep III (35)
  const coldestIdx = 10.6; // late Jan
  const phase = ((decadeIndex - coldestIdx) / 36) * Math.PI * 2;
  const cosVal = Math.cos(phase); // +1 in late Jan, -1 in late Jul

  const winterMin = -10.8 + winterLatShift;
  const summerMax = 19.6 + summerLatShift;
  const mid = (winterMin + summerMax) * 0.5;
  const amp = (summerMax - winterMin) * 0.5;

  // Mildly broaden winter cold trough and spring rise
  let temp = mid - amp * cosVal;
  // Small realistic seasonal shoulder adjustment around Nov/Apr
  temp += Math.sin(phase * 2) * 0.5;

  // Subtle localized anchor from real live weather when available
  if (
    typeof liveDecadeIndex === 'number' &&
    typeof liveAirTempC === 'number' &&
    Number.isFinite(liveAirTempC)
  ) {
    const baseAtLive =
      mid -
      amp * Math.cos(((liveDecadeIndex - coldestIdx) / 36) * Math.PI * 2) +
      Math.sin((((liveDecadeIndex - coldestIdx) / 36) * Math.PI * 2) * 2) * 0.5;
    const anomaly = clamp(liveAirTempC - baseAtLive, -4.5, 4.5);
    const dist = Math.min(
      Math.abs(decadeIndex - liveDecadeIndex),
      36 - Math.abs(decadeIndex - liveDecadeIndex)
    );
    const weight = Math.exp(-(dist * dist) / 4.2);
    temp += anomaly * weight;
  }

  return round1(clamp(temp, -28, 30));
}

function classifySafetyLevel(effectiveCm: number): { level: IceSafetyLevel; shortRu: string } {
  if (effectiveCm >= 30) return { level: 'safe_vehicle', shortRu: 'Транспорт' };
  if (effectiveCm >= 20) return { level: 'safe_snowmobile', shortRu: 'Снегоход' };
  if (effectiveCm >= 15) return { level: 'safe_group', shortRu: 'Группа' };
  if (effectiveCm >= 10) return { level: 'safe_solo', shortRu: 'Пешком' };
  if (effectiveCm >= 7) return { level: 'caution_solo', shortRu: 'На грани' };
  return { level: 'danger', shortRu: 'Опасно' };
}

/**
 * Generates a complete 36-decade (Oct I -> Sep III) seasonal freeze-up, thickening,
 * midwinter snow insulation, spring softening, and ice breakup simulation for a water body.
 */
export function buildSeasonalIceTimeline(params: {
  waterBody: Pick<
    WaterBody,
    'name' | 'display_label' | 'type' | 'center' | 'max_depth_m' | 'avg_depth_m' | 'connected_to' | 'vegetation_index'
  >;
  weather: WeatherSnapshot | null;
  snowRegime?: WinterSnowRegime;
  now?: Date;
}): SeasonalIceTimeline {
  const { waterBody, weather, snowRegime = 'normal', now = new Date() } = params;
  const flowCondition = inferFlowCondition(waterBody);
  const flowFactor = ICE_FLOW_META[flowCondition].factor;
  const snowMult = WINTER_SNOW_REGIME_META[snowRegime].multiplier;
  const maxDepthM = waterBody.max_depth_m ?? (waterBody.type === 'reservoir' ? 8.5 : 4.2);
  const lat = waterBody.center?.lat ?? 55.7;
  const currentDecadeIndex = getHydroDecadeIndexFromDate(now);

  // Thermal inertia delays initial freeze-up slightly for deep reservoirs/quarries
  const depthLagDegrees = clamp((maxDepthM - 4.0) * 0.22, -0.4, 1.5);
  const currentGrowthFactor =
    flowCondition === 'strong_current' ? 0.72 : flowCondition === 'springs' ? 0.62 : flowCondition === 'mild_current' ? 0.9 : 1.0;

  // Compacted seasonal snow thermal conductivity ~0.27 W/(m·K)
  const kSnow = 0.27;

  let hIceM = 0;
  let hSnowCm = 0;
  let thawAccum = 0;
  let hasPeaked = false;
  let peakRawSeen = 0;
  let openWaterCoolingBuffer = 0;

  const decades: SeasonalIceDecadePoint[] = [];

  for (let i = 0; i < 36; i += 1) {
    const mIdx = Math.floor(i / 3);
    const month = HYDRO_MONTHS[mIdx];
    const decade = ((i % 3) + 1) as 1 | 2 | 3;
    const airTempC = estimateDecadeAirTempC({
      decadeIndex: i,
      lat,
      liveDecadeIndex: currentDecadeIndex,
      liveAirTempC: weather?.air_temp_c ?? null,
    });

    const prevIceCm = hIceM * 100;
    const isSpringHalf = i >= 12 && i <= 24; // Feb..May

    // Daily integration across the 10-day decade using modified Stefan-Ashton
    for (let d = 0; d < 10; d += 1) {
      if (airTempC < 0) {
        // Require a brief initial cold snap to overcome deep-water thermal inertia
        if (hIceM <= 0.002 && !isSpringHalf) {
          openWaterCoolingBuffer += -airTempC;
          const threshold = 10 + depthLagDegrees * 8 + (flowCondition === 'strong_current' ? 14 : 0);
          if (openWaterCoolingBuffer < threshold) {
            continue;
          }
        }

        // Reset thaw accumulation during solid midwinter refreeze
        if (airTempC <= -4) {
          thawAccum = Math.max(0, thawAccum - 1.5);
        }

        // Gradual seasonal snowfall while sub-zero and ice exists
        if (hIceM > 0.005) {
          const baseDailySnowCm =
            month === 12 || month === 1
              ? 0.34
              : month === 2
                ? 0.28
                : month === 11 || month === 3
                  ? 0.16
                  : 0.05;
          hSnowCm = clamp(hSnowCm + baseDailySnowCm * snowMult, 0, 58);
        }

        const fdd = -airTempC;
        const hSnowM = hSnowCm / 100;
        const resistance = hIceM + (K_ICE_WMK / kSnow) * hSnowM + BOUNDARY_ICE_EQ_M;
        const rawGrowM = (STEFAN_COEFF * fdd) / Math.max(BOUNDARY_ICE_EQ_M, resistance);
        hIceM = clamp(hIceM + rawGrowM * currentGrowthFactor, 0, 1.1);
      } else if (airTempC > 0) {
        if (hIceM > 0) {
          thawAccum += airTempC;
          // Snow melts first, shielding ice until cleared
          if (hSnowCm > 0) {
            const snowMelt = airTempC * 0.48;
            if (snowMelt <= hSnowCm) {
              hSnowCm = Math.max(0, hSnowCm - snowMelt);
              hIceM = Math.max(0, hIceM - airTempC * 0.0012);
            } else {
              const frac = (snowMelt - hSnowCm) / Math.max(0.01, snowMelt);
              hSnowCm = 0;
              hIceM = Math.max(0, hIceM - airTempC * frac * 0.0058);
            }
          } else {
            // Bare ice + spring sun radiation accelerates ablation
            const springSunMult = month >= 3 && month <= 5 ? 1.28 : 1.0;
            hIceM = Math.max(0, hIceM - airTempC * 0.0056 * springSunMult);
          }
          // Complete breakup threshold when very thin & rotten
          if (hIceM < 0.018 && airTempC >= 3) {
            hIceM = 0;
            hSnowCm = 0;
          }
        } else {
          hSnowCm = 0;
          thawAccum = 0;
          openWaterCoolingBuffer = Math.max(0, openWaterCoolingBuffer - airTempC * 1.5);
        }
      }
    }

    const rawIceCm = round1(hIceM * 100);
    if (rawIceCm > peakRawSeen) {
      peakRawSeen = rawIceCm;
    } else if (peakRawSeen >= 8 && rawIceCm < peakRawSeen - 2.5 && isSpringHalf) {
      hasPeaked = true;
    }

    const dailyDeltaCm = round1((rawIceCm - prevIceCm) / 10);

    // Choose realistic seasonal ice structure
    let iceStructure: IceStructureType = 'clear';
    if (rawIceCm >= 1) {
      if ((hasPeaked && thawAccum > 8) || (month >= 3 && airTempC >= -0.5)) {
        iceStructure = 'spring_porous';
      } else if (hSnowCm >= 14) {
        iceStructure = 'layered';
      } else if (hSnowCm >= 6 && thawAccum > 2) {
        iceStructure = 'white_snow';
      } else {
        iceStructure = 'clear';
      }
    }

    const springSoftening =
      rawIceCm < 1
        ? 1.0
        : thawAccum > 22
          ? 0.56
          : thawAccum > 10
            ? 0.72
            : thawAccum > 4
              ? 0.86
              : 1.0;

    const structureFactor = ICE_STRUCTURE_META[iceStructure].factor;
    const effectiveIceCm =
      rawIceCm < 1
        ? 0
        : round1(rawIceCm * clamp(structureFactor * flowFactor * springSoftening, 0.28, 1.0));

    // Classify seasonal ice phase
    let phase: SeasonalIcePhase = 'open_water';
    let phaseLabelRu = 'Открытая вода';
    let phaseShortRu = 'Открытая вода';
    let phaseHex = '#0891B2';
    let oxygenLabelRu = 'норма';
    let fishingTip = 'Сезон открытой воды — работайте по рельефу, бровкам и термоклину.';

    if (rawIceCm >= 1) {
      if (hasPeaked && (rawIceCm < 10 || airTempC >= 2.5 || iceStructure === 'spring_porous')) {
        if (rawIceCm < 10 || airTempC >= 4) {
          phase = 'ice_breakup';
          phaseLabelRu = 'Ледоход и распад льда';
          phaseShortRu = 'Ледоход';
          phaseHex = '#E11D48';
          oxygenLabelRu = 'высокий';
          fishingTip = 'Выход на лёд смертельно опасен — ловите с берега на закраинах или ждите схода льда.';
        } else {
          phase = 'last_ice';
          phaseLabelRu = 'Последний лёд (таяние)';
          phaseShortRu = 'Последний лёд';
          phaseHex = '#D97706';
          oxygenLabelRu = 'высокий';
          fishingTip = 'Активный жор перед сходом льда у притоков, но прочность тающего льда резко падает.';
        }
      } else if (!hasPeaked && i <= 8 && rawIceCm < 14) {
        if (rawIceCm < 5.5) {
          phase = 'freeze_up';
          phaseLabelRu = 'Становление ледостава';
          phaseShortRu = 'Ледостав';
          phaseHex = '#6366F1';
          oxygenLabelRu = 'высокий';
          fishingTip = 'Береговые забереги и тонкая корка: не выходите на глубину, проверяйте пешнёй.';
        } else {
          phase = 'first_ice';
          phaseLabelRu = 'Первый лёд';
          phaseShortRu = 'Первый лёд';
          phaseHex = '#0D9488';
          oxygenLabelRu = 'высокий';
          fishingTip = 'Пик зимней активности окуня, щуки и плотвы на мелководных поливах и бровках.';
        }
      } else {
        phase = 'midwinter';
        phaseLabelRu = 'Глухозимье (устойчивый лёд)';
        phaseShortRu = 'Глухозимье';
        phaseHex = '#2563EB';
        const isStagnantShallow = flowCondition === 'calm' && (maxDepthM < 4.5 || waterBody.vegetation_index === 'algal_bloom');
        oxygenLabelRu = hSnowCm >= 16 && isStagnantShallow ? 'дефицит' : hSnowCm >= 12 ? 'снижен' : 'норма';
        fishingTip =
          oxygenLabelRu === 'дефицит'
            ? 'Под толстым снегом падает кислород — ищите впадения ручьёв, бровки и участки с движением воды.'
            : 'Стабильный лёд: рыба держится точечно на ямах, русловых бровках и у коряжника.';
      }
    }

    const safety = classifySafetyLevel(effectiveIceCm);

    decades.push({
      index: i,
      month,
      decade,
      monthShort: MONTH_NAMES_RU_SHORT[month - 1],
      shortLabel: `${MONTH_NAMES_RU_SHORT[month - 1]} ${ROMAN_DECADES[decade]}`,
      fullLabel: `${MONTH_NAMES_RU_FULL[month - 1]} · ${decade}-я декада (${getDecadeDayRange(month, decade)})`,
      airTempC,
      snowCm: round1(hSnowCm),
      rawIceCm,
      effectiveIceCm,
      dailyDeltaCm,
      iceStructure,
      phase,
      phaseLabelRu,
      phaseShortRu,
      phaseHex,
      safetyLevel: safety.level,
      safetyShortRu: rawIceCm < 1 ? 'Вода' : safety.shortRu,
      oxygenLabelRu,
      fishingTip,
      isIce: rawIceCm >= 1,
    });
  }

  // Compute key seasonal milestones
  let freezeUpIndex: number | null = null;
  let safeSoloIndex: number | null = null;
  let peakIceIndex: number | null = null;
  let lastSafeSoloIndex: number | null = null;
  let iceFreeIndex: number | null = null;
  let maxRawIceCm = 0;
  let maxEffectiveIceCm = 0;
  let maxSnowCm = 0;
  let totalIceDecades = 0;
  let safeWalkDecades = 0;

  for (const pt of decades) {
    if (pt.isIce) {
      totalIceDecades += 1;
      if (freezeUpIndex === null) freezeUpIndex = pt.index;
    } else if (freezeUpIndex !== null && iceFreeIndex === null && pt.index > freezeUpIndex + 1) {
      iceFreeIndex = pt.index;
    }

    if (pt.effectiveIceCm >= 10) {
      safeWalkDecades += 1;
      if (safeSoloIndex === null) safeSoloIndex = pt.index;
      lastSafeSoloIndex = pt.index;
    }

    if (pt.rawIceCm > maxRawIceCm) {
      maxRawIceCm = pt.rawIceCm;
      peakIceIndex = pt.index;
    }
    if (pt.effectiveIceCm > maxEffectiveIceCm) {
      maxEffectiveIceCm = pt.effectiveIceCm;
    }
    if (pt.snowCm > maxSnowCm) {
      maxSnowCm = pt.snowCm;
    }
  }

  return {
    decades,
    snowRegime,
    flowCondition,
    maxRawIceCm: round1(maxRawIceCm),
    maxEffectiveIceCm: round1(maxEffectiveIceCm),
    maxSnowCm: round1(maxSnowCm),
    freezeUpIndex,
    safeSoloIndex,
    peakIceIndex,
    lastSafeSoloIndex,
    iceFreeIndex,
    totalIceDecades,
    approxIceDays: totalIceDecades * 10,
    safeWalkDecades,
    approxSafeWalkDays: safeWalkDecades * 10,
    currentDecadeIndex,
  };
}
