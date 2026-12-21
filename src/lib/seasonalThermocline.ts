import { analyzeBathymetryIntelligence } from './bathymetryAi';
import type {
  BathymetryIntelligence,
  BathymetryPoint,
  FishSpecies,
  ProspectiveZone,
  ThermoclineProfile,
  WaterBody,
  WeatherSnapshot,
} from './types';

export const MONTH_NAMES_RU_SHORT = [
  'Янв',
  'Фев',
  'Мар',
  'Апр',
  'Май',
  'Июн',
  'Июл',
  'Авг',
  'Сен',
  'Окт',
  'Ноя',
  'Дек',
] as const;

export const MONTH_NAMES_RU_FULL = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
] as const;

export interface AnnualThermoclineMonthPoint {
  /** 1..12 integer month */
  month: number;
  labelShort: string;
  labelFull: string;
  surfaceTempC: number;
  bottomTempC: number;
  thermoclineDepthM: number | null;
  thermoclineTopM: number | null;
  thermoclineBottomM: number | null;
  peakGradientCPerM: number;
  surfaceOxygenMgL: number;
  bottomOxygenMgL: number;
  status: ThermoclineProfile['status'];
  isIce: boolean;
  phaseLabel: string;
  phaseHex: string;
}

export interface AnnualThermoclineTimeline {
  months: AnnualThermoclineMonthPoint[];
  annualTempBounds: { minTempC: number; maxTempC: number };
  maxThermoclineDepthM: number | null;
  peakSummerMonth: number;
  iceMonthsCount: number;
  stratifiedMonthsCount: number;
}

export interface SeasonPhaseInfo {
  label: string;
  shortLabel: string;
  hex: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Wraps any continuous fractional month position into [1, 13). */
export function wrapMonthPos(monthPos: number): number {
  if (!Number.isFinite(monthPos)) return 1;
  const zeroBased = (((monthPos - 1) % 12) + 12) % 12;
  return 1 + zeroBased;
}

/**
 * Formats a continuous month position (1..12.99) into a human-friendly Russian label,
 * e.g. 7.1 -> "Июль · начало", 7.5 -> "Июль · середина", 7.85 -> "Июль · конец".
 */
export function formatFractionalMonthRu(monthPos: number): string {
  const w = wrapMonthPos(monthPos);
  const idx = clamp(Math.floor(w) - 1, 0, 11);
  const frac = w - Math.floor(w);
  const decade = frac < 0.34 ? 'начало' : frac < 0.67 ? 'середина' : 'конец';
  return `${MONTH_NAMES_RU_FULL[idx]} · ${decade}`;
}

export function getMonthShortRu(monthPos: number): string {
  const w = wrapMonthPos(monthPos);
  const idx = clamp(Math.floor(w) - 1, 0, 11);
  return MONTH_NAMES_RU_SHORT[idx];
}

export function getSeasonPhaseInfo(
  monthPos: number,
  status: ThermoclineProfile['status'],
  surfaceTempC: number
): SeasonPhaseInfo {
  const w = wrapMonthPos(monthPos);
  if (status === 'winter_inverse' || surfaceTempC <= 3.5) {
    return {
      label: 'Зимний ледостав (обратная стратификация)',
      shortLabel: 'Ледостав',
      hex: '#2563EB',
    };
  }
  if (status === 'stratified') {
    if (w < 6.4) {
      return {
        label: 'Формирование летнего термоклина',
        shortLabel: 'Становление',
        hex: '#D97706',
      };
    }
    if (w >= 8.3) {
      return {
        label: 'Позднее лето: опускание термоклина',
        shortLabel: 'Углубление',
        hex: '#EA580C',
      };
    }
    return {
      label: 'Пик летней стратификации',
      shortLabel: 'Стратификация',
      hex: '#EA580C',
    };
  }
  if (status === 'mixing') {
    return w < 7
      ? {
          label: 'Весеннее перемешивание и прогрев',
          shortLabel: 'Весна · оборот',
          hex: '#0D9488',
        }
      : {
          label: 'Осеннее перемешивание (оборот воды)',
          shortLabel: 'Осень · оборот',
          hex: '#0284C7',
        };
  }
  return {
    label: 'Равномерный мелководный прогрев',
    shortLabel: 'Однородный слой',
    hex: '#0891B2',
  };
}

/**
 * Estimates continuous surface water temperature (°C) across fractional months [1, 13)
 * for temperate European/Russian inland waters, calibrated by latitude, basin type, and depth inertia.
 */
export function estimateMonthlySurfaceWaterTempC(params: {
  monthPos: number;
  waterBodyType: WaterBody['type'];
  lat: number;
  maxDepthM: number;
  liveMonth?: number;
  liveTempC?: number | null;
}): number {
  const { monthPos, waterBodyType, lat, maxDepthM, liveMonth, liveTempC } = params;
  const w = wrapMonthPos(monthPos);

  // Latitude adjustment around Central Russia baseline (55.7°N)
  const latOffset = clamp((55.7 - (Number.isFinite(lat) ? lat : 55.7)) * 0.42, -3.5, 4.2);

  // Deep reservoirs/quarries warm later and have higher thermal inertia; shallow ponds peak hotter/earlier
  const depthInertia = clamp((maxDepthM - 4.5) * 0.045, -0.18, 0.36);
  const typePeakOffset =
    waterBodyType === 'pond'
      ? 1.8
      : waterBodyType === 'lake'
        ? 0.4
        : waterBodyType === 'reservoir'
          ? 0.0
          : waterBodyType === 'quarry'
            ? -1.2
            : -0.9; // river

  const typeLagMonths =
    waterBodyType === 'quarry'
      ? 0.32
      : waterBodyType === 'reservoir'
        ? 0.18
        : waterBodyType === 'pond'
          ? -0.18
          : 0.0;

  // Peak water temperature normally arrives ~late July (month ~7.35 + inertia)
  const peakMonth = 7.35 + depthInertia + typeLagMonths;
  const peakTemp = clamp(21.8 + latOffset + typePeakOffset - Math.max(0, maxDepthM - 8) * 0.12, 16.5, 25.5);

  // Smooth cosine seasonal cycle clamped physically at ice-water boundary (~0.8°C)
  const phase = ((w - peakMonth) / 12) * Math.PI * 2;
  const rawCos = Math.cos(phase); // +1 at summer peak, -1 in winter trough
  // Slightly sharpen summer plateau & winter ice dwell for limnological realism
  const shaped = rawCos >= 0 ? Math.pow(rawCos, 0.88) : -Math.pow(-rawCos, 1.08);
  const winterBase = clamp(0.8 + Math.max(0, latOffset - 1.2) * 0.65, 0.8, 3.2);
  let temp = winterBase + ((shaped + 1) * 0.5) * (peakTemp - winterBase);

  // Gently blend a localized anomaly anchor when live weather water temp is supplied
  if (
    typeof liveMonth === 'number' &&
    typeof liveTempC === 'number' &&
    Number.isFinite(liveTempC)
  ) {
    const baseAtLive = (() => {
      const p0 = ((wrapMonthPos(liveMonth) - peakMonth) / 12) * Math.PI * 2;
      const c0 = Math.cos(p0);
      const s0 = c0 >= 0 ? Math.pow(c0, 0.88) : -Math.pow(-c0, 1.08);
      return winterBase + ((s0 + 1) * 0.5) * (peakTemp - winterBase);
    })();
    const delta = clamp(liveTempC - baseAtLive, -3.5, 3.5);
    const wrappedDist = Math.min(
      Math.abs(w - wrapMonthPos(liveMonth)),
      12 - Math.abs(w - wrapMonthPos(liveMonth))
    );
    const weight = Math.exp(-(wrappedDist * wrappedDist) / 2.2);
    temp += delta * weight;
  }

  return round1(clamp(temp, 0.5, 27.5));
}

export interface SeasonalIntelParams {
  waterBody: WaterBody;
  depthPoints: BathymetryPoint[];
  prospectiveZones: ProspectiveZone[];
  weather: WeatherSnapshot | null;
  species: FishSpecies | null;
  monthPos: number;
  liveMonth?: number;
  liveWaterTempC?: number | null;
}

/**
 * Evaluates full bathymetry & thermocline intelligence for a continuous fractional month position [1, 13).
 * Used both by the animated 3D strata viewer and the 2D depth profile during seasonal playback.
 */
export function evaluateSeasonalBathymetryIntel(params: SeasonalIntelParams): {
  monthPos: number;
  surfaceTempC: number;
  regime: 'open_water' | 'ice';
  intel: BathymetryIntelligence;
  phase: SeasonPhaseInfo;
} {
  const {
    waterBody,
    depthPoints,
    prospectiveZones,
    weather,
    species,
    liveMonth,
    liveWaterTempC,
  } = params;
  const monthPos = wrapMonthPos(params.monthPos);
  const intMonth = clamp(Math.floor(monthPos), 1, 12);

  const depths = depthPoints.map((p) => p.depth_m).filter((d) => Number.isFinite(d) && d > 0);
  const fallbackMax =
    waterBody.max_depth_m ??
    (waterBody.type === 'reservoir' ? 8.5 : waterBody.type === 'river' ? 6.0 : 4.2);
  const maxDepthM = depths.length > 0 ? Math.max(...depths, fallbackMax * 0.6) : fallbackMax;

  const surfaceTempC = estimateMonthlySurfaceWaterTempC({
    monthPos,
    waterBodyType: waterBody.type,
    lat: waterBody.center.lat,
    maxDepthM,
    liveMonth,
    liveTempC: liveWaterTempC ?? null,
  });

  const regime: 'open_water' | 'ice' = surfaceTempC <= 3.5 ? 'ice' : 'open_water';

  // Build seasonal weather copy so wind mixing reflects autumn gales vs calm high-summer warmth
  const seasonalWindBase =
    weather?.wind_speed_ms ?? (monthPos >= 9.5 || monthPos <= 3.8 ? 4.4 : 2.9);
  const windWave = 1 + Math.sin(((monthPos - 10.5) / 12) * Math.PI * 2) * 0.25;
  const seasonalWeather: WeatherSnapshot | null = weather
    ? {
        ...weather,
        water_temp_c: surfaceTempC,
        wind_speed_ms: round1(clamp(seasonalWindBase * windWave, 1.0, 8.5)),
      }
    : null;

  const intel = analyzeBathymetryIntelligence({
    waterBody,
    depthPoints,
    prospectiveZones,
    weather: seasonalWeather,
    species,
    month: intMonth,
    regime,
    waterTempOverrideC: surfaceTempC,
    estimatedWaterTempC: surfaceTempC,
  });

  const phase = getSeasonPhaseInfo(monthPos, intel.thermocline_profile.status, surfaceTempC);
  return {
    monthPos,
    surfaceTempC,
    regime,
    intel,
    phase,
  };
}

/**
 * Computes a complete 12-month thermocline & temperature dataset for the annual timeline sparkline
 * and anchors the fixed 3D temperature color scale across the whole year.
 */
export function buildAnnualThermoclineTimeline(params: {
  waterBody: WaterBody;
  depthPoints: BathymetryPoint[];
  prospectiveZones: ProspectiveZone[];
  weather: WeatherSnapshot | null;
  species: FishSpecies | null;
  liveMonth?: number;
  liveWaterTempC?: number | null;
}): AnnualThermoclineTimeline {
  const months: AnnualThermoclineMonthPoint[] = [];
  let minT = Infinity;
  let maxT = -Infinity;
  let maxThermoDepth: number | null = null;
  let peakSummerMonth = 7;
  let peakSummerTemp = -Infinity;
  let iceMonthsCount = 0;
  let stratifiedMonthsCount = 0;

  for (let m = 1; m <= 12; m += 1) {
    const res = evaluateSeasonalBathymetryIntel({
      ...params,
      monthPos: m + 0.5, // mid-month sample
    });
    const p = res.intel.thermocline_profile;
    const isIce = res.regime === 'ice' || p.status === 'winter_inverse';
    if (isIce) iceMonthsCount += 1;
    if (p.status === 'stratified') stratifiedMonthsCount += 1;

    if (p.surface_temp_c > peakSummerTemp) {
      peakSummerTemp = p.surface_temp_c;
      peakSummerMonth = m;
    }
    if (p.thermocline_depth_m !== null && p.status === 'stratified') {
      maxThermoDepth =
        maxThermoDepth === null ? p.thermocline_depth_m : Math.max(maxThermoDepth, p.thermocline_depth_m);
    }

    minT = Math.min(minT, p.surface_temp_c, p.bottom_temp_c);
    maxT = Math.max(maxT, p.surface_temp_c, p.bottom_temp_c);

    const firstLayer = p.layers[0];
    const lastLayer = p.layers[p.layers.length - 1];

    months.push({
      month: m,
      labelShort: MONTH_NAMES_RU_SHORT[m - 1],
      labelFull: MONTH_NAMES_RU_FULL[m - 1],
      surfaceTempC: p.surface_temp_c,
      bottomTempC: p.bottom_temp_c,
      thermoclineDepthM: p.status === 'stratified' ? p.thermocline_depth_m : null,
      thermoclineTopM: p.status === 'stratified' ? p.thermocline_top_m : null,
      thermoclineBottomM: p.status === 'stratified' ? p.thermocline_bottom_m : null,
      peakGradientCPerM: p.peak_gradient_c_per_m,
      surfaceOxygenMgL: firstLayer ? firstLayer.oxygen_mg_l : 10,
      bottomOxygenMgL: lastLayer ? lastLayer.oxygen_mg_l : 7,
      status: p.status,
      isIce,
      phaseLabel: res.phase.shortLabel,
      phaseHex: res.phase.hex,
    });
  }

  return {
    months,
    annualTempBounds: {
      minTempC: Math.floor(Math.max(0, Number.isFinite(minT) ? minT : 0)),
      maxTempC: Math.ceil(Math.max(12, Number.isFinite(maxT) ? maxT : 24)),
    },
    maxThermoclineDepthM: maxThermoDepth,
    peakSummerMonth,
    iceMonthsCount,
    stratifiedMonthsCount,
  };
}
