import type {
  AiTacticalBrief,
  BathymetryIntelligence,
  BathymetryPoint,
  BathymetryZoneBand,
  BiteForecastResponse,
  CatchReport,
  FishSpecies,
  ProspectiveZone,
  WaterBody,
  WeatherSnapshot,
} from './types';

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function getWindwardShoreDescription(deg: number): string {
  const norm = ((deg % 360) + 360) % 360;
  // Wind blowing FROM `norm` pushes warm plankton & baitfish TOWARD the opposite lee/windward-receiving bank
  const receivingDeg = (norm + 180) % 360;
  const sectors = [
    'северный берег',
    'северо-восточный берег',
    'восточный берег',
    'юго-восточный берег',
    'южный берег',
    'юго-западный берег',
    'западный берег',
    'северо-западный берег',
  ];
  const idx = Math.round(receivingDeg / 45) % 8;
  return sectors[idx];
}

export function analyzeBathymetryIntelligence(params: {
  waterBody: WaterBody;
  depthPoints: BathymetryPoint[];
  prospectiveZones: ProspectiveZone[];
  weather: WeatherSnapshot | null;
  species: FishSpecies | null;
  month: number;
  regime?: 'open_water' | 'ice';
}): BathymetryIntelligence {
  const {
    waterBody,
    depthPoints,
    prospectiveZones,
    weather,
    species,
    month,
    regime = month === 12 || month <= 3 ? 'ice' : 'open_water',
  } = params;

  const waterTemp = weather?.water_temp_c ?? (regime === 'ice' ? 2.1 : 14.5);
  const windDeg = weather?.wind_direction_deg ?? 225;
  const windMs = weather?.wind_speed_ms ?? 3.2;

  const fallbackMax = waterBody.max_depth_m ?? (waterBody.type === 'reservoir' ? 8.5 : waterBody.type === 'river' ? 6.0 : 4.2);
  const fallbackAvg = waterBody.avg_depth_m ?? round1(fallbackMax * 0.48);

  const depths = depthPoints.map((p) => p.depth_m).filter((d) => Number.isFinite(d) && d > 0);
  const minDepth = depths.length > 0 ? round1(Math.min(...depths)) : 0.6;
  const maxDepth = depths.length > 0 ? round1(Math.max(...depths, fallbackMax * 0.6)) : round1(fallbackMax);
  const avgDepth =
    depths.length > 0
      ? round1(depths.reduce((acc, d) => acc + d, 0) / depths.length)
      : round1(fallbackAvg);

  // Depth distribution across 3 structural horizons:
  // shallow feeding flat (0 - 2.2m), middle slope / edge (2.2 - 5.0m), deep holding basin (> 5.0m)
  let shallowCount = 0;
  let slopeCount = 0;
  let deepCount = 0;

  if (depths.length >= 3) {
    for (const d of depths) {
      if (d <= 2.2) shallowCount += 1;
      else if (d <= 5.0) slopeCount += 1;
      else deepCount += 1;
    }
  } else {
    // Parametric profile when sparse bathymetry
    if (maxDepth <= 3.0) {
      shallowCount = 60;
      slopeCount = 35;
      deepCount = 5;
    } else if (maxDepth <= 6.5) {
      shallowCount = 30;
      slopeCount = 50;
      deepCount = 20;
    } else {
      shallowCount = 22;
      slopeCount = 43;
      deepCount = 35;
    }
  }

  const totalCount = Math.max(1, shallowCount + slopeCount + deepCount);
  const shallowPct = Math.round((shallowCount / totalCount) * 100);
  const slopePct = Math.round((slopeCount / totalCount) * 100);
  const deepPct = Math.max(0, 100 - shallowPct - slopePct);

  const depthBands: BathymetryZoneBand[] = [
    {
      id: 'shallow',
      label: 'Прибрежный полив',
      depth_range_label: '0–2,2 м',
      share_pct: shallowPct,
      point_count: depths.length >= 3 ? shallowCount : 0,
      role_note:
        waterTemp >= 18
          ? 'Утренний и закатный выход за мальком'
          : waterTemp >= 10
            ? 'Прогрев воды, стоянка белой рыбы и щуки-травянки'
            : 'Остывший полив — редкие выходы при оттепели',
    },
    {
      id: 'slope',
      label: 'Бровка и свал',
      depth_range_label: '2,2–5,0 м',
      share_pct: slopePct,
      point_count: depths.length >= 3 ? slopeCount : 0,
      role_note: 'Главная кормовая тропа на перепаде глубин',
    },
    {
      id: 'deep',
      label: 'Русловая яма',
      depth_range_label: `5,0–${Math.max(5.5, maxDepth).toFixed(1).replace('.', ',')} м`,
      share_pct: deepPct,
      point_count: depths.length >= 3 ? deepCount : 0,
      role_note:
        regime === 'ice'
          ? 'Зимовальная стоянка и термостабильный горизонт'
          : 'Дневное укрытие трофейного хищника и крупного леща',
    },
  ];

  const steepestGradient = prospectiveZones.reduce((maxG, z) => {
    return typeof z.gradient_m_per_10m === 'number' && z.gradient_m_per_10m > maxG
      ? z.gradient_m_per_10m
      : maxG;
  }, 0);

  // Thermocline & dissolved oxygen horizon modeling
  let thermoclineDepth: number | null = null;
  let thermoclineStatus: BathymetryIntelligence['thermocline_status'] = 'shallow_uniform';
  let thermoclineNote = 'Глубина невелика — температура и кислород распределены равномерно по всему столбу.';

  const isFlowingRiver = waterBody.type === 'river' && windMs >= 1;

  if (regime === 'ice' || waterTemp <= 4.2) {
    thermoclineStatus = 'winter_inverse';
    if (maxDepth >= 4.0) {
      thermoclineDepth = round1(clamp(maxDepth * 0.68, 2.5, maxDepth - 0.6));
      thermoclineNote = `Зимняя обратная стратификация: у дна теплее (+3…+4°C), рабочий кислородный слой выше ${thermoclineDepth.toFixed(1).replace('.', ',')} м.`;
    } else {
      thermoclineNote = 'Подлёдный мелководный режим: избегайте глухих заиленных карманов без притока.';
    }
  } else if (isFlowingRiver) {
    thermoclineStatus = 'mixing';
    thermoclineNote = 'Проточное перемешивание на течении выравнивает кислород — термоклин не выражен, рыба держится струи и обраток.';
  } else if (maxDepth >= 5.2 && waterTemp >= 16.5 && month >= 5 && month <= 9) {
    thermoclineStatus = 'stratified';
    const windMixingBonus = clamp(windMs * 0.32, 0.2, 2.1);
    const rawThermo = clamp(3.1 + windMixingBonus - (waterTemp - 17) * 0.14, 2.8, maxDepth - 1.0);
    thermoclineDepth = round1(rawThermo);
    thermoclineNote = `Летний термоклин на ~${thermoclineDepth.toFixed(1).replace('.', ',')} м: ниже этого горизонта кислорода мало, хищник жмётся к кромке свала над термоклином.`;
  } else if (maxDepth >= 4.5) {
    thermoclineStatus = 'mixing';
    thermoclineNote = 'Осенне-весеннее перемешивание воды: термоклина нет, крупная рыба смещается на глубинные бровки.';
  }

  // Target depth horizon for species + water body + thermocline cap
  const baseRange = species?.depth_range_m ?? [1.5, Math.min(maxDepth, 5.5)];
  let targetMin = clamp(baseRange[0], 0.4, Math.max(0.8, maxDepth - 0.4));
  let targetMax = clamp(baseRange[1], targetMin + 0.5, maxDepth);

  if (thermoclineStatus === 'stratified' && thermoclineDepth !== null) {
    // Active fish stay at or slightly above thermocline except pure bottom sleepers
    const cappedMax = Math.max(targetMin + 0.6, thermoclineDepth + 0.4);
    targetMax = round1(Math.min(targetMax, cappedMax));
    if (species?.category === 'predator') {
      targetMin = round1(Math.max(targetMin, Math.min(thermoclineDepth - 1.6, targetMax - 1.2)));
    }
  } else if (regime === 'ice' && waterBody.type !== 'river') {
    targetMin = round1(clamp(Math.max(targetMin, avgDepth * 0.8), 1.0, maxDepth));
    targetMax = round1(clamp(Math.max(targetMin + 0.8, maxDepth * 0.9), targetMin + 0.4, maxDepth));
  } else if (waterTemp < 9 && month >= 10) {
    // Autumn cooling: fish drop deeper onto drop-offs
    targetMin = round1(clamp(Math.max(targetMin, avgDepth * 0.85), 1.2, maxDepth));
    targetMax = round1(clamp(Math.max(targetMin + 1.0, maxDepth * 0.92), targetMin + 0.5, maxDepth));
  }

  const targetDepthBand: [number, number] = [round1(targetMin), round1(Math.max(targetMin + 0.3, targetMax))];
  const targetHorizonLabel = `${targetDepthBand[0].toFixed(1).replace('.', ',')}–${targetDepthBand[1].toFixed(1).replace('.', ',')} м`;

  // Lure calibration for target depth & flow
  const midTarget = (targetDepthBand[0] + targetDepthBand[1]) / 2;
  let lureWeightAdvice: string;
  if (regime === 'ice') {
    const morphWeightG = midTarget <= 2.5 ? '0,3–0,6 г' : midTarget <= 5.0 ? '0,7–1,4 г' : '1,5–2,8 г';
    const balancerG = midTarget <= 3.5 ? '5–9 г' : '12–18 г';
    lureWeightAdvice =
      species?.category === 'predator'
        ? `Под горизонт ${targetHorizonLabel}: балансир или виб ${balancerG}, короткий подброс 15–25 см и пауза 4–6 с.`
        : `Под горизонт ${targetHorizonLabel}: вольфрамовая мормышка ${morphWeightG} на леске 0,08–0,10 мм.`;
  } else if (species?.category === 'predator') {
    const jigG =
      waterBody.type === 'river'
        ? `${Math.round(clamp(midTarget * 2.8 + 4, 8, 32))}–${Math.round(clamp(midTarget * 3.5 + 8, 12, 40))} г`
        : `${Math.round(clamp(midTarget * 1.8 + 2, 4, 18))}–${Math.round(clamp(midTarget * 2.4 + 4, 6, 24))} г`;
    lureWeightAdvice =
      midTarget <= 2.2
        ? `Для полива ${targetHorizonLabel}: воблер SR (0,5–1,5 м) или джиг ${jigG} с плавной ступенькой.`
        : `Для свала ${targetHorizonLabel}: джиг-головка / чебурашка ${jigG} или глубокий воблер DR с касанием дна.`;
  } else {
    const feederG =
      waterBody.type === 'river'
        ? `${Math.round(clamp(midTarget * 8 + 30, 40, 110))} г`
        : `${Math.round(clamp(midTarget * 4 + 15, 20, 50))} г`;
    lureWeightAdvice = `Для горизонта ${targetHorizonLabel}: фидерная кормушка ${feederG} на границе ракушки и ила либо поплавок с точным промером глубины.`;
  }

  const receivingBank = getWindwardShoreDescription(windDeg);
  const windwardReliefHint =
    windMs >= 2.5
      ? `При ветре ${windMs.toFixed(1).replace('.', ',')} м/с нагонная волна несёт прогретый планктон и малька на ${receivingBank} — ищите первую бровку именно там.`
      : 'Слабый ветер: ставьте ставку на теневые свалы, впадения ручьёв и резкие перепады рельефа.';

  const topHighlights: string[] = [];
  if (prospectiveZones.length > 0) {
    topHighlights.push(
      ...prospectiveZones.slice(0, 3).map((z) =>
        z.kind === 'dropoff' && z.gradient_m_per_10m
          ? `${z.label} (уклон ${z.gradient_m_per_10m.toFixed(2).replace('.', ',')} м/10м)`
          : z.label
      )
    );
  } else {
    topHighlights.push(
      `Расчётная русловая бровка ~${targetDepthBand[0].toFixed(1).replace('.', ',')}–${targetDepthBand[1].toFixed(1).replace('.', ',')} м`,
      `Прибойный участок (${receivingBank})`
    );
  }

  return {
    water_body_id: waterBody.id,
    point_count: depthPoints.length,
    min_depth_m: minDepth,
    max_depth_m: maxDepth,
    avg_depth_m: avgDepth,
    steepest_gradient_m_per_10m: round1(steepestGradient),
    thermocline_depth_m: thermoclineDepth,
    thermocline_status: thermoclineStatus,
    thermocline_note: thermoclineNote,
    target_depth_band_m: targetDepthBand,
    target_horizon_label: targetHorizonLabel,
    depth_bands: depthBands,
    lure_weight_advice: lureWeightAdvice,
    windward_relief_hint: windwardReliefHint,
    top_structure_highlights: topHighlights,
  };
}

export function buildLocalAiTacticalBrief(params: {
  waterBody: WaterBody;
  bathymetryIntel: BathymetryIntelligence;
  weather: WeatherSnapshot | null;
  forecast: BiteForecastResponse | null;
  species: FishSpecies | null;
  reports: CatchReport[];
  month: number;
}): AiTacticalBrief {
  const { waterBody, bathymetryIntel, weather, forecast, species, reports } = params;
  const spName = species?.name ?? 'Хищник и белая рыба';
  const spId = species?.id ?? 'pike';

  const sortedSlots = [...(forecast?.slots ?? [])].sort((a, b) => b.f_index - a.f_index);
  const bestSlot = sortedSlots[0];

  const pressureMm = weather?.pressure_mmhg ?? 756;
  const pressureTrend =
    weather?.pressure_trend === 'falling'
      ? 'давление падает'
      : weather?.pressure_trend === 'rising'
        ? 'давление растёт'
        : 'давление ровное';

  const relevantReports = reports.filter((r) => r.water_body_id === waterBody.id && r.outcome !== 'no_bite');
  const recentBait = relevantReports[0]?.bait;

  const peakClause = bestSlot
    ? `Оптимальное окно: ${bestSlot.day_label.toLowerCase()} ${bestSlot.hour_interval} (F-${bestSlot.f_index}).`
    : 'Ориентируйтесь на рассвет и предзакатные сумерки.';

  const summary = `${spName} на водоёме «${waterBody.display_label}»: держите снасть в горизонте ${bathymetryIntel.target_horizon_label}. ${peakClause}${
    recentBait ? ` По свежим заметкам сработала приманка «${recentBait}».` : ''
  }`;

  const topZones = [
    ...bathymetryIntel.top_structure_highlights,
    bathymetryIntel.windward_relief_hint,
  ].slice(0, 3);

  const windSpeed = weather?.wind_speed_ms ?? 3;
  const weatherRisk =
    windSpeed >= 8
      ? `Сильный ветер (${windSpeed.toFixed(1).replace('.', ',')} м/с) и ${pressureMm} мм рт. ст. (${pressureTrend}) — выбирайте подветренные бухты и утяжеляйте оснастку.`
      : weather?.pressure_trend === 'falling' && (weather.pressure_delta_6h ?? 0) <= -3
        ? `Перепад давления (${pressureMm} мм, ${pressureTrend}) способен прижать рыбу ко дну — сократите скорость проводки и увеличьте паузы.`
        : `${pressureMm} мм рт. ст. (${pressureTrend}), ветер ${windSpeed.toFixed(1).replace('.', ',')} м/с — условия предсказуемые, можно планомерно облавливать бровки.`;

  return {
    source: 'local-hydro-ai',
    generated_at: new Date().toISOString(),
    species_id: spId,
    species_name: spName,
    summary,
    target_depth_m: bathymetryIntel.target_horizon_label,
    thermocline_note: bathymetryIntel.thermocline_note,
    top_zones: topZones,
    lure_tactic: bathymetryIntel.lure_weight_advice,
    weather_risk: weatherRisk,
  };
}
