import type { BiteForecastResponse, WaterBody, WeatherSnapshot } from './types';

export type IceStructureType = 'clear' | 'layered' | 'white_snow' | 'spring_porous';
export type SnowDensityType = 'fluffy' | 'compacted' | 'wet';
export type IceFlowCondition = 'calm' | 'mild_current' | 'strong_current' | 'springs';

export type IceSafetyLevel =
  | 'danger'
  | 'caution_solo'
  | 'safe_solo'
  | 'safe_group'
  | 'safe_snowmobile'
  | 'safe_vehicle';

export interface IceLoadAllowance {
  id: 'solo' | 'group' | 'snowmobile' | 'vehicle';
  label: string;
  requiredCm: number;
  status: 'allowed' | 'risk' | 'forbidden';
  statusLabel: string;
}

export interface IceDayPoint {
  dayIndex: number;
  label: string;
  dateIso: string | null;
  airTempC: number;
  snowCm: number;
  rawIceCm: number;
  effectiveIceCm: number;
  dailyDeltaCm: number;
  fddAccum: number;
  thawAccum: number;
}

export interface IceSafetyInputs {
  initialIceCm: number;
  snowDepthCm: number;
  snowDensity: SnowDensityType;
  iceStructure: IceStructureType;
  flowCondition: IceFlowCondition;
  forecastDays: 7 | 14;
  dailyTempsC: number[];
  dayLabels: string[];
  dayDates: (string | null)[];
  dataSourceLabel: string;
}

export interface IceSafetyResult {
  days: IceDayPoint[];
  finalRawIceCm: number;
  finalEffectiveIceCm: number;
  finalSnowCm: number;
  totalDeltaCm: number;
  avgAirTempC: number;
  totalFdd: number;
  totalThawDegreeDays: number;
  structureFactor: number;
  flowFactor: number;
  springSofteningFactor: number;
  combinedSafetyFactor: number;
  safetyLevel: IceSafetyLevel;
  verdictTitle: string;
  verdictDescription: string;
  verdictAction: string;
  loads: IceLoadAllowance[];
  warnings: string[];
  isThawing: boolean;
  hasSnowInsulation: boolean;
  estimatedDaysToSafeSolo: number | null;
}

export const ICE_STRUCTURE_META: Record<
  IceStructureType,
  { label: string; shortLabel: string; factor: number; description: string }
> = {
  clear: {
    label: 'Монолитный прозрачный',
    shortLabel: 'Монолит',
    factor: 1.0,
    description: 'Прочный тёмный «чёрный» лёд без пузырьков воздуха.',
  },
  layered: {
    label: 'Слоёный (с наледью)',
    shortLabel: 'Слоёный',
    factor: 0.78,
    description: 'Чередование льда и замерзшей снежной каши после оттепели.',
  },
  white_snow: {
    label: 'Мутный снежный (шуга)',
    shortLabel: 'Мутный',
    factor: 0.52,
    description: 'Молочно-белый пористый лёд — вдвое слабее монолитного.',
  },
  spring_porous: {
    label: 'Весенний рыхлый',
    shortLabel: 'Игольчатый',
    factor: 0.45,
    description: 'Кристаллический «игольчатый» лёд — ломается без предупреждения.',
  },
};

export const SNOW_DENSITY_META: Record<
  SnowDensityType,
  { label: string; conductivityWmK: number; meltCmPerDegDay: number; note: string }
> = {
  fluffy: {
    label: 'Пушистый',
    conductivityWmK: 0.20,
    meltCmPerDegDay: 0.58,
    note: 'Сильная теплоизоляция — сильно тормозит намерзание.',
  },
  compacted: {
    label: 'Плотный',
    conductivityWmK: 0.30,
    meltCmPerDegDay: 0.44,
    note: 'Типичный ветровой наст на открытых водоёмах.',
  },
  wet: {
    label: 'Мокрый',
    conductivityWmK: 0.42,
    meltCmPerDegDay: 0.38,
    note: 'Тяжёлый слой давит на лёд и провоцирует выход воды в трещины.',
  },
};

export const ICE_FLOW_META: Record<
  IceFlowCondition,
  { label: string; factor: number; warning: string | null }
> = {
  calm: {
    label: 'Стоячая вода',
    factor: 1.0,
    warning: null,
  },
  mild_current: {
    label: 'Слабое течение',
    factor: 0.85,
    warning: 'На участке с течением, у впадения ручьёв и дамб лёд обычно тоньше расчётного на 15–25%.',
  },
  strong_current: {
    label: 'Течение реки',
    factor: 0.65,
    warning: 'Активное течение подмывает лёд снизу — обходите перекаты, сужения и стрежень реки.',
  },
  springs: {
    label: 'Ключи / сброс',
    factor: 0.58,
    warning: 'Выходы грунтовых ключей и тёплого сброса создают скрытые промоины даже в сильный мороз.',
  },
};

const K_ICE_WMK = 2.2;
const RHO_L_JM3 = 306_000_000; // latent heat of fusion per m^3 of freshwater ice
const SECONDS_PER_DAY = 86_400;
// Empirical air-film & thin-ice boundary layer equivalent ice thickness (m)
const BOUNDARY_ICE_EQ_M = 0.095;
// Diffusivity coefficient (k_i / (rho_i * L_f) * 86400) ~= 0.000621 m^2 / (°C * day)
const STEFAN_COEFF = (K_ICE_WMK * SECONDS_PER_DAY) / RHO_L_JM3;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function inferDefaultFlowCondition(waterBody: WaterBody): IceFlowCondition {
  if (waterBody.type === 'river') return 'strong_current';
  if (waterBody.type === 'reservoir' || Boolean(waterBody.connected_to)) return 'mild_current';
  return 'calm';
}

function formatDayShortLabel(dateIso: string | null, dayOffset: number): string {
  if (dayOffset === 0) return 'Сег';
  if (dayOffset === 1) return 'Звт';
  if (dateIso && /^\d{4}-\d{2}-\d{2}/.test(dateIso)) {
    const [, mm, dd] = dateIso.slice(0, 10).split('-');
    return `${dd}.${mm}`;
  }
  return `Д${dayOffset + 1}`;
}

/**
 * Derives realistic initial ice-calculator inputs from the selected water body's
 * weather snapshot, hourly temperature series, and winter/ice phase.
 */
export function deriveDefaultIceInputs(params: {
  waterBody: WaterBody;
  weather: WeatherSnapshot | null;
  forecast: BiteForecastResponse | null;
  forecastDays?: 7 | 14;
  now?: Date;
}): IceSafetyInputs {
  const { waterBody, weather, forecast, forecastDays = 7, now = new Date() } = params;
  const month = now.getMonth() + 1;
  const flowCondition = inferDefaultFlowCondition(waterBody);

  // Build daily mean temperatures from hourly Open-Meteo data when present
  const dailyMap = new Map<string, { sum: number; count: number }>();
  if (weather?.hourly && weather.hourly.length > 0) {
    for (const pt of weather.hourly) {
      if (!Number.isFinite(pt.temp_c) || !pt.time) continue;
      const dayKey = pt.time.slice(0, 10);
      const prev = dailyMap.get(dayKey) ?? { sum: 0, count: 0 };
      prev.sum += pt.temp_c;
      prev.count += 1;
      dailyMap.set(dayKey, prev);
    }
  }

  const sortedDays = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateIso, agg]) => ({
      dateIso,
      avgTempC: round1(agg.sum / Math.max(1, agg.count)),
    }));

  const fallbackBaseTemp =
    weather && Number.isFinite(weather.air_temp_c)
      ? weather.air_temp_c
      : month === 1 || month === 2
        ? -9
        : month === 12
          ? -5
          : month === 3 || month === 11
            ? -1
            : 14;

  const avg7 = weather?.avg_air_temp_7d_c ?? fallbackBaseTemp;
  const avg14 = weather?.avg_air_temp_14d_c ?? avg7;

  const dailyTempsC: number[] = [];
  const dayLabels: string[] = [];
  const dayDates: (string | null)[] = [];

  let dataSourceLabel =
    sortedDays.length >= 2
      ? `Метеопрогноз (${Math.min(sortedDays.length, forecastDays)} дн.)`
      : weather
        ? 'Текущая погода'
        : 'Сезонная оценка (офлайн)';

  for (let i = 0; i < forecastDays; i += 1) {
    if (i < sortedDays.length) {
      const entry = sortedDays[i];
      dailyTempsC.push(entry.avgTempC);
      dayDates.push(entry.dateIso);
      dayLabels.push(formatDayShortLabel(entry.dateIso, i));
    } else {
      const dt = new Date(now.getTime() + i * 86_400_000);
      const dateIso = dt.toISOString().slice(0, 10);
      const lastKnown = dailyTempsC.length > 0 ? dailyTempsC[dailyTempsC.length - 1] : fallbackBaseTemp;
      // Gently drift toward seasonal 7d/14d baseline beyond direct forecast horizon
      const drift = (avg7 - lastKnown) * 0.25;
      dailyTempsC.push(round1(clamp(lastKnown + drift, -35, 35)));
      dayDates.push(dateIso);
      dayLabels.push(formatDayShortLabel(dateIso, i));
    }
  }

  // Estimate starting ice thickness & snow cover from recent air temps / ice phase
  let initialIceCm = 0;
  let snowDepthCm = 0;
  let iceStructure: IceStructureType = 'clear';

  if (forecast?.regime === 'ice' || avg14 <= -1 || avg7 <= -2) {
    const roughFddPrior = Math.max(0, -avg14) * 14 + Math.max(0, -avg7) * 5;
    const roughBareCm =
      (-BOUNDARY_ICE_EQ_M + Math.sqrt(BOUNDARY_ICE_EQ_M ** 2 + 2 * STEFAN_COEFF * roughFddPrior)) * 100;
    const monthMult =
      forecast?.ice_phase === 'first_ice'
        ? 0.55
        : forecast?.ice_phase === 'last_ice'
          ? 0.82
          : month === 1 || month === 2
            ? 0.92
            : 0.65;
    initialIceCm = Math.round(clamp(roughBareCm * monthMult * ICE_FLOW_META[flowCondition].factor, 0, 55));

    if (forecast?.ice_phase === 'last_ice') {
      snowDepthCm = 4;
      iceStructure = 'spring_porous';
    } else if (forecast?.ice_phase === 'first_ice') {
      snowDepthCm = 3;
      iceStructure = 'clear';
    } else {
      snowDepthCm = avg14 <= -6 ? 14 : 8;
      iceStructure = 'layered';
    }
  } else {
    // Open water / warm weather: default to 0 cm so user can simulate a freeze snap immediately
    initialIceCm = 0;
    snowDepthCm = 0;
    iceStructure = 'clear';
    if (sortedDays.length === 0 && !weather) {
      dataSourceLabel = 'Сезонная оценка (офлайн)';
    }
  }

  return {
    initialIceCm,
    snowDepthCm,
    snowDensity: 'compacted',
    iceStructure,
    flowCondition,
    forecastDays,
    dailyTempsC,
    dayLabels,
    dayDates,
    dataSourceLabel,
  };
}

/**
 * Pure physics simulation of lake/river ice thickness & load-bearing safety
 * based on daily air temperatures and snow cover (modified Stefan-Ashton model).
 */
export function simulateIceGrowthAndSafety(params: {
  waterBody: Pick<WaterBody, 'name' | 'display_label' | 'type' | 'max_depth_m' | 'avg_depth_m' | 'connected_to' | 'vegetation_index'>;
  inputs: IceSafetyInputs;
}): IceSafetyResult {
  const { waterBody, inputs } = params;
  const horizon = inputs.forecastDays;
  const temps = inputs.dailyTempsC.slice(0, horizon);
  while (temps.length < horizon) {
    temps.push(temps.length > 0 ? temps[temps.length - 1] : -5);
  }

  const snowMeta = SNOW_DENSITY_META[inputs.snowDensity];
  const structureBase = ICE_STRUCTURE_META[inputs.iceStructure].factor;
  const flowFactor = ICE_FLOW_META[inputs.flowCondition].factor;

  let hIceM = Math.max(0, inputs.initialIceCm) / 100;
  let hSnowCm = Math.max(0, inputs.snowDepthCm);
  let fddAccum = 0;
  let thawAccum = 0;
  let sumTemp = 0;
  let estimatedDaysToSafeSolo: number | null = null;

  const days: IceDayPoint[] = [];

  for (let i = 0; i < horizon; i += 1) {
    const airT = clamp(Number.isFinite(temps[i]) ? temps[i] : 0, -45, 35);
    sumTemp += airT;
    const prevIceCm = hIceM * 100;

    if (airT < 0) {
      const fdd = -airT;
      fddAccum += fdd;
      const hSnowM = hSnowCm / 100;
      const thermalResistanceM =
        hIceM + (K_ICE_WMK / snowMeta.conductivityWmK) * hSnowM + BOUNDARY_ICE_EQ_M;

      // Differential Stefan step with snow cover insulation & modest under-ice current heat loss
      const rawGrowM = (STEFAN_COEFF * fdd) / Math.max(BOUNDARY_ICE_EQ_M, thermalResistanceM);
      const currentGrowthFactor =
        inputs.flowCondition === 'strong_current'
          ? 0.72
          : inputs.flowCondition === 'springs'
            ? 0.62
            : inputs.flowCondition === 'mild_current'
              ? 0.9
              : 1.0;

      hIceM = Math.max(0, hIceM + rawGrowM * currentGrowthFactor);
    } else if (airT > 0) {
      thawAccum += airT;
      // Snow absorbs heat & melts before bare ice loses major thickness
      if (hSnowCm > 0) {
        const meltSnow = airT * snowMeta.meltCmPerDegDay;
        if (meltSnow <= hSnowCm) {
          hSnowCm = Math.max(0, hSnowCm - meltSnow);
          // Slight under-snow warming / slush weakening
          hIceM = Math.max(0, hIceM - airT * 0.0007);
        } else {
          const leftoverFraction = (meltSnow - hSnowCm) / Math.max(0.01, meltSnow);
          hSnowCm = 0;
          hIceM = Math.max(0, hIceM - airT * leftoverFraction * 0.0046);
        }
      } else {
        // Bare ice melts faster under warm air & radiation
        const meltIceM = airT * 0.0048;
        hIceM = Math.max(0, hIceM - meltIceM);
      }
    }

    const rawIceCm = round1(clamp(hIceM * 100, 0, 120));
    // Sustained thaw softens crystal bonds ("игольчатый лёд"), dropping bearing strength
    const daySpringFactor =
      thawAccum > 20 ? 0.56 : thawAccum > 10 ? 0.72 : thawAccum > 4 ? 0.86 : 1.0;
    const effFactor = clamp(structureBase * flowFactor * daySpringFactor, 0.28, 1.0);
    const effectiveIceCm = round1(rawIceCm * effFactor);
    const dailyDeltaCm = round1(rawIceCm - prevIceCm);

    if (estimatedDaysToSafeSolo === null && effectiveIceCm >= 10) {
      estimatedDaysToSafeSolo = i + 1;
    }

    days.push({
      dayIndex: i + 1,
      label: inputs.dayLabels[i] ?? `Д${i + 1}`,
      dateIso: inputs.dayDates[i] ?? null,
      airTempC: round1(airT),
      snowCm: round1(hSnowCm),
      rawIceCm,
      effectiveIceCm,
      dailyDeltaCm,
      fddAccum: round1(fddAccum),
      thawAccum: round1(thawAccum),
    });
  }

  const last = days[days.length - 1];
  const finalRawIceCm = last ? last.rawIceCm : round1(inputs.initialIceCm);
  const finalEffectiveIceCm = last ? last.effectiveIceCm : 0;
  const finalSnowCm = last ? last.snowCm : round1(inputs.snowDepthCm);
  const totalDeltaCm = round1(finalRawIceCm - inputs.initialIceCm);
  const avgAirTempC = round1(sumTemp / Math.max(1, horizon));

  const springSofteningFactor =
    thawAccum > 20 ? 0.56 : thawAccum > 10 ? 0.72 : thawAccum > 4 ? 0.86 : 1.0;
  const combinedSafetyFactor = round1(clamp(structureBase * flowFactor * springSofteningFactor, 0.28, 1.0) * 100) / 100;

  let safetyLevel: IceSafetyLevel = 'danger';
  let verdictTitle = 'Опасно: выход на лёд запрещён';
  let verdictDescription =
    'Несущей толщины недостаточно даже для одного человека. Высокий риск мгновенного провала.';
  let verdictAction = 'Ловля возможна только с берега или с открытой воды.';

  if (finalEffectiveIceCm >= 30) {
    safetyLevel = 'safe_vehicle';
    verdictTitle = 'Высокая прочность (допустим транспорт)';
    verdictDescription =
      'Расчётная несущая толщина соответствует прочному монолиту. Выезд техники — только на проверенных ледовых трассах.';
    verdictAction = 'Избегайте торосов, трещин, береговых закраин и зон с течением.';
  } else if (finalEffectiveIceCm >= 20) {
    safetyLevel = 'safe_snowmobile';
    verdictTitle = 'Прочный лёд (пешком и снегоход)';
    verdictDescription =
      'Безопасно для группы рыбаков, санок и лёгкой зимней техники (мотобуксировщик, снегоход).';
    verdictAction = 'Держите дистанцию между снегоходами и обходите устья притоков.';
  } else if (finalEffectiveIceCm >= 15) {
    safetyLevel = 'safe_group';
    verdictTitle = 'Устойчивый лёд для группы';
    verdictDescription =
      'Подходит для коллективной рыбалки и бурения лунок с соблюдением безопасной дистанции 3–5 м.';
    verdictAction = 'Не собирайтесь плотной группой на одном пятачке.';
  } else if (finalEffectiveIceCm >= 10) {
    safetyLevel = 'safe_solo';
    verdictTitle = 'Допустим одиночный выход пешком';
    verdictDescription =
      'Толщина позволяет одиночную ловлю на спокойных участках, но при оттепели и снеге запас прочности невелик.';
    verdictAction = 'Возьмите спасалки, пешню и проверьте лёд вдоль берега.';
  } else if (finalEffectiveIceCm >= 7) {
    safetyLevel = 'caution_solo';
    verdictTitle = 'Критически тонкий лёд';
    verdictDescription =
      'На грани минимального допуска для одного человека. Малейший снег, камыш или течение снижают прочность ниже порога.';
    verdictAction = 'Выход крайне рискован: обязательны пешня, спасалки и страховочная верёвка.';
  }

  const makeLoad = (
    id: IceLoadAllowance['id'],
    label: string,
    requiredCm: number
  ): IceLoadAllowance => {
    if (finalEffectiveIceCm >= requiredCm) {
      return { id, label, requiredCm, status: 'allowed', statusLabel: 'Допустимо' };
    }
    if (finalEffectiveIceCm >= requiredCm * 0.8) {
      return { id, label, requiredCm, status: 'risk', statusLabel: 'С риском' };
    }
    return { id, label, requiredCm, status: 'forbidden', statusLabel: 'Нельзя' };
  };

  const loads: IceLoadAllowance[] = [
    makeLoad('solo', '1 рыбак (пешком)', 10),
    makeLoad('group', 'Группа 3–5 чел.', 15),
    makeLoad('snowmobile', 'Снегоход / мотопёс', 20),
    makeLoad('vehicle', 'Легковой авто', 30),
  ];

  // Context-aware risk notices for the selected water body
  const warnings: string[] = [];
  const flowWarn = ICE_FLOW_META[inputs.flowCondition].warning;
  if (flowWarn) warnings.push(flowWarn);

  if (inputs.snowDepthCm >= 18) {
    warnings.push(
      `Снежный покров ${Math.round(inputs.snowDepthCm)} см работает как «одеяло»: замедляет намерзание в 2–3 раза и скрывает промоины и трещины.`
    );
  }
  if (inputs.snowDensity === 'wet' && inputs.snowDepthCm >= 8) {
    warnings.push(
      'Мокрый снег нагружает ледовую плиту сверху, выдавливая воду через лунки и ускоряя образование наледи.'
    );
  }
  if (thawAccum >= 10) {
    warnings.push(
      'Продолжительная оттепель меняет структуру льда на пористую — даже при большой толщине он теряет до 30–45% прочности.'
    );
  }
  if (inputs.iceStructure === 'white_snow' || inputs.iceStructure === 'spring_porous') {
    warnings.push(
      `${ICE_STRUCTURE_META[inputs.iceStructure].label}: используйте коэффициент осторожности — прочность заметно ниже прозрачного монолита.`
    );
  }
  if ((waterBody.max_depth_m ?? 0) >= 8 && inputs.initialIceCm <= 12 && avgAirTempC < 0) {
    warnings.push(
      'Глубокая чаша остывает медленнее мелководья — над центральной ямой лёд формируется на 4–7 дней позже заливов.'
    );
  }
  if (waterBody.vegetation_index === 'algal_bloom') {
    warnings.push(
      'В зарослях тростника и у коряг образуются газовые полыньи и ослабленные зоны льда.'
    );
  }

  return {
    days,
    finalRawIceCm,
    finalEffectiveIceCm,
    finalSnowCm,
    totalDeltaCm,
    avgAirTempC,
    totalFdd: round1(fddAccum),
    totalThawDegreeDays: round1(thawAccum),
    structureFactor: structureBase,
    flowFactor,
    springSofteningFactor,
    combinedSafetyFactor,
    safetyLevel,
    verdictTitle,
    verdictDescription,
    verdictAction,
    loads,
    warnings,
    isThawing: thawAccum > fddAccum || totalDeltaCm < -0.2,
    hasSnowInsulation: inputs.snowDepthCm >= 5,
    estimatedDaysToSafeSolo,
  };
}
