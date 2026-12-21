import type {
  AiTacticalBrief,
  BathymetryIntelligence,
  BathymetryPoint,
  BathymetryZoneBand,
  BiteForecastResponse,
  CatchReport,
  FishSpecies,
  ProspectiveZone,
  ThermoclineLayerPoint,
  ThermoclineProfile,
  ThermoclineZoneSummary,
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

function formatRuNum(n: number, digits = 1): string {
  return n.toFixed(digits).replace('.', ',');
}

function clarityLabelRu(clarity: WaterBody['water_clarity']): string {
  if (clarity === 'clear') return 'Прозрачная (глубокий прогрев)';
  if (clarity === 'murky') return 'Мутная (поверхностный прогрев)';
  return 'Умеренная прозрачность';
}

function computeOxygenMgL(params: {
  tempC: number;
  depthM: number;
  maxDepth: number;
  status: BathymetryIntelligence['thermocline_status'];
  thermoclineBottomM: number | null;
  vegetationIndex: WaterBody['vegetation_index'];
  waterBodyType: WaterBody['type'];
}): number {
  const { tempC, depthM, maxDepth, status, thermoclineBottomM, vegetationIndex, waterBodyType } = params;
  // Standard cold/warm fresh-water oxygen saturation approximation
  const sat = clamp(14.55 - 0.37 * tempC + 0.0048 * tempC * tempC, 7.0, 14.2);

  if (status === 'mixing' || status === 'shallow_uniform') {
    const gentleDrop = waterBodyType === 'river' ? 0.96 : clamp(0.95 - (depthM / Math.max(1, maxDepth)) * 0.08, 0.84, 0.96);
    return round1(sat * gentleDrop);
  }

  if (status === 'winter_inverse') {
    const nearMudRatio = clamp(depthM / Math.max(1, maxDepth), 0, 1);
    const algalPenalty = vegetationIndex === 'algal_bloom' ? 0.24 : vegetationIndex === 'moderate' ? 0.12 : 0.05;
    const depthFactor =
      waterBodyType === 'river'
        ? 0.92
        : clamp(0.93 - Math.pow(nearMudRatio, 1.8) * (0.22 + algalPenalty), 0.32, 0.94);
    return round1(sat * depthFactor);
  }

  // Summer stratified: rich epilimnion, steep drop through thermocline into hypoxic hypolimnion
  const bottomLimit = thermoclineBottomM ?? maxDepth * 0.6;
  const algalHypoxia = vegetationIndex === 'algal_bloom' ? 0.22 : vegetationIndex === 'moderate' ? 0.42 : 0.58;
  if (depthM <= Math.max(0.5, bottomLimit - 1.2)) {
    return round1(sat * 0.95);
  }
  const belowSpan = Math.max(0.8, maxDepth - bottomLimit + 1.2);
  const ratio = clamp((depthM - (bottomLimit - 1.2)) / belowSpan, 0, 1);
  const factor = 0.95 - ratio * (0.95 - algalHypoxia);
  return round1(clamp(sat * factor, 1.2, 13.8));
}

export function analyzeBathymetryIntelligence(params: {
  waterBody: WaterBody;
  depthPoints: BathymetryPoint[];
  prospectiveZones: ProspectiveZone[];
  weather: WeatherSnapshot | null;
  species: FishSpecies | null;
  month: number;
  regime?: 'open_water' | 'ice';
  waterTempOverrideC?: number | null;
  estimatedWaterTempC?: number | null;
}): BathymetryIntelligence {
  const {
    waterBody,
    depthPoints,
    prospectiveZones,
    weather,
    species,
    month,
    waterTempOverrideC = null,
    estimatedWaterTempC = null,
  } = params;

  const hasTempOverride = typeof waterTempOverrideC === 'number' && Number.isFinite(waterTempOverrideC);
  const defaultRegime = params.regime ?? (month === 12 || month <= 3 ? 'ice' : 'open_water');
  const waterTemp = round1(
    hasTempOverride
      ? clamp(waterTempOverrideC, -0.5, 30)
      : estimatedWaterTempC ?? weather?.water_temp_c ?? (defaultRegime === 'ice' ? 2.1 : 14.5)
  );
  const regime: 'open_water' | 'ice' = hasTempOverride
    ? waterTemp <= 3.5
      ? 'ice'
      : 'open_water'
    : defaultRegime;

  const windDeg = weather?.wind_direction_deg ?? 225;
  const windMs = weather?.wind_speed_ms ?? 3.2;

  const fallbackMax =
    waterBody.max_depth_m ?? (waterBody.type === 'reservoir' ? 8.5 : waterBody.type === 'river' ? 6.0 : 4.2);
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
      depth_range_label: `5,0–${formatRuNum(Math.max(5.5, maxDepth))} м`,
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

  // Bathymetry shape metrics feeding the thermocline model
  const deepBasinCount = depths.filter((d) => d >= maxDepth * 0.55).length;
  const deepBasinRatio = depths.length > 0 ? deepBasinCount / depths.length : 0.3;
  const morphometricShelterShift =
    deepBasinRatio >= 0.4 || steepestGradient >= 1.2
      ? -0.3
      : deepBasinRatio <= 0.2
        ? 0.25
        : 0;

  // Thermocline & dissolved oxygen horizon modeling from bathymetry + surface water temperature
  let thermoclineDepth: number | null = null;
  let thermoclineTop: number | null = null;
  let thermoclineBottom: number | null = null;
  let thermoclineStatus: BathymetryIntelligence['thermocline_status'] = 'shallow_uniform';
  let thermoclineNote =
    'Глубина невелика — температура и кислород распределены равномерно по всему столбу.';
  let bottomTemp = waterTemp;

  const isFlowingRiver = waterBody.type === 'river' && windMs >= 0.8;
  const activeMonth = hasTempOverride
    ? waterTemp >= 14.5
      ? 7
      : waterTemp <= 3.5
        ? 1
        : 10
    : month;

  if (regime === 'ice' || waterTemp <= 4.1) {
    thermoclineStatus = 'winter_inverse';
    if (maxDepth >= 4.0) {
      const basinFactor = clamp((avgDepth / Math.max(1, maxDepth)) * 0.16 + 0.58, 0.55, 0.75);
      thermoclineDepth = round1(clamp(maxDepth * basinFactor, 2.5, maxDepth - 0.6));
      const bandHalf = clamp(maxDepth * 0.11, 0.45, 1.2);
      thermoclineTop = round1(Math.max(0.8, thermoclineDepth - bandHalf));
      thermoclineBottom = round1(Math.min(maxDepth - 0.2, thermoclineDepth + bandHalf));
      bottomTemp = round1(clamp(3.2 + Math.min(0.8, (maxDepth - 4) * 0.1), Math.max(waterTemp + 0.4, 2.6), 4.0));
      thermoclineNote = `Зимняя обратная стратификация: подо льдом ${formatRuNum(waterTemp)}°C, у дна до +${formatRuNum(bottomTemp)}°C; рабочий кислородный слой выше ${formatRuNum(thermoclineDepth)} м.`;
    } else {
      bottomTemp = round1(clamp(waterTemp + 1.1, waterTemp, 3.6));
      thermoclineNote =
        'Подлёдный мелководный режим: избегайте глухих заиленных карманов без притока.';
    }
  } else if (isFlowingRiver) {
    thermoclineStatus = 'mixing';
    bottomTemp = round1(Math.max(4.0, waterTemp - 0.5));
    thermoclineNote =
      'Проточное перемешивание на течении выравнивает кислород — термоклин не выражен, рыба держится струи и обраток.';
  } else if (maxDepth >= 4.5 && waterTemp >= 14.0 && activeMonth >= 5 && activeMonth <= 9) {
    thermoclineStatus = 'stratified';
    const windMixingBonus = clamp(windMs * 0.32, 0.2, 2.1);
    const clarityShift =
      waterBody.water_clarity === 'clear' ? 0.5 : waterBody.water_clarity === 'murky' ? -0.45 : 0;
    const quarryShift = waterBody.type === 'quarry' ? -0.45 : 0;
    const rawThermo = clamp(
      3.1 + windMixingBonus + clarityShift + morphometricShelterShift + quarryShift - (waterTemp - 17) * 0.14,
      Math.min(2.6, maxDepth * 0.36),
      maxDepth - 0.9
    );
    thermoclineDepth = round1(rawThermo);
    const bandHalf = clamp(0.65 + windMs * 0.08, 0.6, 1.3);
    thermoclineTop = round1(Math.max(0.9, thermoclineDepth - bandHalf));
    thermoclineBottom = round1(Math.min(maxDepth - 0.3, thermoclineDepth + bandHalf));
    // Deep lakes/quarries retain cold hypolimnion near 5.5-9°C; shallower basins stay warmer
    const rawHypo = clamp(15.5 - maxDepth * 0.72 + (waterTemp - 18) * 0.18, 5.2, waterTemp - 2.8);
    bottomTemp = round1(Math.max(4.2, rawHypo));
    thermoclineNote = `Летний термоклин на ${formatRuNum(thermoclineTop)}–${formatRuNum(thermoclineBottom)} м (ядро ~${formatRuNum(thermoclineDepth)} м): ниже кислорода мало, хищник жмётся к кромке свала над термоклином.`;
  } else if (maxDepth >= 4.5) {
    thermoclineStatus = 'mixing';
    bottomTemp = round1(Math.max(4.0, waterTemp - 0.8));
    thermoclineNote =
      'Осенне-весеннее перемешивание воды: термоклина нет, крупная рыба смещается на глубинные бровки.';
  } else {
    bottomTemp = round1(Math.max(3.8, waterTemp - 0.6));
  }

  // Target depth horizon for species + water body + thermocline cap
  const baseRange = species?.depth_range_m ?? [1.5, Math.min(maxDepth, 5.5)];
  let targetMin = clamp(baseRange[0], 0.4, Math.max(0.8, maxDepth - 0.4));
  let targetMax = clamp(baseRange[1], targetMin + 0.5, maxDepth);

  if (thermoclineStatus === 'stratified' && thermoclineDepth !== null) {
    const cappedMax = Math.max(targetMin + 0.6, thermoclineDepth + 0.4);
    targetMax = round1(Math.min(targetMax, cappedMax));
    if (species?.category === 'predator') {
      targetMin = round1(Math.max(targetMin, Math.min(thermoclineDepth - 1.6, targetMax - 1.2)));
    }
  } else if (regime === 'ice' && waterBody.type !== 'river') {
    targetMin = round1(clamp(Math.max(targetMin, avgDepth * 0.8), 1.0, maxDepth));
    targetMax = round1(clamp(Math.max(targetMin + 0.8, maxDepth * 0.9), targetMin + 0.4, maxDepth));
  } else if (waterTemp < 9 && activeMonth >= 10) {
    targetMin = round1(clamp(Math.max(targetMin, avgDepth * 0.85), 1.2, maxDepth));
    targetMax = round1(clamp(Math.max(targetMin + 1.0, maxDepth * 0.92), targetMin + 0.5, maxDepth));
  }

  const targetDepthBand: [number, number] = [round1(targetMin), round1(Math.max(targetMin + 0.3, targetMax))];
  const targetHorizonLabel = `${formatRuNum(targetDepthBand[0])}–${formatRuNum(targetDepthBand[1])} м`;

  // Build discretized vertical water-column profile (0m -> maxDepth)
  const sampleStep = maxDepth <= 6.5 ? 0.5 : maxDepth <= 15 ? 1.0 : 1.5;
  const rawDepthGrid: number[] = [];
  for (let z = 0; z < maxDepth - 0.15; z += sampleStep) {
    rawDepthGrid.push(round1(z));
  }
  rawDepthGrid.push(round1(maxDepth));
  if (thermoclineDepth !== null && !rawDepthGrid.some((d) => Math.abs(d - thermoclineDepth!) < 0.25)) {
    rawDepthGrid.push(round1(thermoclineDepth));
  }
  const depthGrid = Array.from(new Set(rawDepthGrid)).sort((a, b) => a - b);

  const halfTransitionWidth =
    thermoclineTop !== null && thermoclineBottom !== null
      ? Math.max(0.35, (thermoclineBottom - thermoclineTop) / 2)
      : 0.7;

  const evalTempAtDepth = (z: number): number => {
    if (thermoclineStatus === 'stratified' && thermoclineDepth !== null) {
      const k = Math.max(0.35, halfTransitionWidth * 0.52);
      const frac = 1 / (1 + Math.exp((z - thermoclineDepth) / k));
      return round1(bottomTemp + (waterTemp - bottomTemp) * frac);
    }
    if (thermoclineStatus === 'winter_inverse' && thermoclineDepth !== null) {
      const k = Math.max(0.45, halfTransitionWidth * 0.65);
      const frac = 1 / (1 + Math.exp(-(z - thermoclineDepth) / k));
      return round1(waterTemp + (bottomTemp - waterTemp) * frac);
    }
    const ratio = clamp(z / Math.max(0.5, maxDepth), 0, 1);
    return round1(waterTemp + (bottomTemp - waterTemp) * Math.pow(ratio, 0.85));
  };

  const layerTemps = depthGrid.map((z) => evalTempAtDepth(z));

  const layers: ThermoclineLayerPoint[] = depthGrid.map((z, idx) => {
    const t = layerTemps[idx];
    const prevZ = idx > 0 ? depthGrid[idx - 1] : z;
    const nextZ = idx < depthGrid.length - 1 ? depthGrid[idx + 1] : z;
    const prevT = idx > 0 ? layerTemps[idx - 1] : t;
    const nextT = idx < depthGrid.length - 1 ? layerTemps[idx + 1] : t;
    const dz = Math.max(0.25, nextZ - prevZ);
    const gradientCPerM = round1(Math.abs(nextT - prevT) / dz);

    let zone: ThermoclineLayerPoint['zone'] = 'mixed';
    let zoneLabel = 'Перемешанный слой';
    if (thermoclineTop !== null && thermoclineBottom !== null) {
      if (z < thermoclineTop) {
        zone = 'epilimnion';
        zoneLabel = thermoclineStatus === 'winter_inverse' ? 'Подлёдный верхний слой' : 'Эпилимнион (над термоклином)';
      } else if (z <= thermoclineBottom) {
        zone = 'thermocline';
        zoneLabel =
          thermoclineStatus === 'winter_inverse'
            ? 'Переходный слой (инверсия)'
            : 'Термоклин (скачок T°)';
      } else {
        zone = 'hypolimnion';
        zoneLabel =
          thermoclineStatus === 'winter_inverse'
            ? 'Тёплый придонный слой'
            : 'Гиполимнион (под термоклином)';
      }
    }

    const nearTolerance = sampleStep * 0.55;
    const measuredNear = depths.filter((d) => Math.abs(d - z) <= nearTolerance).length;
    const oxygenMgL = computeOxygenMgL({
      tempC: t,
      depthM: z,
      maxDepth,
      status: thermoclineStatus,
      thermoclineBottomM: thermoclineBottom,
      vegetationIndex: waterBody.vegetation_index,
      waterBodyType: waterBody.type,
    });

    return {
      depth_m: z,
      depth_label: `${formatRuNum(z)} м`,
      temp_c: t,
      oxygen_mg_l: oxygenMgL,
      gradient_c_per_m: gradientCPerM,
      zone,
      zone_label: zoneLabel,
      is_target_horizon: z >= targetDepthBand[0] - 0.25 && z <= targetDepthBand[1] + 0.25,
      measured_points_near: measuredNear,
    };
  });

  const peakGradientCPerM = round1(
    layers.reduce((maxG, l) => (l.gradient_c_per_m > maxG ? l.gradient_c_per_m : maxG), 0)
  );

  let strength: ThermoclineProfile['strength'] = 'none';
  if (thermoclineStatus === 'stratified' || (thermoclineStatus === 'winter_inverse' && thermoclineDepth !== null)) {
    strength =
      peakGradientCPerM >= 2.0 ? 'strong' : peakGradientCPerM >= 0.85 ? 'moderate' : 'weak';
  }

  let pointsAboveCount = depths.length;
  let pointsInBandCount = 0;
  let pointsBelowCount = 0;
  if (thermoclineTop !== null && thermoclineBottom !== null) {
    pointsAboveCount = depths.filter((d) => d < thermoclineTop!).length;
    pointsInBandCount = depths.filter((d) => d >= thermoclineTop! && d <= thermoclineBottom!).length;
    pointsBelowCount = depths.filter((d) => d > thermoclineBottom!).length;
  }

  const avgO2 = (arr: ThermoclineLayerPoint[]): number => {
    if (arr.length === 0) return layers[0]?.oxygen_mg_l ?? 9.5;
    return round1(arr.reduce((sum, l) => sum + l.oxygen_mg_l, 0) / arr.length);
  };

  const tempRangeStr = (arr: ThermoclineLayerPoint[]): string => {
    if (arr.length === 0) return `${formatRuNum(waterTemp)}°C`;
    const minT = Math.min(...arr.map((a) => a.temp_c));
    const maxT = Math.max(...arr.map((a) => a.temp_c));
    return Math.abs(maxT - minT) < 0.2
      ? `${formatRuNum(minT)}°C`
      : `${formatRuNum(minT)}–${formatRuNum(maxT)}°C`;
  };

  const zones: ThermoclineZoneSummary[] =
    thermoclineTop !== null && thermoclineBottom !== null
      ? [
          {
            id: 'above',
            label: thermoclineStatus === 'winter_inverse' ? 'Верхний слой подо льдом' : 'Над термоклином (Эпилимнион)',
            depth_range_label: `0–${formatRuNum(thermoclineTop)} м`,
            temp_range_label: tempRangeStr(layers.filter((l) => l.zone === 'epilimnion')),
            avg_oxygen_mg_l: avgO2(layers.filter((l) => l.zone === 'epilimnion')),
            bathymetry_points_count: pointsAboveCount,
            fishing_verdict:
              thermoclineStatus === 'winter_inverse'
                ? 'Максимум кислорода: активный поиск плотвы, окуня и щуки на поливах'
                : 'Высокий кислород: кормовая рыба и утренние/вечерние выходы хищника',
          },
          {
            id: 'thermocline',
            label: thermoclineStatus === 'winter_inverse' ? 'Переходный слой (инверсия)' : 'Зона термоклина',
            depth_range_label: `${formatRuNum(thermoclineTop)}–${formatRuNum(thermoclineBottom)} м`,
            temp_range_label: tempRangeStr(layers.filter((l) => l.zone === 'thermocline')),
            avg_oxygen_mg_l: avgO2(layers.filter((l) => l.zone === 'thermocline')),
            bathymetry_points_count: pointsInBandCount,
            fishing_verdict:
              thermoclineStatus === 'winter_inverse'
                ? 'Умеренный перепад к +3…+4°C: граница стоянки белой рыбы на бровках'
                : 'Ключевой свал: пересечение термоклина с бровкой держит трофейного судака и щуку',
          },
          {
            id: 'below',
            label: thermoclineStatus === 'winter_inverse' ? 'Тёплая придонная яма' : 'Под термоклином (Гиполимнион)',
            depth_range_label: `${formatRuNum(thermoclineBottom)}–${formatRuNum(maxDepth)} м`,
            temp_range_label: tempRangeStr(layers.filter((l) => l.zone === 'hypolimnion')),
            avg_oxygen_mg_l: avgO2(layers.filter((l) => l.zone === 'hypolimnion')),
            bathymetry_points_count: pointsBelowCount,
            fishing_verdict:
              thermoclineStatus === 'winter_inverse'
                ? 'Самая стабильная тёплая вода (+3…+4°C), зимовка крупного леща и судака'
                : 'Дефицит кислорода: рыба уходит вверх или держится только вблизи ключей и притоков',
          },
        ]
      : [
          {
            id: 'above',
            label: 'Верхний прогретый горизонт',
            depth_range_label: `0–${formatRuNum(Math.min(2.2, maxDepth))} м`,
            temp_range_label: tempRangeStr(layers.filter((l) => l.depth_m <= 2.2)),
            avg_oxygen_mg_l: avgO2(layers.filter((l) => l.depth_m <= 2.2)),
            bathymetry_points_count: depths.filter((d) => d <= 2.2).length,
            fishing_verdict: 'Однородная вода: прибрежные свалы, трава и обратки на течении',
          },
          {
            id: 'thermocline',
            label: 'Рабочий свал (термоклина нет)',
            depth_range_label: `${formatRuNum(Math.min(2.2, maxDepth))}–${formatRuNum(Math.min(5.0, maxDepth))} м`,
            temp_range_label: tempRangeStr(layers.filter((l) => l.depth_m > 2.2 && l.depth_m <= 5.0)),
            avg_oxygen_mg_l: avgO2(layers.filter((l) => l.depth_m > 2.2 && l.depth_m <= 5.0)),
            bathymetry_points_count: depths.filter((d) => d > 2.2 && d <= 5.0).length,
            fishing_verdict: 'Полный кислородный комфорт по всей глубине — ловите по рельефу и твёрдому дну',
          },
          {
            id: 'below',
            label: 'Глубинное русло / яма',
            depth_range_label: `${formatRuNum(Math.min(5.0, maxDepth))}–${formatRuNum(maxDepth)} м`,
            temp_range_label: tempRangeStr(layers.filter((l) => l.depth_m > 5.0)),
            avg_oxygen_mg_l: avgO2(layers.filter((l) => l.depth_m > 5.0)),
            bathymetry_points_count: depths.filter((d) => d > 5.0).length,
            fishing_verdict:
              maxDepth > 5.0
                ? 'Свободный доступ кислорода на глубину — проверяйте дно тяжёлым джигом или фидером'
                : 'Максимальная глубина водоёма меньше порога плотного расслоения',
          },
        ];

  const thermoclineProfile: ThermoclineProfile = {
    surface_temp_c: waterTemp,
    bottom_temp_c: bottomTemp,
    status: thermoclineStatus,
    strength,
    thermocline_depth_m: thermoclineDepth,
    thermocline_top_m: thermoclineTop,
    thermocline_bottom_m: thermoclineBottom,
    peak_gradient_c_per_m: peakGradientCPerM,
    max_depth_m: maxDepth,
    bathymetry_points_used: depths.length,
    points_above_count: pointsAboveCount,
    points_in_band_count: pointsInBandCount,
    points_below_count: pointsBelowCount,
    clarity_label: clarityLabelRu(waterBody.water_clarity),
    layers,
    zones,
  };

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
      ? `При ветре ${formatRuNum(windMs)} м/с нагонная волна несёт прогретый планктон и малька на ${receivingBank} — ищите первую бровку именно там.`
      : 'Слабый ветер: ставьте ставку на теневые свалы, впадения ручьёв и резкие перепады рельефа.';

  const topHighlights: string[] = [];
  if (prospectiveZones.length > 0) {
    topHighlights.push(
      ...prospectiveZones.slice(0, 3).map((z) =>
        z.kind === 'dropoff' && z.gradient_m_per_10m
          ? `${z.label} (уклон ${formatRuNum(z.gradient_m_per_10m, 2)} м/10м)`
          : z.label
      )
    );
  } else {
    topHighlights.push(
      `Расчётная русловая бровка ~${formatRuNum(targetDepthBand[0])}–${formatRuNum(targetDepthBand[1])} м`,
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
    thermocline_profile: thermoclineProfile,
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
