import type { WaterBody } from './types';

export type GroundbaitTargetId =
  | 'bream'
  | 'roach'
  | 'carp'
  | 'crucian'
  | 'bleak'
  | 'predator_note';

export type GroundbaitSeason = 'winter' | 'spring' | 'summer' | 'autumn';
export type GroundbaitFlow = 'calm' | 'mild' | 'strong';
export type GroundbaitMethod = 'feeder' | 'float' | 'flat_method' | 'winter_hole';
export type WaterClarity = 'clear' | 'moderate' | 'murky';

export interface GroundbaitInputs {
  targetId: GroundbaitTargetId;
  waterTempC: number;
  season: GroundbaitSeason;
  waterFlow: GroundbaitFlow;
  depthM: number;
  clarity: WaterClarity;
  dryMixKg: number;
  sessionHours: number;
  method: GroundbaitMethod;
}

export interface GroundbaitFractionItem {
  id: 'fine' | 'medium' | 'coarse' | 'animal' | 'soil';
  label: string;
  sizeNote: string;
  sharePct: number;
  weightG: number;
  colorHex: string;
}

export interface GroundbaitAromaItem {
  id: string;
  name: string;
  baseLabel: string;
  dosageMlPerKg: number;
  totalDosageMl: number;
  score: number; // 0..100
  note: string;
}

export interface GroundbaitRecipeResult {
  tempRegimeLabel: string;
  tempRegimeHex: string;
  tempRegimeKey: 'icy' | 'cool' | 'mild' | 'warm';
  fractions: GroundbaitFractionItem[];
  totalDryG: number;
  soilG: number;
  animalG: number;
  waterMl: number;
  totalWetKg: number;
  aromaTotalMl: number;
  aromaTeaspoons: number;
  feedRateGPerHour: number;
  recommendedColor: string;
  recommendedColorHex: string;
  mechanicsLabel: string;
  mechanicsNote: string;
  aromas: GroundbaitAromaItem[];
  avoidNotes: string[];
  mixingSteps: string[];
  moistureStages: string[];
  isPredatorTarget: boolean;
}

export const GROUNDBAIT_TARGET_META: Record<
  GroundbaitTargetId,
  { label: string; shortLabel: string; defaultColorWarm: string; defaultColorCold: string }
> = {
  bream: {
    label: 'Лещ / подлещик',
    shortLabel: 'Лещ',
    defaultColorWarm: 'Тёмно-коричневая или янтарно-жёлтая',
    defaultColorCold: 'Чёрная или тёмно-серая',
  },
  roach: {
    label: 'Плотва / густера / краснопёрка',
    shortLabel: 'Плотва',
    defaultColorWarm: 'Коричневая с контрастными частицами',
    defaultColorCold: 'Чёрная (под цвет дна)',
  },
  carp: {
    label: 'Карп / сазан / белый амур',
    shortLabel: 'Карп / сазан',
    defaultColorWarm: 'Золотисто-жёлтая, красная или светло-коричневая',
    defaultColorCold: 'Тёмно-бурая или приглушённо-зелёная',
  },
  crucian: {
    label: 'Карась / линь',
    shortLabel: 'Карась / линь',
    defaultColorWarm: 'Оливковая, коричневая или тёмно-зелёная',
    defaultColorCold: 'Чёрная или болотно-тёмная',
  },
  bleak: {
    label: 'Уклейка / верховка',
    shortLabel: 'Уклейка',
    defaultColorWarm: 'Светлая (облако мути)',
    defaultColorCold: 'Серовато-светлая, неяркая',
  },
  predator_note: {
    label: 'Хищник (сбор малька)',
    shortLabel: 'Хищник',
    defaultColorWarm: 'Светлая пылящая (сбор уклейки)',
    defaultColorCold: 'Тёмная пылящая с животной мутью',
  },
};

export const GROUNDBAIT_SEASON_META: Record<
  GroundbaitSeason,
  { label: string; defaultTempC: number }
> = {
  winter: { label: 'Зима', defaultTempC: 3 },
  spring: { label: 'Весна', defaultTempC: 10 },
  summer: { label: 'Лето', defaultTempC: 21 },
  autumn: { label: 'Осень', defaultTempC: 11 },
};

export const GROUNDBAIT_FLOW_META: Record<
  GroundbaitFlow,
  { label: string; soilBoostPct: number; binderNote: string }
> = {
  calm: { label: 'Стоячая вода', soilBoostPct: 0, binderNote: 'Средне-рыхлая подача' },
  mild: { label: 'Слабое течение', soilBoostPct: 10, binderNote: 'Умеренное утяжеление и вязкость' },
  strong: { label: 'Сильное течение', soilBoostPct: 22, binderNote: 'Тяжёлая вязкая основа с грунтом' },
};

export const GROUNDBAIT_METHOD_META: Record<
  GroundbaitMethod,
  { label: string; waterRatioPerKg: number }
> = {
  feeder: { label: 'Фидер', waterRatioPerKg: 430 },
  float: { label: 'Поплавок', waterRatioPerKg: 480 },
  flat_method: { label: 'Флэт-метод', waterRatioPerKg: 390 },
  winter_hole: { label: 'Зимняя лунка', waterRatioPerKg: 310 },
};

export function inferSeasonFromMonth(month: number): GroundbaitSeason {
  if (month === 12 || month === 1 || month === 2) return 'winter';
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  return 'autumn';
}

export function mapFishIdToGroundbaitTarget(fishId?: string | null): GroundbaitTargetId {
  if (!fishId) return 'bream';
  const id = fishId.toLowerCase();
  if (/(lesh|bream|sinez|sinets|лещ|подлещ|синец)/.test(id)) return 'bream';
  if (/(plotva|roach|gustera|krasnoperka|elets|podust|chehon|плотв|густер|красноп|елец|подуст|чехон)/.test(id)) {
    return 'roach';
  }
  if (/(karp|carp|sazan|amur|карп|сазан|амур)/.test(id)) return 'carp';
  if (/(karas|crucian|lin|tench|карась|карас|линь)/.test(id)) return 'crucian';
  if (/(ukleyka|verhovka|bleak|peskar|уклей|верхов|пескар|себел)/.test(id)) return 'bleak';
  if (/(pike|shchuka|sudak|zander|okun|perch|som|nalim|bersh|zhereh|trout|forel|щук|судак|окун|сом|налим|берш|жерех|форел)/.test(id)) {
    return 'predator_note';
  }
  return 'bream';
}

export function deriveDefaultGroundbaitInputs(params: {
  waterBody: WaterBody | null;
  waterTempC?: number | null;
  speciesId?: string | null;
  month?: number;
}): GroundbaitInputs {
  const month = params.month ?? new Date().getMonth() + 1;
  const season = inferSeasonFromMonth(month);
  const wb = params.waterBody;
  const waterFlow: GroundbaitFlow = wb
    ? wb.type === 'river'
      ? 'strong'
      : wb.type === 'reservoir' || Boolean(wb.connected_to)
        ? 'mild'
        : 'calm'
    : 'calm';

  const defaultTemp =
    typeof params.waterTempC === 'number' && Number.isFinite(params.waterTempC)
      ? Math.round(clamp(params.waterTempC, 1, 28))
      : GROUNDBAIT_SEASON_META[season].defaultTempC;

  const depthM = wb
    ? round1(wb.avg_depth_m ?? (wb.max_depth_m ? wb.max_depth_m * 0.52 : 3.5))
    : 3.5;

  return {
    targetId: mapFishIdToGroundbaitTarget(params.speciesId),
    waterTempC: defaultTemp,
    season,
    waterFlow,
    depthM: clamp(depthM, 0.5, 20),
    clarity: wb?.water_clarity ?? 'moderate',
    dryMixKg: season === 'winter' ? 1.0 : 2.0,
    sessionHours: 5,
    method: season === 'winter' ? 'winter_hole' : 'feeder',
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

interface AromaCandidate {
  id: string;
  name: string;
  base: 'alcohol_glycerin' | 'spice_oil' | 'amino_liquid' | 'molasses_syrup' | 'sweet_ester';
  baseLabel: string;
  baseDosageMlPerKg: number;
  targets: GroundbaitTargetId[];
  minTemp: number;
  maxTemp: number;
  peakTemp: number;
  note: string;
}

const AROMA_CATALOG: AromaCandidate[] = [
  {
    id: 'coriander',
    name: 'Кориандр',
    base: 'alcohol_glycerin',
    baseLabel: 'спирт. / глицерин',
    baseDosageMlPerKg: 14,
    targets: ['bream', 'roach', 'crucian'],
    minTemp: 1,
    maxTemp: 20,
    peakTemp: 8,
    note: 'Классика холодной и переходной воды — хорошо расходится без жирной плёнки.',
  },
  {
    id: 'garlic',
    name: 'Чеснок',
    base: 'alcohol_glycerin',
    baseLabel: 'водно-глицериновая',
    baseDosageMlPerKg: 10,
    targets: ['crucian', 'bream', 'roach', 'carp'],
    minTemp: 1,
    maxTemp: 18,
    peakTemp: 9,
    note: 'Отлично выделяет насадку на заиленном дне и при слабой активности рыбы.',
  },
  {
    id: 'krill_bloodworm',
    name: 'Мотыль / криль (амино)',
    base: 'amino_liquid',
    baseLabel: 'амино-комплекс',
    baseDosageMlPerKg: 18,
    targets: ['bream', 'roach', 'carp', 'crucian', 'predator_note'],
    minTemp: 1,
    maxTemp: 16,
    peakTemp: 6,
    note: 'Высокобелковый пищевой триггер — безопасен и уловист в ледяной воде.',
  },
  {
    id: 'black_pepper_spice',
    name: 'Специи / чёрный перец',
    base: 'alcohol_glycerin',
    baseLabel: 'спиртовая вытяжка',
    baseDosageMlPerKg: 12,
    targets: ['bream', 'roach', 'carp', 'crucian'],
    minTemp: 2,
    maxTemp: 17,
    peakTemp: 7,
    note: 'Острая пряность будит пассивную рыбу осенью и ранней весной.',
  },
  {
    id: 'anise_fennel',
    name: 'Анис / фенхель',
    base: 'alcohol_glycerin',
    baseLabel: 'водорастворимая',
    baseDosageMlPerKg: 11,
    targets: ['roach', 'bleak', 'bream', 'crucian'],
    minTemp: 1,
    maxTemp: 19,
    peakTemp: 8,
    note: 'Лёгкий свежий аромат, особенно хорошо работает по плотве и уклейке.',
  },
  {
    id: 'hemp_roasted',
    name: 'Жареная конопля',
    base: 'spice_oil',
    baseLabel: 'молотая / масляная',
    baseDosageMlPerKg: 16,
    targets: ['roach', 'bream', 'carp'],
    minTemp: 7,
    maxTemp: 28,
    peakTemp: 16,
    note: 'Ускоряет метаболизм и удерживает стаю на точке, не насыщая её.',
  },
  {
    id: 'vanilla_biscuit',
    name: 'Ваниль / бисквит',
    base: 'sweet_ester',
    baseLabel: 'сироп / концентрат',
    baseDosageMlPerKg: 20,
    targets: ['bream', 'roach', 'bleak', 'crucian'],
    minTemp: 9,
    maxTemp: 28,
    peakTemp: 19,
    note: 'Универсальный мягкий фон для весны, лета и тёплой осени.',
  },
  {
    id: 'caramel_cinnamon',
    name: 'Карамель / корица',
    base: 'molasses_syrup',
    baseLabel: 'сладкий сироп',
    baseDosageMlPerKg: 25,
    targets: ['bream', 'roach', 'carp'],
    minTemp: 10,
    maxTemp: 28,
    peakTemp: 18,
    note: 'Плотный сладкий шлейф для крупного леща на средних и больших глубинах.',
  },
  {
    id: 'molasses_beet',
    name: 'Меласса свекловичная',
    base: 'molasses_syrup',
    baseLabel: 'густая меласса',
    baseDosageMlPerKg: 45,
    targets: ['bream', 'carp', 'crucian'],
    minTemp: 13,
    maxTemp: 30,
    peakTemp: 22,
    note: 'Склеивает и утяжеляет смесь на течении, создаёт стойкий пищевой след.',
  },
  {
    id: 'honey_scopex',
    name: 'Мёд / скопекс',
    base: 'sweet_ester',
    baseLabel: 'концентрат / бустер',
    baseDosageMlPerKg: 22,
    targets: ['crucian', 'carp', 'bream'],
    minTemp: 14,
    maxTemp: 30,
    peakTemp: 22,
    note: 'Работает в прогретой воде, особенно по крупному карасю, линю и карпу.',
  },
  {
    id: 'plum_strawberry',
    name: 'Слива / клубника',
    base: 'sweet_ester',
    baseLabel: 'фруктовый бустер',
    baseDosageMlPerKg: 26,
    targets: ['carp', 'crucian', 'bream'],
    minTemp: 15,
    maxTemp: 30,
    peakTemp: 23,
    note: 'Яркий летний фруктовый сигнал — отсекает мелочь в тёплой воде.',
  },
  {
    id: 'corn_tigernut',
    name: 'Кукуруза / тигровый орех',
    base: 'molasses_syrup',
    baseLabel: 'зерновой сироп / CSL',
    baseDosageMlPerKg: 35,
    targets: ['carp', 'crucian'],
    minTemp: 15,
    maxTemp: 30,
    peakTemp: 24,
    note: 'Классическая летняя база для трофейного карпа и сазана.',
  },
];

/**
 * Computes water-temperature & season-adjusted groundbait fractions, aroma dosages,
 * hydration schedule, color, mechanics, and bankside mixing instructions.
 */
export function calculateGroundbaitRecipe(inputs: GroundbaitInputs): GroundbaitRecipeResult {
  const temp = clamp(Number.isFinite(inputs.waterTempC) ? inputs.waterTempC : 14, 0, 32);
  const dryKg = clamp(Number.isFinite(inputs.dryMixKg) ? inputs.dryMixKg : 2, 0.5, 12);
  const totalDryG = Math.round(dryKg * 1000);
  const sessionHours = clamp(inputs.sessionHours, 1, 24);
  const isPredatorTarget = inputs.targetId === 'predator_note';

  // Temperature regime classification
  let tempRegimeKey: GroundbaitRecipeResult['tempRegimeKey'] = 'mild';
  let tempRegimeLabel = 'Переходная вода';
  let tempRegimeHex = '#0D9488';
  if (temp <= 6) {
    tempRegimeKey = 'icy';
    tempRegimeLabel = 'Холодная вода (лёд / предзимье)';
    tempRegimeHex = '#2563EB';
  } else if (temp <= 12) {
    tempRegimeKey = 'cool';
    tempRegimeLabel = 'Прохладная вода (межсезонье)';
    tempRegimeHex = '#0284C7';
  } else if (temp > 18) {
    tempRegimeKey = 'warm';
    tempRegimeLabel = 'Тёплая вода (пик активности)';
    tempRegimeHex = '#D97706';
  }

  // Base fraction shares by target species (before temp/flow adjustments)
  // [fine, medium, coarse, animal, soil]
  let rawFine = 28;
  let rawMedium = 42;
  let rawCoarse = 16;
  let rawAnimal = 10;
  let rawSoil = 4;

  switch (inputs.targetId) {
    case 'bream':
      rawFine = 20;
      rawMedium = 42;
      rawCoarse = 20;
      rawAnimal = 12;
      rawSoil = 6;
      break;
    case 'roach':
      rawFine = 40;
      rawMedium = 36;
      rawCoarse = 8;
      rawAnimal = 10;
      rawSoil = 6;
      break;
    case 'carp':
      rawFine = 14;
      rawMedium = 34;
      rawCoarse = 40;
      rawAnimal = 8;
      rawSoil = 4;
      break;
    case 'crucian':
      rawFine = 24;
      rawMedium = 40;
      rawCoarse = 22;
      rawAnimal = 8;
      rawSoil = 6;
      break;
    case 'bleak':
    case 'predator_note':
      rawFine = 68;
      rawMedium = 18;
      rawCoarse = 0;
      rawAnimal = 6;
      rawSoil = 8;
      break;
  }

  // Temperature adjustments (core biological principle: cold water = less coarse, more animal/soil)
  if (tempRegimeKey === 'icy') {
    rawCoarse *= 0.15;
    rawAnimal += 8;
    rawFine += 8;
    rawSoil += inputs.clarity === 'clear' ? 16 : 10;
  } else if (tempRegimeKey === 'cool') {
    rawCoarse *= 0.55;
    rawAnimal += 5;
    rawSoil += inputs.clarity === 'clear' ? 8 : 4;
  } else if (tempRegimeKey === 'warm') {
    if (inputs.targetId !== 'bleak' && inputs.targetId !== 'predator_note') {
      rawCoarse *= 1.38;
      rawMedium *= 1.05;
      rawFine *= 0.78;
    }
  }

  // Flow & depth adjustments
  rawSoil += GROUNDBAIT_FLOW_META[inputs.waterFlow].soilBoostPct;
  if (inputs.depthM >= 7) {
    rawSoil += 6;
    rawFine *= 0.85;
  }

  // Method tuning
  if (inputs.method === 'flat_method') {
    rawSoil = Math.max(0, rawSoil - 8);
    rawMedium += 12;
  } else if (inputs.method === 'float') {
    rawFine += 8;
  } else if (inputs.method === 'winter_hole') {
    rawCoarse *= 0.25;
    rawAnimal += 6;
    rawSoil += 8;
  }

  const totalRaw = Math.max(1, rawFine + rawMedium + rawCoarse + rawAnimal + rawSoil);
  const toPct = (v: number) => Math.round((v / totalRaw) * 100);

  let finePct = toPct(rawFine);
  let mediumPct = toPct(rawMedium);
  let coarsePct = toPct(rawCoarse);
  let animalPct = toPct(rawAnimal);
  let soilPct = toPct(rawSoil);

  // Normalize exact 100% sum on largest component
  const diff = 100 - (finePct + mediumPct + coarsePct + animalPct + soilPct);
  mediumPct = Math.max(0, mediumPct + diff);

  // Weights relative to total wet-equivalent mix scaled cleanly from dryMixKg base
  const dryBaseShare = Math.max(25, finePct + mediumPct + coarsePct);
  const gramsForShare = (share: number) => Math.round((totalDryG * share) / dryBaseShare);

  const fineG = gramsForShare(finePct);
  const mediumG = gramsForShare(mediumPct);
  const coarseG = gramsForShare(coarsePct);
  const animalG = gramsForShare(animalPct);
  const soilG = gramsForShare(soilPct);

  const fractions: GroundbaitFractionItem[] = [
    {
      id: 'fine',
      label: 'Пылящая база',
      sizeNote: '< 0,8 мм',
      sharePct: finePct,
      weightG: fineG,
      colorHex: '#38BDF8',
    },
    {
      id: 'medium',
      label: 'Средняя фракция',
      sizeNote: '0,8–2,5 мм',
      sharePct: mediumPct,
      weightG: mediumG,
      colorHex: '#0284C7',
    },
    {
      id: 'coarse',
      label: 'Крупная / зерновая',
      sizeNote: '> 2,5 мм',
      sharePct: coarsePct,
      weightG: coarseG,
      colorHex: '#D97706',
    },
    {
      id: 'animal',
      label: 'Живой компонент',
      sizeNote: 'мотыль / опарыш / червь',
      sharePct: animalPct,
      weightG: animalG,
      colorHex: '#E11D48',
    },
    {
      id: 'soil',
      label: 'Грунт / глина',
      sizeNote: 'утяжелитель / балласт',
      sharePct: soilPct,
      weightG: soilG,
      colorHex: '#64748B',
    },
  ];

  // Hydration calculation (water reacts to dry mix only, plus slight offset for coarse/flow)
  const baseWaterPerKg = GROUNDBAIT_METHOD_META[inputs.method].waterRatioPerKg;
  const flowWaterMult = inputs.waterFlow === 'strong' ? 1.12 : inputs.waterFlow === 'mild' ? 1.04 : 0.96;
  const tempWaterMult = tempRegimeKey === 'icy' ? 0.88 : tempRegimeKey === 'warm' ? 1.08 : 1.0;
  const waterMl = Math.round((dryKg * baseWaterPerKg * flowWaterMult * tempWaterMult) / 10) * 10;

  // Aroma concentration scales strongly with water temperature (cold water requires restraint!)
  const aromaDoseMult =
    tempRegimeKey === 'icy' ? 0.45 : tempRegimeKey === 'cool' ? 0.72 : tempRegimeKey === 'mild' ? 0.95 : 1.18;

  const scoredAromas = AROMA_CATALOG.map((cand) => {
    const targetHit = cand.targets.includes(inputs.targetId) ? 35 : 0;
    const inRange = temp >= cand.minTemp && temp <= cand.maxTemp;
    const tempDist = Math.abs(temp - cand.peakTemp);
    const tempScore = inRange
      ? Math.max(25, 65 - tempDist * 3.8)
      : Math.max(0, 22 - Math.min(Math.abs(temp - cand.minTemp), Math.abs(temp - cand.maxTemp)) * 4.5);

    // Penalize thick molasses/esters in cold water
    const coldPenalty =
      temp <= 8 && (cand.base === 'molasses_syrup' || cand.base === 'sweet_ester') ? -32 : 0;

    const score = Math.round(clamp(targetHit + tempScore + coldPenalty, 10, 99));
    const dosageMlPerKg = round1(cand.baseDosageMlPerKg * aromaDoseMult);
    const totalDosageMl = Math.max(3, Math.round(dosageMlPerKg * dryKg));

    return {
      id: cand.id,
      name: cand.name,
      baseLabel: cand.baseLabel,
      dosageMlPerKg,
      totalDosageMl,
      score,
      note: cand.note,
    };
  })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const primaryAroma = scoredAromas[0];
  const aromaTotalMl = primaryAroma ? primaryAroma.totalDosageMl : Math.round(12 * dryKg);
  const aromaTeaspoons = round1(aromaTotalMl / 5);

  const totalWetKg = round1((totalDryG + soilG + animalG + waterMl + aromaTotalMl) / 1000);
  const feedRateGPerHour = Math.round((totalWetKg * 1000) / sessionHours / 10) * 10;

  // Color & Mechanics guidance
  const useDarkColor = temp <= 11 || inputs.clarity === 'clear' || inputs.season === 'winter';
  const targetMeta = GROUNDBAIT_TARGET_META[inputs.targetId];
  const recommendedColor = useDarkColor ? targetMeta.defaultColorCold : targetMeta.defaultColorWarm;
  const recommendedColorHex = useDarkColor ? '#334155' : inputs.targetId === 'carp' ? '#D97706' : '#B45309';

  const mechanicsLabel =
    inputs.targetId === 'bleak' || isPredatorTarget
      ? 'Активная лифтующая (столб мути)'
      : inputs.waterFlow === 'strong' || inputs.method === 'flat_method'
        ? 'Тяжёлая вязкая донная'
        : inputs.targetId === 'roach' || tempRegimeKey === 'icy'
          ? 'Рыхлая малоувлажнённая'
          : 'Инертная донная (минимум всплытия)';

  const mechanicsNote =
    inputs.waterFlow === 'strong'
      ? `Добавьте ${soilG} г грунта/глины и доувлажните до плотного лепления, чтобы корм ложился точно на бровку.`
      : tempRegimeKey === 'icy'
        ? 'В ледяной воде не переувлажняйте — смесь должна медленно рассыпаться, выпуская запах без сытного ковра.'
        : inputs.targetId === 'bream' && temp >= 14
          ? 'Просейте через сито 3–4 мм после замеса и подавайте крупную зерновую фракцию порционно.'
          : 'Контролируйте липкость сжатием кулака: шар должен рассыпаться через 3–5 секунд после падения.';

  // Things to avoid
  const avoidNotes: string[] = [];
  if (temp <= 8) {
    avoidNotes.push('Избегайте сладких фруктовых бустеров (слива, клубника) и жирных масел — в холодной воде они сворачиваются и отпугивают рыбу.');
    avoidNotes.push('Не сыпьте много крупной каши и кукурузы: рыба быстро насыщается и перестаёт брать насадку.');
  }
  if (inputs.clarity === 'clear' && !useDarkColor) {
    avoidNotes.push('В прозрачной воде не перебарщивайте со светлой прикормкой — яркое пятно настораживает осторожного леща и плотву.');
  }
  if (inputs.waterFlow === 'strong') {
    avoidNotes.push('Не применяйте сухие неразмоченные всплывающие частицы (кокосовая стружка, сухие отруби) — они уводят рыбу вниз по течению.');
  }
  if (temp >= 20 && inputs.targetId === 'carp') {
    avoidNotes.push('Следите за кислотностью варёных зерновых на жаре — закисший корм быстро портит точку ловли.');
  }
  if (isPredatorTarget) {
    avoidNotes.push('Мирная прикормка не привлекает щуку/судака напрямую — используйте пылящее облако только чтобы стянуть малька в точку облова.');
  }

  // Hydration stages
  const stage1 = Math.round(waterMl * 0.55);
  const stage2 = Math.round(waterMl * 0.30);
  const stage3 = Math.max(0, waterMl - stage1 - stage2);
  const moistureStages = [
    `1-е увлажнение: ${stage1} мл + ${aromaTotalMl} мл аромы`,
    `Пауза 15 мин → 2-е увлажнение: ${stage2} мл`,
    `Финальная доводка у воды: ${stage3} мл`,
  ];

  const mixingSteps = [
    `Разведите ${aromaTotalMl} мл аромы «${primaryAroma.name}» в первой порции воды (${stage1} мл) — так запах распределится равномерно.`,
    `Замешайте ${totalDryG} г сухой базы в 2–3 этапа (всего ${waterMl} мл воды) и дайте настояться 20–30 мин.`,
    soilG > 0
      ? `Добавьте ${soilG} г грунта/глины и просейте готовую смесь через сито 3–4 мм для однородной механики.`
      : 'Просейте готовую смесь через сито 3–4 мм, чтобы убрать комки и насытить её кислородом.',
    animalG > 0
      ? coarseG > 0
        ? `Вводите ${animalG} г живого компонента и крупную фракцию (${coarseG} г) порционно в кормушку или шары, чтобы не разбить их при замесе.`
        : `Вводите ${animalG} г живого компонента порционно в кормушку или шары, чтобы не разбить его при замесе.`
      : 'Стартовый закорм — 3–5 кормушек/шаров, далее удерживайте ритм ~' + `${feedRateGPerHour} г/час.`,
  ];

  return {
    tempRegimeLabel,
    tempRegimeHex,
    tempRegimeKey,
    fractions,
    totalDryG,
    soilG,
    animalG,
    waterMl,
    totalWetKg,
    aromaTotalMl,
    aromaTeaspoons,
    feedRateGPerHour,
    recommendedColor,
    recommendedColorHex,
    mechanicsLabel,
    mechanicsNote,
    aromas: scoredAromas,
    avoidNotes,
    mixingSteps,
    moistureStages,
    isPredatorTarget,
  };
}

export function buildGroundbaitCopyText(
  inputs: GroundbaitInputs,
  recipe: GroundbaitRecipeResult,
  waterBodyName?: string
): string {
  const header = `Рецепт прикормки${waterBodyName ? ` (${waterBodyName})` : ''}: ${GROUNDBAIT_TARGET_META[inputs.targetId].label} · ${inputs.waterTempC}°C (${GROUNDBAIT_SEASON_META[inputs.season].label})`;
  const fracs = recipe.fractions
    .filter((f) => f.sharePct > 0)
    .map((f) => `• ${f.label} (${f.sizeNote}): ${f.sharePct}% (~${f.weightG} г)`)
    .join('\n');
  const aromas = recipe.aromas
    .map((a) => `• ${a.name} (${a.baseLabel}): ${a.totalDosageMl} мл`)
    .join('\n');
  return [
    header,
    `Способ: ${GROUNDBAIT_METHOD_META[inputs.method].label} · ${GROUNDBAIT_FLOW_META[inputs.waterFlow].label}`,
    `Сухая база: ${recipe.totalDryG} г · Вода: ${recipe.waterMl} мл · Итого: ~${recipe.totalWetKg} кг`,
    `Цвет: ${recipe.recommendedColor} · Механика: ${recipe.mechanicsLabel}`,
    'Фракции:',
    fracs,
    'Ароматизаторы:',
    aromas,
  ].join('\n');
}
