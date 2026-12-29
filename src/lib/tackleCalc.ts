import type { FishSpecies, WaterBody } from './types';

export type TackleTechnique = 'spinning' | 'feeder' | 'float' | 'carp' | 'winter_ice';
export type TackleFishClass =
  | 'predator_toothy'
  | 'predator_soft'
  | 'peaceful_cautious'
  | 'carp_trophy';
export type TackleLineType = 'braid' | 'mono' | 'fluoro';
export type TackleCover = 'clean' | 'weedy' | 'snags_rocks';
export type TackleFlow = 'calm' | 'mild' | 'strong';
export type TackleClarity = 'clear' | 'moderate' | 'murky';

export interface TackleInputs {
  technique: TackleTechnique;
  fishClass: TackleFishClass;
  trophyWeightKg: number;
  lineType: TackleLineType;
  cover: TackleCover;
  flow: TackleFlow;
  clarity: TackleClarity;
  rigWeightG: number; // working lure / feeder / sinker weight
}

export interface TackleChainBar {
  id: 'main' | 'knot' | 'leader' | 'drag';
  label: string;
  kg: number;
  sharePct: number;
  colorHex: string;
  note: string;
}

export interface TackleRecommendation {
  mainLine: {
    type: TackleLineType;
    typeLabel: string;
    minKg: number;
    maxKg: number;
    recommendedKg: number;
    minLb: number;
    maxLb: number;
    minMm: number;
    maxMm: number;
    peRange: string | null;
    knotEfficiencyPct: number;
    effectiveOnKnotKg: number;
    knotSuggestion: string;
  };
  leader: {
    material: 'steel_titan' | 'fluoro_thick' | 'fluoro_fine' | 'mono_fine' | 'braid_shock';
    materialLabel: string;
    minKg: number;
    maxKg: number;
    recommendedKg: number;
    minMm: number;
    maxMm: number;
    lengthCm: string;
    isBiteProof: boolean;
    roleNote: string;
  };
  rod: {
    powerCode: 'UL' | 'L' | 'ML' | 'M' | 'MH' | 'H' | 'XH';
    powerLabel: string;
    testMinG: number;
    testMaxG: number;
    lineClassLbMin: number;
    lineClassLbMax: number;
    actionLabel: string;
    lengthLabel: string;
    carpTestLb: string | null;
  };
  drag: {
    minKg: number;
    maxKg: number;
    recommendedKg: number;
    pctOfWeakLink: number;
  };
  chainBars: TackleChainBar[];
  balanceStatus: 'balanced' | 'heavy_cover' | 'ultralight';
  tips: string[];
  warnings: string[];
}

export const TACKLE_TECHNIQUE_META: Record<
  TackleTechnique,
  { label: string; shortLabel: string; defaultRigG: number; maxRigG: number }
> = {
  spinning: { label: 'Спиннинг / джиг', shortLabel: 'Спиннинг', defaultRigG: 16, maxRigG: 120 },
  feeder: { label: 'Фидер / донка', shortLabel: 'Фидер', defaultRigG: 50, maxRigG: 180 },
  float: { label: 'Поплавок / матч', shortLabel: 'Поплавок', defaultRigG: 6, maxRigG: 30 },
  carp: { label: 'Карпфишинг', shortLabel: 'Карпфишинг', defaultRigG: 90, maxRigG: 180 },
  winter_ice: { label: 'Зимняя удочка', shortLabel: 'Зима / лёд', defaultRigG: 12, maxRigG: 60 },
};

export const TACKLE_FISH_CLASS_META: Record<
  TackleFishClass,
  { label: string; shortLabel: string; defaultTrophyKg: number }
> = {
  predator_toothy: { label: 'Щука / судак / налим', shortLabel: 'Щука / судак', defaultTrophyKg: 4.5 },
  predator_soft: { label: 'Окунь / голавль / форель', shortLabel: 'Окунь / голавль', defaultTrophyKg: 1.2 },
  peaceful_cautious: { label: 'Лещ / плотва / карась', shortLabel: 'Лещ / бель', defaultTrophyKg: 2.0 },
  carp_trophy: { label: 'Карп / сазан / сом', shortLabel: 'Карп / сазан', defaultTrophyKg: 8.0 },
};

export const TACKLE_LINE_TYPE_META: Record<
  TackleLineType,
  { label: string; shortLabel: string; knotEff: number; knotSuggestion: string }
> = {
  braid: {
    label: 'Шнур PE (плетёнка)',
    shortLabel: 'Шнур PE',
    knotEff: 0.78,
    knotSuggestion: 'Паломар / Улучшенный клинч',
  },
  mono: {
    label: 'Монофил (нейлон)',
    shortLabel: 'Монофил',
    knotEff: 0.84,
    knotSuggestion: 'Клинч / Юни',
  },
  fluoro: {
    label: 'Флюорокарбон',
    shortLabel: 'Флюоро',
    knotEff: 0.76,
    knotSuggestion: 'Паломар / Олбрайт',
  },
};

export const TACKLE_COVER_META: Record<TackleCover, { label: string; mult: number }> = {
  clean: { label: 'Чистое дно', mult: 1.0 },
  weedy: { label: 'Трава / камыш', mult: 1.22 },
  snags_rocks: { label: 'Коряги / камни / ракушка', mult: 1.42 },
};

export const TACKLE_FLOW_META: Record<TackleFlow, { label: string; mult: number }> = {
  calm: { label: 'Стоячая вода', mult: 1.0 },
  mild: { label: 'Слабое течение', mult: 1.1 },
  strong: { label: 'Сильное течение', mult: 1.26 },
};

export const TACKLE_CLARITY_META: Record<TackleClarity, { label: string }> = {
  clear: { label: 'Прозрачная' },
  moderate: { label: 'Средняя' },
  murky: { label: 'Мутная' },
};

const KG_TO_LB = 2.20462;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function round5(v: number): number {
  return Math.round(v / 5) * 5;
}

// Reference PE table (approximate real breaking strength in kg and nominal diameter in mm)
const PE_LADDER: Array<{ pe: number; kg: number; mm: number }> = [
  { pe: 0.2, kg: 1.6, mm: 0.07 },
  { pe: 0.3, kg: 2.3, mm: 0.09 },
  { pe: 0.4, kg: 3.1, mm: 0.10 },
  { pe: 0.6, kg: 4.5, mm: 0.13 },
  { pe: 0.8, kg: 5.8, mm: 0.15 },
  { pe: 1.0, kg: 7.4, mm: 0.17 },
  { pe: 1.2, kg: 8.8, mm: 0.19 },
  { pe: 1.5, kg: 10.6, mm: 0.21 },
  { pe: 2.0, kg: 13.8, mm: 0.24 },
  { pe: 2.5, kg: 16.5, mm: 0.27 },
  { pe: 3.0, kg: 19.8, mm: 0.29 },
  { pe: 4.0, kg: 25.0, mm: 0.33 },
  { pe: 5.0, kg: 31.0, mm: 0.37 },
  { pe: 6.0, kg: 36.0, mm: 0.41 },
];

function findPePair(minKg: number, maxKg: number): {
  peRange: string;
  minMm: number;
  maxMm: number;
} {
  const low =
    PE_LADDER.find((p) => p.kg >= minKg) ?? PE_LADDER[PE_LADDER.length - 1];
  const high =
    PE_LADDER.find((p) => p.kg >= maxKg) ?? PE_LADDER[PE_LADDER.length - 1];
  const peStr =
    low.pe === high.pe ? `#${low.pe.toFixed(1)} PE` : `#${low.pe.toFixed(1)}–#${high.pe.toFixed(1)} PE`;
  return {
    peRange: peStr,
    minMm: low.mm,
    maxMm: Math.max(low.mm, high.mm),
  };
}

// Approximate diameter (mm) from breaking load (kg) for nylon mono & fluorocarbon
function monoDiameterFromKg(kg: number): number {
  // Real nylon breaks ~85–110 * d^2 kg (e.g. 0.20mm ~3.6kg, 0.30mm ~7.8kg, 0.35mm ~10.2kg)
  const d = Math.sqrt(Math.max(0.2, kg) / 86);
  return round2(clamp(d, 0.08, 0.65));
}

function fluoroDiameterFromKg(kg: number): number {
  // Fluorocarbon is slightly thicker per kg than nylon (~72 * d^2 kg)
  const d = Math.sqrt(Math.max(0.2, kg) / 72);
  return round2(clamp(d, 0.09, 0.85));
}

export function inferTackleDefaults(params: {
  waterBody: WaterBody | null;
  species?: FishSpecies | null;
  month?: number;
}): TackleInputs {
  const wb = params.waterBody;
  const sp = params.species ?? null;
  const month = params.month ?? new Date().getMonth() + 1;
  const id = (sp?.id ?? '').toLowerCase();

  let fishClass: TackleFishClass = 'predator_toothy';
  let technique: TackleTechnique = month === 12 || month <= 2 ? 'winter_ice' : 'spinning';
  let trophyWeightKg = 4.0;
  let rigWeightG = 16;

  if (/(carp|karp|sazan|amur|som|catfish)/.test(id)) {
    fishClass = 'carp_trophy';
    technique = 'carp';
    trophyWeightKg = id.includes('som') || id.includes('catfish') ? 12.0 : 8.0;
    rigWeightG = 90;
  } else if (/(bream|lesh|roach|plotva|gustera|krasnoperka|crucian|karas|tench|lin|bleak|ukleyka|peskar)/.test(id)) {
    fishClass = 'peaceful_cautious';
    const isFloatFish = /(bleak|ukleyka|peskar|verhovka)/.test(id);
    technique =
      month === 12 || month <= 2
        ? 'winter_ice'
        : isFloatFish
          ? 'float'
          : 'feeder';
    trophyWeightKg = /bream|lesh/.test(id) ? 2.2 : /karas|lin/.test(id) ? 1.5 : 0.8;
    rigWeightG =
      technique === 'winter_ice'
        ? 5
        : technique === 'float'
          ? 4
          : wb?.type === 'river'
            ? 70
            : 40;
  } else if (/(perch|okun|chub|golavl|trout|forel|ide|yaz)/.test(id)) {
    fishClass = 'predator_soft';
    technique = month === 12 || month <= 2 ? 'winter_ice' : 'spinning';
    trophyWeightKg = 1.2;
    rigWeightG = technique === 'winter_ice' ? 10 : 10;
  } else {
    fishClass = 'predator_toothy';
    trophyWeightKg = /zander|sudak/.test(id) ? 3.5 : 4.5;
    rigWeightG = technique === 'winter_ice' ? 16 : wb?.type === 'river' ? 24 : 14;
  }

  const flow: TackleFlow = wb
    ? wb.type === 'river'
      ? 'strong'
      : wb.type === 'reservoir' || Boolean(wb.connected_to)
        ? 'mild'
        : 'calm'
    : 'calm';

  const lineType: TackleLineType =
    technique === 'carp' || technique === 'float'
      ? 'mono'
      : technique === 'winter_ice' && fishClass === 'peaceful_cautious'
        ? 'mono'
        : 'braid';

  const cover: TackleCover =
    wb?.vegetation_index === 'algal_bloom'
      ? 'weedy'
      : wb?.type === 'river'
        ? 'snags_rocks'
        : 'clean';

  return {
    technique,
    fishClass,
    trophyWeightKg,
    lineType,
    cover,
    flow,
    clarity: wb?.water_clarity ?? 'moderate',
    rigWeightG,
  };
}

function classifyRodPower(testMaxG: number): {
  code: TackleRecommendation['rod']['powerCode'];
  label: string;
} {
  if (testMaxG <= 7) return { code: 'UL', label: 'Ультралайт (UL)' };
  if (testMaxG <= 14) return { code: 'L', label: 'Лёгкий (L)' };
  if (testMaxG <= 22) return { code: 'ML', label: 'Средне-лёгкий (ML)' };
  if (testMaxG <= 35) return { code: 'M', label: 'Средний (M)' };
  if (testMaxG <= 55) return { code: 'MH', label: 'Средне-тяжёлый (MH)' };
  if (testMaxG <= 95) return { code: 'H', label: 'Тяжёлый (H)' };
  return { code: 'XH', label: 'Экстра-тяжёлый (XH)' };
}

/**
 * Calculates balanced main line breaking strength, leader parameters, rod casting test,
 * and reel drag setting based on target trophy weight and fishing conditions.
 */
export function calculateTackleSetup(inputs: TackleInputs): TackleRecommendation {
  const trophyKg = clamp(Number.isFinite(inputs.trophyWeightKg) ? inputs.trophyWeightKg : 3, 0.2, 30);
  const rigG = clamp(Number.isFinite(inputs.rigWeightG) ? inputs.rigWeightG : 16, 1, 180);

  const coverMult = TACKLE_COVER_META[inputs.cover].mult;
  const flowMult = TACKLE_FLOW_META[inputs.flow].mult;
  const clarityMult = inputs.clarity === 'clear' ? 0.92 : inputs.clarity === 'murky' ? 1.05 : 1.0;

  // Base breaking load curve vs trophy weight (sublinear scaling: a 1 kg fish needs ~2.5-3 kg line;
  // a 10 kg carp fights hard yet rod + drag absorb shock so ~9-12 kg suffices!)
  let baseKg = 1.9 + Math.pow(trophyKg, 0.68) * 2.1;

  if (inputs.fishClass === 'carp_trophy') baseKg *= 1.15;
  else if (inputs.fishClass === 'peaceful_cautious') baseKg *= 0.78;
  else if (inputs.fishClass === 'predator_soft') baseKg *= 0.86;

  // Technique adjustments (cast shock & abrasion)
  if (inputs.technique === 'feeder' && rigG >= 50) {
    baseKg = Math.max(baseKg, 3.6 + (rigG - 40) * 0.045);
  }
  if (inputs.technique === 'carp') {
    baseKg = Math.max(baseKg, 6.2);
  }
  if (inputs.technique === 'float') {
    baseKg *= 0.78;
  }
  if (inputs.technique === 'winter_ice') {
    // Shorter lever arm, vertical fight — keep slightly thinner line in cold clear water
    baseKg *= 0.82;
  }

  // Condition multipliers
  let targetKg = baseKg * coverMult * flowMult * clarityMult;

  // Keep braid casting shock reserve when throwing heavy lures
  if (inputs.lineType === 'braid' && rigG >= 28 && inputs.technique === 'spinning') {
    targetKg = Math.max(targetKg, 6.5 + (rigG - 28) * 0.14);
  }

  const minMainKg = round1(clamp(targetKg * 0.86, 0.9, 34));
  const maxMainKg = round1(clamp(targetKg * 1.16, minMainKg + 0.5, 40));
  const recMainKg = round1((minMainKg + maxMainKg) / 2);

  const lineMeta = TACKLE_LINE_TYPE_META[inputs.lineType];
  const knotEff = lineMeta.knotEff;
  const effectiveOnKnotKg = round1(recMainKg * knotEff);

  let peRange: string | null = null;
  let minMainMm: number;
  let maxMainMm: number;

  if (inputs.lineType === 'braid') {
    const pe = findPePair(minMainKg, maxMainKg);
    peRange = pe.peRange;
    minMainMm = pe.minMm;
    maxMainMm = pe.maxMm;
  } else if (inputs.lineType === 'mono') {
    minMainMm = monoDiameterFromKg(minMainKg);
    maxMainMm = Math.max(minMainMm + 0.02, monoDiameterFromKg(maxMainKg));
  } else {
    minMainMm = fluoroDiameterFromKg(minMainKg);
    maxMainMm = Math.max(minMainMm + 0.02, fluoroDiameterFromKg(maxMainKg));
  }

  // Leader selection: bite-proof for toothy predators, abrasion/stealth weak-link for others
  let leaderMaterial: TackleRecommendation['leader']['material'] = 'fluoro_fine';
  let leaderMaterialLabel = 'Флюорокарбон (поводок)';
  let leaderMinKg: number;
  let leaderMaxKg: number;
  let leaderMinMm: number;
  let leaderMaxMm: number;
  let lengthCm: string;
  let isBiteProof = false;
  let roleNote: string;

  if (inputs.fishClass === 'predator_toothy') {
    if (inputs.clarity === 'clear' && inputs.cover === 'clean' && trophyKg <= 3.5) {
      leaderMaterial = 'fluoro_thick';
      leaderMaterialLabel = 'Толстый флюорокарбон';
      leaderMinMm = 0.45;
      leaderMaxMm = 0.55;
      leaderMinKg = round1(Math.max(effectiveOnKnotKg * 0.95, 11.5));
      leaderMaxKg = round1(Math.max(leaderMinKg + 2.5, 16.0));
      lengthCm = '35–50 см';
      isBiteProof = true;
      roleNote = 'Менее заметен в прозрачной воде и хорошо держит срез о зубы и ракушку.';
    } else {
      leaderMaterial = 'steel_titan';
      leaderMaterialLabel = 'Титан / струна / сталь';
      leaderMinMm = trophyKg >= 6 ? 0.35 : 0.28;
      leaderMaxMm = trophyKg >= 6 ? 0.45 : 0.35;
      leaderMinKg = round1(Math.max(recMainKg * 1.1, 8.0));
      leaderMaxKg = round1(Math.max(leaderMinKg + 3.0, recMainKg * 1.45));
      lengthCm = inputs.technique === 'winter_ice' ? '20–30 см' : '25–40 см';
      isBiteProof = true;
      roleNote = 'Защита от щучьих зубов — при зацепе разрывается узел у основания, сохраняя шнур.';
    }
  } else if (inputs.technique === 'carp') {
    leaderMaterial = 'braid_shock';
    leaderMaterialLabel = inputs.cover === 'snags_rocks' ? 'Плетёный поводковый в оплётке' : 'Мягкий поводковый материал';
    leaderMinKg = round1(clamp(recMainKg * 0.92, 6.8, 22));
    leaderMaxKg = round1(clamp(recMainKg * 1.25, leaderMinKg + 1.5, 28));
    leaderMinMm = round2(clamp(monoDiameterFromKg(leaderMinKg * 0.8), 0.24, 0.50));
    leaderMaxMm = round2(Math.max(leaderMinMm + 0.04, monoDiameterFromKg(leaderMaxKg * 0.8)));
    lengthCm = '18–25 см (волосяной монтаж)';
    roleNote = 'Выдерживает рывки у коряг и камней; перед оснасткой используйте лидкор или шок-лидер.';
  } else if (inputs.technique === 'feeder' || inputs.technique === 'float') {
    // Classic weak-link rule: hooklength strictly weaker than main line (35–60% of main knot strength)
    const stealthMult = inputs.clarity === 'clear' ? 0.44 : inputs.clarity === 'murky' ? 0.62 : 0.54;
    const rawLeaderKg = clamp(effectiveOnKnotKg * stealthMult, 0.7, Math.min(effectiveOnKnotKg * 0.82, 5.5));
    leaderMaterial = inputs.clarity === 'clear' ? 'fluoro_fine' : 'mono_fine';
    leaderMaterialLabel =
      inputs.clarity === 'clear' ? 'Тонкий флюорокарбон' : 'Тонкая монолеска (поводок)';
    leaderMinKg = round1(clamp(rawLeaderKg * 0.82, 0.6, 5.0));
    leaderMaxKg = round1(clamp(rawLeaderKg * 1.18, leaderMinKg + 0.3, Math.max(leaderMinKg + 0.4, effectiveOnKnotKg * 0.85)));
    leaderMinMm =
      leaderMaterial === 'fluoro_fine'
        ? fluoroDiameterFromKg(leaderMinKg)
        : monoDiameterFromKg(leaderMinKg);
    leaderMaxMm = Math.max(
      leaderMinMm + 0.02,
      leaderMaterial === 'fluoro_fine'
        ? fluoroDiameterFromKg(leaderMaxKg)
        : monoDiameterFromKg(leaderMaxKg)
    );
    lengthCm =
      inputs.technique === 'float'
        ? '20–35 см'
        : inputs.flow === 'strong'
          ? '60–90 см'
          : inputs.clarity === 'clear'
            ? '90–140 см'
            : '50–80 см';
    roleNote = 'Поводок слабее основы: при зацепе или перегрузе обрывается только крючок, а вся оснастка сохраняется.';
  } else {
    // Soft predator spinning / winter ice — abrasion fluoro leader slightly below main knot strength
    const rawLeaderKg = clamp(effectiveOnKnotKg * 0.84, 1.0, effectiveOnKnotKg * 0.92);
    leaderMaterial = 'fluoro_fine';
    leaderMaterialLabel = 'Флюорокарбон (шоклидер)';
    leaderMinKg = round1(clamp(rawLeaderKg * 0.85, 0.9, 12));
    leaderMaxKg = round1(clamp(rawLeaderKg * 1.12, leaderMinKg + 0.3, recMainKg * 0.95));
    leaderMinMm = fluoroDiameterFromKg(leaderMinKg);
    leaderMaxMm = Math.max(leaderMinMm + 0.02, fluoroDiameterFromKg(leaderMaxKg));
    lengthCm = inputs.technique === 'winter_ice' ? '25–45 см' : '50–90 см';
    roleNote = 'Маскирует оснастку и защищает шнур от истирания на бровках, ракушке и камнях.';
  }

  const leaderRecKg = round1((leaderMinKg + leaderMaxKg) / 2);

  // Rod test & line rating
  let testMinG: number;
  let testMaxG: number;
  let carpTestLb: string | null = null;
  let lengthLabel: string;
  let actionLabel: string;

  if (inputs.technique === 'carp') {
    const lbBase = 2.75 + clamp((trophyKg - 3) * 0.08, 0, 0.8) + (inputs.flow === 'strong' || rigG >= 110 ? 0.25 : 0);
    const lbLow = Math.round(clamp(lbBase, 2.75, 3.75) * 4) / 4;
    const lbHigh = Math.min(4.0, lbLow + 0.5);
    carpTestLb = `${lbLow.toFixed(2).replace(/\.00$/, '')}–${lbHigh.toFixed(2).replace(/\.00$/, '')} lb`;
    testMinG = round5(clamp(rigG * 0.72, 60, 120));
    testMaxG = round5(clamp(rigG * 1.45, 100, 180));
    lengthLabel = '3.6–3.9 м (12–13 ft)';
    actionLabel = 'Прогрессивный (Medium-Fast)';
  } else if (inputs.technique === 'feeder') {
    const flowBump = inputs.flow === 'strong' ? 30 : inputs.flow === 'mild' ? 15 : 0;
    testMinG = round5(clamp(Math.min(rigG * 0.5, 45), 10, 80));
    testMaxG = round5(clamp(rigG * 1.38 + flowBump * 0.6, 40, 180));
    lengthLabel = inputs.flow === 'strong' ? '3.9–4.2 м' : '3.3–3.9 м';
    actionLabel = 'Прогрессивный (квинвертипы 0.5–3 oz)';
  } else if (inputs.technique === 'float') {
    testMinG = Math.max(1, Math.round(rigG * 0.4));
    testMaxG = Math.max(8, round5(rigG * 1.8 + trophyKg * 2.2));
    lengthLabel = inputs.flow === 'strong' ? '5.0–6.0 м (болонка)' : '3.9–4.5 м (матч / мах)';
    actionLabel = 'Средне-быстрый (отрабатывает рывки)';
  } else if (inputs.technique === 'winter_ice') {
    testMinG = Math.max(2, Math.round(rigG * 0.5));
    testMaxG = Math.max(10, round5(rigG * 1.65 + (trophyKg >= 5 ? 8 : 0)));
    lengthLabel = trophyKg >= 4 ? '0.60–0.75 м (жёсткий хлыст)' : '0.45–0.65 м';
    actionLabel = inputs.fishClass === 'predator_toothy' ? 'Жёсткий (подсечка судака/щуки)' : 'Гибкий с кивком';
  } else {
    // Spinning: cover both lure working weight and trophy control reserve
    const trophyMinMaxG =
      trophyKg <= 1.0 ? 10 : trophyKg <= 2.5 ? 18 : trophyKg <= 5.0 ? 28 : trophyKg <= 9.0 ? 45 : 65;
    const rawMax = Math.max(rigG * 1.48, trophyMinMaxG) * (inputs.cover === 'snags_rocks' ? 1.15 : 1.0);
    testMaxG = Math.max(7, round5(clamp(rawMax, 7, 130)));
    testMinG = Math.max(1, round5(Math.min(rigG * 0.55, testMaxG * 0.32)));
    if (testMinG >= testMaxG) testMinG = Math.max(1, testMaxG - 5);
    lengthLabel =
      inputs.cover === 'weedy'
        ? '2.3–2.6 м'
        : inputs.flow === 'strong'
          ? '2.5–2.8 м (берег)'
          : '2.1–2.4 м (универсал)';
    actionLabel =
      inputs.fishClass === 'predator_toothy'
        ? 'Быстрый (Fast)'
        : 'Средне-быстрый (Mod-Fast)';
  }

  const power = classifyRodPower(testMaxG);
  const lineClassLbMin = Math.max(2, Math.round(minMainKg * KG_TO_LB * 0.85));
  const lineClassLbMax = Math.max(lineClassLbMin + 4, Math.round(maxMainKg * KG_TO_LB * 1.1));

  // Reel drag setting: 25-33% of weakest link (either knot strength or weaker non-bite-proof leader)
  const weakLinkKg = isBiteProof
    ? effectiveOnKnotKg
    : Math.min(effectiveOnKnotKg, leaderRecKg);
  const dragRecKg = round1(clamp(weakLinkKg * 0.3, 0.25, 11.0));
  const dragMinKg = round1(Math.max(0.2, dragRecKg * 0.8));
  const dragMaxKg = round1(Math.min(weakLinkKg * 0.42, dragRecKg * 1.25));

  // Strength hierarchy chart bars (normalized to mainLine.recommendedKg)
  const scaleBase = Math.max(recMainKg, leaderRecKg, 1);
  const chainBars: TackleChainBar[] = [
    {
      id: 'main',
      label: 'Основа',
      kg: recMainKg,
      sharePct: Math.round((recMainKg / scaleBase) * 100),
      colorHex: '#0284C7',
      note: peRange ?? `${minMainMm.toFixed(2)}–${maxMainMm.toFixed(2)} мм`,
    },
    {
      id: 'knot',
      label: 'На узле',
      kg: effectiveOnKnotKg,
      sharePct: Math.round((effectiveOnKnotKg / scaleBase) * 100),
      colorHex: '#6366F1',
      note: `~${Math.round(knotEff * 100)}% от основы`,
    },
    {
      id: 'leader',
      label: 'Поводок',
      kg: leaderRecKg,
      sharePct: Math.round((leaderRecKg / scaleBase) * 100),
      colorHex: isBiteProof ? '#0D9488' : '#D97706',
      note: isBiteProof ? 'с защитой от зубов' : 'слабое звено',
    },
    {
      id: 'drag',
      label: 'Фрикцион',
      kg: dragRecKg,
      sharePct: Math.round((dragRecKg / scaleBase) * 100),
      colorHex: '#E11D48',
      note: '~30% от слабого звена',
    },
  ];

  // Contextual tips & warnings
  const tips: string[] = [];
  const warnings: string[] = [];

  tips.push(`Узел под ${lineMeta.shortLabel}: ${lineMeta.knotSuggestion} (сохраняет ~${Math.round(knotEff * 100)}% прочности).`);
  if (inputs.clarity === 'clear' && inputs.lineType === 'braid' && !isBiteProof) {
    tips.push('В прозрачной воде ставьте флюорокарбоновый поводок не короче 60–90 см — это снижает число холостых выходов.');
  }
  if (inputs.flow === 'strong' && inputs.technique === 'feeder') {
    tips.push('На сильном течении берите шнур минимально допустимого диаметра: тонкий шнур меньше парусит и удерживает более лёгкую кормушку.');
  }
  if (inputs.technique === 'spinning' && inputs.cover === 'weedy') {
    tips.push('В траве и камыше подтяните фрикцион на четверть перед вываживанием, чтобы не дать рыбе уйти в плотные заросли.');
  }

  if (inputs.fishClass === 'predator_toothy' && !isBiteProof) {
    warnings.push('Для хищника с зубами обязательно добавляйте поводок из титана, струны или толстого флюорокарбона (≥ 0.45 мм).');
  }
  if (inputs.cover === 'snags_rocks' && inputs.lineType === 'fluoro' && inputs.technique === 'spinning') {
    warnings.push('Чистый флюорокарбон на основной шпуле в коряжнике сильно растягивает подсечку — чаще выгоднее шнур + шок-лидер.');
  }
  if (trophyKg >= 6 && inputs.technique === 'float') {
    warnings.push('Для трофеев от 6 кг поплавочной снасти требуется мощный карповый или болонский бланк с надёжной катушкой и подсаком.');
  }
  if (inputs.technique === 'spinning' && rigG > testMaxG * 0.92) {
    warnings.push('Рабочий вес приманки близок к верхнему тесту — для силового заброса берите удилище на класс мощнее.');
  }

  const balanceStatus: TackleRecommendation['balanceStatus'] =
    inputs.cover === 'snags_rocks' || trophyKg >= 7
      ? 'heavy_cover'
      : testMaxG <= 12
        ? 'ultralight'
        : 'balanced';

  return {
    mainLine: {
      type: inputs.lineType,
      typeLabel: lineMeta.label,
      minKg: minMainKg,
      maxKg: maxMainKg,
      recommendedKg: recMainKg,
      minLb: Math.round(minMainKg * KG_TO_LB),
      maxLb: Math.round(maxMainKg * KG_TO_LB),
      minMm: minMainMm,
      maxMm: maxMainMm,
      peRange,
      knotEfficiencyPct: Math.round(knotEff * 100),
      effectiveOnKnotKg,
      knotSuggestion: lineMeta.knotSuggestion,
    },
    leader: {
      material: leaderMaterial,
      materialLabel: leaderMaterialLabel,
      minKg: leaderMinKg,
      maxKg: leaderMaxKg,
      recommendedKg: leaderRecKg,
      minMm: leaderMinMm,
      maxMm: leaderMaxMm,
      lengthCm,
      isBiteProof,
      roleNote,
    },
    rod: {
      powerCode: power.code,
      powerLabel: power.label,
      testMinG,
      testMaxG,
      lineClassLbMin,
      lineClassLbMax,
      actionLabel,
      lengthLabel,
      carpTestLb,
    },
    drag: {
      minKg: dragMinKg,
      maxKg: dragMaxKg,
      recommendedKg: dragRecKg,
      pctOfWeakLink: Math.round((dragRecKg / Math.max(0.2, weakLinkKg)) * 100),
    },
    chainBars,
    balanceStatus,
    tips,
    warnings,
  };
}

export function buildTackleCopyText(
  inputs: TackleInputs,
  rec: TackleRecommendation,
  waterBodyName?: string
): string {
  const header = `Подбор снасти${waterBodyName ? ` (${waterBodyName})` : ''}: ${TACKLE_TECHNIQUE_META[inputs.technique].shortLabel} · ${TACKLE_FISH_CLASS_META[inputs.fishClass].shortLabel} до ${inputs.trophyWeightKg.toFixed(1)} кг`;
  const conditions = `Условия: ${TACKLE_COVER_META[inputs.cover].label} · ${TACKLE_FLOW_META[inputs.flow].label} · вода: ${TACKLE_CLARITY_META[inputs.clarity].label} · вес монтажа: ${inputs.rigWeightG} г`;
  const mainStr = rec.mainLine.peRange
    ? `${rec.mainLine.typeLabel} ${rec.mainLine.peRange} (${rec.mainLine.minMm.toFixed(2)}–${rec.mainLine.maxMm.toFixed(2)} мм), ${rec.mainLine.minKg}–${rec.mainLine.maxKg} кг (${rec.mainLine.minLb}–${rec.mainLine.maxLb} lb)`
    : `${rec.mainLine.typeLabel} ${rec.mainLine.minMm.toFixed(2)}–${rec.mainLine.maxMm.toFixed(2)} мм, ${rec.mainLine.minKg}–${rec.mainLine.maxKg} кг (${rec.mainLine.minLb}–${rec.mainLine.maxLb} lb)`;
  const rodStr = rec.rod.carpTestLb
    ? `${rec.rod.carpTestLb} (${rec.rod.testMinG}–${rec.rod.testMaxG} г), ${rec.rod.lengthLabel}`
    : `${rec.rod.testMinG}–${rec.rod.testMaxG} г (${rec.rod.powerLabel}), ${rec.rod.lengthLabel}`;
  return [
    header,
    conditions,
    `• Основа: ${mainStr}`,
    `• Поводок: ${rec.leader.materialLabel} ${rec.leader.minMm.toFixed(2)}–${rec.leader.maxMm.toFixed(2)} мм (${rec.leader.minKg}–${rec.leader.maxKg} кг), длина ${rec.leader.lengthCm}`,
    `• Удилище: ${rodStr}, строй: ${rec.rod.actionLabel}`,
    `• Фрикцион: ${rec.drag.minKg}–${rec.drag.maxKg} кг (узел: ${rec.mainLine.knotSuggestion})`,
  ].join('\n');
}
