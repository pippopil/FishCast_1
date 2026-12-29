import type { FishSpecies, WaterBody } from './types';

export type LureFamily = 'wobbler' | 'spoon_spinner' | 'silicone';
export type LureFilterFamily = 'all' | LureFamily;
export type LureClarity = 'clear' | 'moderate' | 'murky';
export type LureFlow = 'still' | 'mild' | 'strong';
export type LurePredator = 'pike' | 'zander' | 'perch' | 'chub_asp' | 'universal';

export interface LureAdvisorInputs {
  clarity: LureClarity;
  depthM: number;
  flow: LureFlow;
  predator: LurePredator;
  familyFilter: LureFilterFamily;
  month: number;
}

export interface LureColorTone {
  id: string;
  label: string;
  hex: string;
  accentHex: string;
  note: string;
}

export interface LureAdvisorItem {
  id: string;
  name: string;
  family: LureFamily;
  score: number;
  sizeLabel: string;
  weightRangeG: [number, number];
  weightLabel: string;
  depthRangeLabel: string;
  retrieve: string;
  reasons: string[];
  vibrationLevel: 'низкая' | 'средняя' | 'высокая';
  flowStability: 'слабая' | 'средняя' | 'высокая';
  colorTones: LureColorTone[];
}

export interface LureFamilyScore {
  family: LureFamily;
  label: string;
  shortLabel: string;
  score: number;
  fill: string;
  bestLureName: string;
}

export interface LureAdvisorResult {
  topFamily: LureFamilyScore;
  familyScores: LureFamilyScore[];
  recommendations: LureAdvisorItem[];
  allRankedCount: number;
  paletteTitle: string;
  paletteDescription: string;
  primaryColors: LureColorTone[];
  targetWeightLabel: string;
  waterZoneLabel: string;
  tacticalTips: string[];
}

export const LURE_FAMILY_META: Record<
  LureFamily,
  { label: string; shortLabel: string; fill: string }
> = {
  wobbler: { label: 'Воблеры', shortLabel: 'Воблеры', fill: '#0284c7' },
  spoon_spinner: { label: 'Блёсны', shortLabel: 'Блёсны', fill: '#d97706' },
  silicone: { label: 'Силикон и джиг', shortLabel: 'Силикон', fill: '#0d9488' },
};

export const LURE_CLARITY_META: Record<LureClarity, { label: string; shortLabel: string }> = {
  clear: { label: 'Прозрачная (> 1.5 м)', shortLabel: 'Прозрачная' },
  moderate: { label: 'Средняя (0.7–1.5 м)', shortLabel: 'Средняя' },
  murky: { label: 'Мутная (< 0.7 м)', shortLabel: 'Мутная' },
};

export const LURE_FLOW_META: Record<LureFlow, { label: string; shortLabel: string }> = {
  still: { label: 'Стоячая вода', shortLabel: 'Стоячая' },
  mild: { label: 'Слабое течение', shortLabel: 'Слабое' },
  strong: { label: 'Сильное течение', shortLabel: 'Сильное' },
};

export const LURE_PREDATOR_META: Record<LurePredator, { label: string }> = {
  universal: { label: 'Универсально' },
  pike: { label: 'Щука' },
  zander: { label: 'Судак' },
  perch: { label: 'Окунь' },
  chub_asp: { label: 'Голавль / жерех' },
};

interface LureArchetypeSpec {
  id: string;
  name: string;
  family: LureFamily;
  sizeLabel: string;
  depthMinM: number;
  depthMaxM: number;
  sweetDepthMinM: number;
  sweetDepthMaxM: number;
  baseWeightG: [number, number];
  dynamicWeight: boolean;
  weightScale: number;
  bestFlows: LureFlow[];
  avoidFlows?: LureFlow[];
  bestClarities: LureClarity[];
  predatorAffinity: Record<LurePredator, number>;
  vibration: 'низкая' | 'средняя' | 'высокая';
  flowStability: 'слабая' | 'средняя' | 'высокая';
  retrieve: string;
  coldBonus: number;
  warmBonus: number;
}

const LURE_CATALOG: LureArchetypeSpec[] = [
  // Wobblers
  {
    id: 'topwater-popper',
    name: 'Поппер / уокер (поверхностник)',
    family: 'wobbler',
    sizeLabel: '65–90 мм',
    depthMinM: 0,
    depthMaxM: 2.0,
    sweetDepthMinM: 0.3,
    sweetDepthMaxM: 1.4,
    baseWeightG: [7, 14],
    dynamicWeight: false,
    weightScale: 1,
    bestFlows: ['still'],
    avoidFlows: ['strong'],
    bestClarities: ['clear', 'moderate'],
    predatorAffinity: { pike: 22, zander: -20, perch: 20, chub_asp: 18, universal: 10 },
    vibration: 'средняя',
    flowStability: 'слабая',
    retrieve: 'Короткие серии рывков «бульк — пауза 1–2 с» или «ёлочка» по окнам травы.',
    coldBonus: -24,
    warmBonus: 16,
  },
  {
    id: 'minnow-sr-80',
    name: 'Минноу SR 70–90 мм',
    family: 'wobbler',
    sizeLabel: '70–90 мм',
    depthMinM: 0.4,
    depthMaxM: 2.5,
    sweetDepthMinM: 0.6,
    sweetDepthMaxM: 1.8,
    baseWeightG: [6, 11],
    dynamicWeight: false,
    weightScale: 1,
    bestFlows: ['still', 'mild'],
    bestClarities: ['clear', 'moderate'],
    predatorAffinity: { pike: 16, zander: 8, perch: 22, chub_asp: 16, universal: 16 },
    vibration: 'низкая',
    flowStability: 'средняя',
    retrieve: 'Мягкий твичинг с паузами 1–3 с или равномерная с короткими потяжками.',
    coldBonus: 2,
    warmBonus: 8,
  },
  {
    id: 'minnow-sp-120',
    name: 'Минноу SP 110–130 мм (суспендер)',
    family: 'wobbler',
    sizeLabel: '110–130 мм',
    depthMinM: 1.0,
    depthMaxM: 3.6,
    sweetDepthMinM: 1.3,
    sweetDepthMaxM: 2.7,
    baseWeightG: [14, 24],
    dynamicWeight: false,
    weightScale: 1,
    bestFlows: ['still', 'mild'],
    avoidFlows: ['strong'],
    bestClarities: ['clear', 'moderate', 'murky'],
    predatorAffinity: { pike: 28, zander: 12, perch: -4, chub_asp: -12, universal: 18 },
    vibration: 'средняя',
    flowStability: 'средняя',
    retrieve: 'Твичинг «два рывка — пауза 3–6 с» (осенью до 8 с) на кромке свала и травы.',
    coldBonus: 12,
    warmBonus: 4,
  },
  {
    id: 'crank-sr-45',
    name: 'Кренк SR 38–55 мм',
    family: 'wobbler',
    sizeLabel: '38–55 мм',
    depthMinM: 0.4,
    depthMaxM: 2.8,
    sweetDepthMinM: 0.6,
    sweetDepthMaxM: 2.0,
    baseWeightG: [4, 10],
    dynamicWeight: false,
    weightScale: 1,
    bestFlows: ['mild', 'strong'],
    bestClarities: ['moderate', 'murky'],
    predatorAffinity: { pike: 8, zander: 4, perch: 18, chub_asp: 30, universal: 16 },
    vibration: 'высокая',
    flowStability: 'высокая',
    retrieve: 'Равномерная на снос по дуге и медленно против струи с контролем сбоя игры.',
    coldBonus: -10,
    warmBonus: 14,
  },
  {
    id: 'crank-dr-65',
    name: 'Кренк DR 60–75 мм (глубоководный)',
    family: 'wobbler',
    sizeLabel: '60–75 мм',
    depthMinM: 2.2,
    depthMaxM: 6.2,
    sweetDepthMinM: 2.8,
    sweetDepthMaxM: 5.0,
    baseWeightG: [12, 22],
    dynamicWeight: false,
    weightScale: 1,
    bestFlows: ['mild', 'strong'],
    bestClarities: ['moderate', 'murky'],
    predatorAffinity: { pike: 16, zander: 24, perch: 8, chub_asp: 14, universal: 18 },
    vibration: 'высокая',
    flowStability: 'высокая',
    retrieve: 'Уверенная равномерная проводка с чирканьем лопастью по дну и всплытием на паузе.',
    coldBonus: -2,
    warmBonus: 10,
  },
  {
    id: 'shad-mdr-80',
    name: 'Шед MDR 70–90 мм',
    family: 'wobbler',
    sizeLabel: '70–90 мм',
    depthMinM: 1.8,
    depthMaxM: 4.8,
    sweetDepthMinM: 2.2,
    sweetDepthMaxM: 3.9,
    baseWeightG: [9, 17],
    dynamicWeight: false,
    weightScale: 1,
    bestFlows: ['still', 'mild', 'strong'],
    bestClarities: ['clear', 'moderate'],
    predatorAffinity: { pike: 18, zander: 22, perch: 16, chub_asp: 8, universal: 19 },
    vibration: 'средняя',
    flowStability: 'высокая',
    retrieve: 'Stop-and-Go или плавный твичинг вдоль бровки с паузами 2–3 с.',
    coldBonus: 6,
    warmBonus: 6,
  },
  {
    id: 'vib-rattlin-75',
    name: 'Раттлин / виб 65–85 мм',
    family: 'wobbler',
    sizeLabel: '65–85 мм',
    depthMinM: 2.6,
    depthMaxM: 14.0,
    sweetDepthMinM: 3.8,
    sweetDepthMaxM: 10.5,
    baseWeightG: [14, 32],
    dynamicWeight: true,
    weightScale: 0.95,
    bestFlows: ['still', 'mild', 'strong'],
    bestClarities: ['clear', 'moderate', 'murky'],
    predatorAffinity: { pike: 18, zander: 30, perch: 14, chub_asp: 10, universal: 22 },
    vibration: 'высокая',
    flowStability: 'высокая',
    retrieve: 'Джиговая ступенька (1–2 оборота — касание дна) или волнообразная пелагика.',
    coldBonus: 18,
    warmBonus: 4,
  },

  // Spoons & Spinners
  {
    id: 'inline-spinner-2',
    name: 'Вертушка №1–2 (лепесток long/comet)',
    family: 'spoon_spinner',
    sizeLabel: '№1–2 (3–6 г)',
    depthMinM: 0.4,
    depthMaxM: 2.6,
    sweetDepthMinM: 0.6,
    sweetDepthMaxM: 1.8,
    baseWeightG: [3, 7],
    dynamicWeight: false,
    weightScale: 1,
    bestFlows: ['still', 'mild', 'strong'],
    bestClarities: ['clear', 'moderate'],
    predatorAffinity: { pike: 6, zander: -10, perch: 28, chub_asp: 26, universal: 16 },
    vibration: 'средняя',
    flowStability: 'средняя',
    retrieve: 'Медленная стабильная проводка на грани срыва лепестка в верхнем и среднем слое.',
    coldBonus: -14,
    warmBonus: 14,
  },
  {
    id: 'inline-spinner-4',
    name: 'Вертушка №3–4 (широкий лепесток)',
    family: 'spoon_spinner',
    sizeLabel: '№3–4 (8–14 г)',
    depthMinM: 0.8,
    depthMaxM: 3.4,
    sweetDepthMinM: 1.0,
    sweetDepthMaxM: 2.5,
    baseWeightG: [8, 14],
    dynamicWeight: false,
    weightScale: 1,
    bestFlows: ['still', 'mild'],
    avoidFlows: ['strong'],
    bestClarities: ['moderate', 'murky'],
    predatorAffinity: { pike: 24, zander: -4, perch: 18, chub_asp: 8, universal: 16 },
    vibration: 'высокая',
    flowStability: 'слабая',
    retrieve: 'Равномерная проводка вдоль травы и заливов с коротким замедлением у коряг.',
    coldBonus: -10,
    warmBonus: 10,
  },
  {
    id: 'weedless-spoon',
    name: 'Колебалка-незацепляйка 12–22 г',
    family: 'spoon_spinner',
    sizeLabel: '65–85 мм',
    depthMinM: 0.4,
    depthMaxM: 3.0,
    sweetDepthMinM: 0.5,
    sweetDepthMaxM: 2.2,
    baseWeightG: [12, 22],
    dynamicWeight: false,
    weightScale: 1,
    bestFlows: ['still'],
    avoidFlows: ['strong'],
    bestClarities: ['moderate', 'murky'],
    predatorAffinity: { pike: 28, zander: -16, perch: -4, chub_asp: -14, universal: 10 },
    vibration: 'средняя',
    flowStability: 'слабая',
    retrieve: 'Медленная протяжка прямо через кувшинки со сбросами в чистые окна.',
    coldBonus: -4,
    warmBonus: 12,
  },
  {
    id: 'wide-spoon',
    name: 'Широкая колебалка 16–28 г',
    family: 'spoon_spinner',
    sizeLabel: '70–95 мм',
    depthMinM: 1.2,
    depthMaxM: 6.0,
    sweetDepthMinM: 1.8,
    sweetDepthMaxM: 4.5,
    baseWeightG: [16, 28],
    dynamicWeight: true,
    weightScale: 0.9,
    bestFlows: ['still', 'mild'],
    avoidFlows: ['strong'],
    bestClarities: ['clear', 'moderate', 'murky'],
    predatorAffinity: { pike: 26, zander: 10, perch: 4, chub_asp: 0, universal: 18 },
    vibration: 'средняя',
    flowStability: 'слабая',
    retrieve: 'Медленная волнообразная с паузами осыпания 2–4 с у бровки.',
    coldBonus: 14,
    warmBonus: 2,
  },
  {
    id: 'pilker-kastmaster',
    name: 'Узкая колебалка / пилькер (кастмастер)',
    family: 'spoon_spinner',
    sizeLabel: '55–80 мм',
    depthMinM: 1.4,
    depthMaxM: 11.0,
    sweetDepthMinM: 2.2,
    sweetDepthMaxM: 7.5,
    baseWeightG: [14, 36],
    dynamicWeight: true,
    weightScale: 1.05,
    bestFlows: ['mild', 'strong'],
    bestClarities: ['clear', 'moderate'],
    predatorAffinity: { pike: 10, zander: 22, perch: 18, chub_asp: 30, universal: 20 },
    vibration: 'низкая',
    flowStability: 'высокая',
    retrieve: 'Дальний заброс, быстрая пелагика в струе или резкие подбросы в яме.',
    coldBonus: 8,
    warmBonus: 8,
  },
  {
    id: 'tail-spinner',
    name: 'Тейл-спиннер (блесна с лепестком)',
    family: 'spoon_spinner',
    sizeLabel: '30–48 мм',
    depthMinM: 1.5,
    depthMaxM: 10.5,
    sweetDepthMinM: 2.2,
    sweetDepthMaxM: 7.5,
    baseWeightG: [10, 28],
    dynamicWeight: true,
    weightScale: 0.95,
    bestFlows: ['still', 'mild', 'strong'],
    bestClarities: ['clear', 'moderate', 'murky'],
    predatorAffinity: { pike: 12, zander: 20, perch: 30, chub_asp: 22, universal: 22 },
    vibration: 'высокая',
    flowStability: 'высокая',
    retrieve: 'Джиговая ступенька без касания дна или равномерная в нижнем горизонте.',
    coldBonus: 6,
    warmBonus: 10,
  },
  {
    id: 'blade-cicada',
    name: 'Цикада (блейдбейт)',
    family: 'spoon_spinner',
    sizeLabel: '45–65 мм',
    depthMinM: 1.8,
    depthMaxM: 10.5,
    sweetDepthMinM: 2.6,
    sweetDepthMaxM: 7.8,
    baseWeightG: [12, 26],
    dynamicWeight: true,
    weightScale: 0.95,
    bestFlows: ['mild', 'strong'],
    bestClarities: ['moderate', 'murky'],
    predatorAffinity: { pike: 14, zander: 24, perch: 20, chub_asp: 18, universal: 19 },
    vibration: 'высокая',
    flowStability: 'высокая',
    retrieve: 'Короткие подрывы кончиком удилища с паузой до отбоя дна (вибрация на подъёме).',
    coldBonus: 12,
    warmBonus: 4,
  },

  // Silicone / Jig
  {
    id: 'micro-jig-slug',
    name: 'Микроджиг / слаг 5–7 см',
    family: 'silicone',
    sizeLabel: '5–7 см (2–2.8")',
    depthMinM: 0.6,
    depthMaxM: 5.0,
    sweetDepthMinM: 1.0,
    sweetDepthMaxM: 3.6,
    baseWeightG: [3, 12],
    dynamicWeight: true,
    weightScale: 0.55,
    bestFlows: ['still', 'mild'],
    avoidFlows: ['strong'],
    bestClarities: ['clear', 'moderate'],
    predatorAffinity: { pike: 2, zander: 12, perch: 32, chub_asp: 12, universal: 16 },
    vibration: 'низкая',
    flowStability: 'средняя',
    retrieve: 'Двойной подрыв и плавное шевеление на дне с паузами 2–4 с.',
    coldBonus: 10,
    warmBonus: 6,
  },
  {
    id: 'shad-classic-90',
    name: 'Виброхвост 8–10 см (классический джиг)',
    family: 'silicone',
    sizeLabel: '8–10 см (3.2–4")',
    depthMinM: 1.6,
    depthMaxM: 14.0,
    sweetDepthMinM: 2.5,
    sweetDepthMaxM: 11.0,
    baseWeightG: [8, 36],
    dynamicWeight: true,
    weightScale: 1.0,
    bestFlows: ['still', 'mild', 'strong'],
    bestClarities: ['clear', 'moderate', 'murky'],
    predatorAffinity: { pike: 22, zander: 32, perch: 20, chub_asp: 2, universal: 26 },
    vibration: 'средняя',
    flowStability: 'высокая',
    retrieve: 'Ступенька: 2 оборота катушки — пауза 2–3 с до касания дна.',
    coldBonus: 14,
    warmBonus: 4,
  },
  {
    id: 'big-shad-140',
    name: 'Крупный виброхвост 12–16 см (трофей)',
    family: 'silicone',
    sizeLabel: '12–16 см (5–6.3")',
    depthMinM: 1.4,
    depthMaxM: 11.5,
    sweetDepthMinM: 2.2,
    sweetDepthMaxM: 8.5,
    baseWeightG: [10, 32],
    dynamicWeight: true,
    weightScale: 1.12,
    bestFlows: ['still', 'mild'],
    bestClarities: ['moderate', 'murky'],
    predatorAffinity: { pike: 32, zander: 22, perch: -10, chub_asp: -20, universal: 18 },
    vibration: 'высокая',
    flowStability: 'средняя',
    retrieve: 'Тяжёлая равномерка в толще или плавная ступенька с широкой паузой.',
    coldBonus: 16,
    warmBonus: 2,
  },
  {
    id: 'twister-active',
    name: 'Твистер 7–11 см (длинный хвост)',
    family: 'silicone',
    sizeLabel: '7–11 см (3–4.3")',
    depthMinM: 1.2,
    depthMaxM: 12.0,
    sweetDepthMinM: 2.0,
    sweetDepthMaxM: 9.0,
    baseWeightG: [6, 30],
    dynamicWeight: true,
    weightScale: 0.92,
    bestFlows: ['still', 'mild', 'strong'],
    bestClarities: ['moderate', 'murky'],
    predatorAffinity: { pike: 20, zander: 24, perch: 22, chub_asp: 0, universal: 22 },
    vibration: 'высокая',
    flowStability: 'высокая',
    retrieve: 'Классическая ступенька или волочение с короткими подёргиваниями.',
    coldBonus: 8,
    warmBonus: 6,
  },
  {
    id: 'creature-craw',
    name: 'Силиконовый рак / креатура 6–9 см',
    family: 'silicone',
    sizeLabel: '6–9 см (2.4–3.5")',
    depthMinM: 1.8,
    depthMaxM: 12.5,
    sweetDepthMinM: 2.5,
    sweetDepthMaxM: 9.0,
    baseWeightG: [6, 26],
    dynamicWeight: true,
    weightScale: 0.95,
    bestFlows: ['still', 'mild', 'strong'],
    bestClarities: ['clear', 'moderate'],
    predatorAffinity: { pike: 10, zander: 24, perch: 24, chub_asp: -4, universal: 18 },
    vibration: 'низкая',
    flowStability: 'высокая',
    retrieve: 'Волочение по камням/ракушке и паузы 3–5 с (игра клешнями на течении).',
    coldBonus: 14,
    warmBonus: 2,
  },
  {
    id: 'mandula-foam',
    name: 'Мандула / поролонка (узкое тело)',
    family: 'silicone',
    sizeLabel: '8–11 см',
    depthMinM: 3.0,
    depthMaxM: 16.0,
    sweetDepthMinM: 4.5,
    sweetDepthMaxM: 13.0,
    baseWeightG: [14, 48],
    dynamicWeight: true,
    weightScale: 1.18,
    bestFlows: ['mild', 'strong'],
    bestClarities: ['moderate', 'murky'],
    predatorAffinity: { pike: 20, zander: 34, perch: -4, chub_asp: -14, universal: 20 },
    vibration: 'низкая',
    flowStability: 'высокая',
    retrieve: 'Агрессивная ступенька с минимальным весом, чтобы приманка стояла вертикально у дна.',
    coldBonus: 20,
    warmBonus: 0,
  },
];

function computeTargetJigWeight(depthM: number, flow: LureFlow, scale = 1): [number, number] {
  const factor = flow === 'still' ? 1.55 : flow === 'mild' ? 2.4 : 3.55;
  const base = Math.max(2, depthM * factor * scale);
  const low = Math.max(2, Math.round((base * 0.8) / 2) * 2 || Math.round(base * 0.8));
  const high = Math.max(low + 2, Math.round((base * 1.25) / 2) * 2);
  return [Math.min(52, low), Math.min(60, high)];
}

function getColorRecommendations(
  clarity: LureClarity,
  depthM: number
): { title: string; description: string; tones: LureColorTone[] } {
  if (clarity === 'murky') {
    return {
      title: 'Кислотные и контрастные силуэты',
      description: 'В мутной воде рыба опирается на контраст и боковую линию — нужны яркие и тёмные тона.',
      tones: [
        { id: 'firetiger', label: 'Firetiger', hex: '#84cc16', accentHex: '#f97316', note: 'Яркий хит' },
        { id: 'chartreuse', label: 'Кислота', hex: '#bef264', accentHex: '#16a34a', note: 'Для мути' },
        { id: 'black-contrast', label: 'Чёрный', hex: '#1e293b', accentHex: '#facc15', note: 'Чёткий силуэт' },
      ],
    };
  }

  if (clarity === 'clear' && depthM <= 4.5) {
    return {
      title: 'Натуральные и полупрозрачные',
      description: 'В прозрачной воде на мели яркие цвета часто настораживают — лучше естественный блеск малька.',
      tones: [
        { id: 'silver', label: 'Серебро', hex: '#cbd5e1', accentHex: '#38bdf8', note: 'Блик малька' },
        { id: 'natural-perch', label: 'Натурал', hex: '#64748b', accentHex: '#10b981', note: 'Под плотву' },
        { id: 'translucent', label: 'Прозрачный', hex: '#e0f2fe', accentHex: '#94a3b8', note: 'Осторожной' },
      ],
    };
  }

  if (clarity === 'clear' && depthM > 4.5) {
    return {
      title: 'Натуральные с UV и перламутром',
      description: 'На глубине > 4.5 м красный спектр гаснет — выбирайте перламутр, синий, фиолет и UV-акцент.',
      tones: [
        { id: 'uv-pearl', label: 'Перламутр UV', hex: '#e2e8f0', accentHex: '#8b5cf6', note: 'У дна' },
        { id: 'motor-oil', label: 'Маш. масло', hex: '#713f12', accentHex: '#22c55e', note: 'По судаку' },
        { id: 'blue-silver', label: 'Синее серебро', hex: '#3b82f6', accentHex: '#cbd5e1', note: 'В толще' },
      ],
    };
  }

  if (depthM >= 6.5) {
    return {
      title: 'Контраст, UV и маш. масло',
      description: 'Сочетание средней прозрачности и большой глубины требует видимых UV-спинок и флуо-хвостов.',
      tones: [
        { id: 'motor-oil', label: 'Маш. масло', hex: '#713f12', accentHex: '#84cc16', note: 'Для ямы' },
        { id: 'violet-uv', label: 'Фиолет UV', hex: '#6d28d9', accentHex: '#ec4899', note: 'На глубине' },
        { id: 'chartreuse-gold', label: 'Золото / лимон', hex: '#eab308', accentHex: '#a3e635', note: 'В пасмурную' },
      ],
    };
  }

  return {
    title: 'Универсальный баланс и акценты',
    description: 'В воде средней прозрачности одинаково хорошо работают золото, серебро и контрастные вставки.',
    tones: [
      { id: 'gold-perch', label: 'Золото', hex: '#f59e0b', accentHex: '#475569', note: 'Блик солнца' },
      { id: 'motor-oil', label: 'Маш. масло', hex: '#713f12', accentHex: '#22c55e', note: 'Универсал' },
      { id: 'chartreuse-tail', label: 'Хвост флуо', hex: '#94a3b8', accentHex: '#84cc16', note: 'Точка атаки' },
    ],
  };
}

function getWaterZoneLabel(depthM: number): string {
  if (depthM <= 2.2) return 'Мелководье / трава';
  if (depthM <= 5.0) return 'Средние бровки';
  if (depthM <= 8.5) return 'Глубокие свалы';
  return 'Русловые ямы';
}

export function mapSpeciesToLurePredator(species?: FishSpecies | null): LurePredator {
  if (!species) return 'universal';
  const id = species.id.toLowerCase();
  if (id.includes('pike') || id.includes('щук')) return 'pike';
  if (id.includes('zander') || id.includes('bersh') || id.includes('судак') || id.includes('берш')) return 'zander';
  if (id.includes('perch') || id.includes('окун')) return 'perch';
  if (id.includes('chub') || id.includes('asp') || id.includes('ide') || id.includes('голав') || id.includes('жерех') || id.includes('язь')) {
    return 'chub_asp';
  }
  return 'universal';
}

export function inferLureAdvisorDefaults(params: {
  waterBody: WaterBody | null;
  species?: FishSpecies | null;
  month?: number;
}): LureAdvisorInputs {
  const { waterBody, species = null, month = new Date().getMonth() + 1 } = params;
  const clarity: LureClarity = waterBody?.water_clarity ?? 'moderate';

  const rawDepth =
    waterBody?.avg_depth_m ??
    (species ? (species.depth_range_m[0] + species.depth_range_m[1]) / 2 : 3.5);
  const depthM = Math.max(0.8, Math.min(14, Math.round(rawDepth * 2) / 2));

  let flow: LureFlow = 'still';
  if (waterBody?.type === 'river') {
    const nm = `${waterBody.name} ${waterBody.display_label}`.toLowerCase();
    flow = /ока|волг|дон|кам|иртыш|обь|енисей|москва|нара/.test(nm) ? 'strong' : 'mild';
  } else if (waterBody?.type === 'reservoir') {
    flow = 'mild';
  }

  return {
    clarity,
    depthM,
    flow,
    predator: mapSpeciesToLurePredator(species),
    familyFilter: 'all',
    month,
  };
}

export function recommendLuresByConditions(inputs: LureAdvisorInputs): LureAdvisorResult {
  const depthM = Math.max(0.5, Math.min(16, inputs.depthM));
  const isCold = [11, 12, 1, 2, 3, 4].includes(inputs.month);
  const isWarm = [6, 7, 8].includes(inputs.month);
  const palette = getColorRecommendations(inputs.clarity, depthM);

  const scoredAll: LureAdvisorItem[] = LURE_CATALOG.map((spec) => {
    let score = 34;
    const reasons: string[] = [];

    // Depth compatibility with gentle centering inside sweet spot for crisp differentiation
    const sweetMid = (spec.sweetDepthMinM + spec.sweetDepthMaxM) / 2;
    const sweetHalfSpan = Math.max(0.5, (spec.sweetDepthMaxM - spec.sweetDepthMinM) / 2);
    if (depthM >= spec.sweetDepthMinM && depthM <= spec.sweetDepthMaxM) {
      const centerBonus = Math.round((1 - Math.abs(depthM - sweetMid) / sweetHalfSpan) * 4);
      score += 15 + centerBonus;
      reasons.push(`идеальный горизонт (${spec.depthMinM}–${spec.depthMaxM} м)`);
    } else if (depthM >= spec.depthMinM && depthM <= spec.depthMaxM) {
      score += 9;
      reasons.push(`дотягивается до ${depthM.toFixed(1)} м`);
    } else {
      const dist = depthM < spec.depthMinM ? spec.depthMinM - depthM : depthM - spec.depthMaxM;
      score -= Math.min(36, Math.round(dist * 10));
      if (depthM > spec.depthMaxM) {
        reasons.push(`мелководнее цели (${spec.depthMaxM} м)`);
      }
    }

    // Flow compatibility
    if (spec.bestFlows.includes(inputs.flow)) {
      score += 11;
      reasons.push(
        inputs.flow === 'strong'
          ? 'держит сильную струю'
          : inputs.flow === 'mild'
            ? 'стабильна на слабом течении'
            : 'для спокойной воды'
      );
    } else if (spec.avoidFlows?.includes(inputs.flow)) {
      score -= 22;
      reasons.push('сбивается на течении');
    } else {
      score -= 6;
    }

    // Clarity compatibility
    if (spec.bestClarities.includes(inputs.clarity)) {
      score += 9;
      reasons.push(
        inputs.clarity === 'murky'
          ? 'заметная вибрация для мути'
          : inputs.clarity === 'clear'
            ? 'деликатная для прозрачной воды'
            : 'под среднюю прозрачность'
      );
    } else {
      score -= 8;
    }

    // Extra murky boost for loud vibration lures; extra clear boost for finesse
    if (inputs.clarity === 'murky' && spec.vibration === 'высокая') {
      score += 6;
    } else if (inputs.clarity === 'clear' && spec.vibration === 'низкая') {
      score += 5;
    }

    // Extra strong-flow hydrodynamic bonus for slender/high-stability lures
    if (inputs.flow === 'strong' && spec.flowStability === 'высокая') {
      score += 4;
    }

    // Target predator affinity (scaled to keep overall scores well-spread in 15..96)
    const rawAffinity = spec.predatorAffinity[inputs.predator];
    score += Math.round(rawAffinity * 0.56);
    if (inputs.predator !== 'universal' && rawAffinity >= 22) {
      reasons.push(`фаворит на «${LURE_PREDATOR_META[inputs.predator].label.toLowerCase()}»`);
    }

    // Seasonal adjustment
    if (isCold) score += Math.round(spec.coldBonus * 0.35);
    if (isWarm) score += Math.round(spec.warmBonus * 0.35);

    const dynamicRange = spec.dynamicWeight
      ? computeTargetJigWeight(depthM, inputs.flow, spec.weightScale)
      : spec.baseWeightG;

    const clampedScore = Math.max(12, Math.min(96, Math.round(score)));

    return {
      id: spec.id,
      name: spec.name,
      family: spec.family,
      score: clampedScore,
      sizeLabel: spec.sizeLabel,
      weightRangeG: dynamicRange,
      weightLabel: `${dynamicRange[0]}–${dynamicRange[1]} г`,
      depthRangeLabel: `${spec.sweetDepthMinM.toFixed(1)}–${spec.sweetDepthMaxM.toFixed(1)} м`,
      retrieve: spec.retrieve,
      reasons: reasons.slice(0, 3),
      vibrationLevel: spec.vibration,
      flowStability: spec.flowStability,
      colorTones: palette.tones,
    };
  }).sort((a, b) => b.score - a.score);

  const familyOrder: LureFamily[] = ['wobbler', 'spoon_spinner', 'silicone'];
  const familyScores: LureFamilyScore[] = familyOrder.map((fam) => {
    const items = scoredAll.filter((it) => it.family === fam);
    const best = items[0];
    const second = items[1] ?? best;
    const avgTop2 = Math.round((best.score * 0.65 + second.score * 0.35));
    return {
      family: fam,
      label: LURE_FAMILY_META[fam].label,
      shortLabel: LURE_FAMILY_META[fam].shortLabel,
      score: avgTop2,
      fill: LURE_FAMILY_META[fam].fill,
      bestLureName: best.name,
    };
  }).sort((a, b) => b.score - a.score);

  const recommendations =
    inputs.familyFilter === 'all'
      ? scoredAll.slice(0, 5)
      : scoredAll.filter((it) => it.family === inputs.familyFilter).slice(0, 4);

  const overallJig = computeTargetJigWeight(depthM, inputs.flow, 1);
  const targetWeightLabel = `${overallJig[0]}–${overallJig[1]} г`;

  const tacticalTips: string[] = [];
  if (inputs.flow === 'strong') {
    tacticalTips.push(
      'На сильной струе делайте акцент на узкое тело (мандула, пилькер, кренк DR) — широкие приманки сносит к поверхности.'
    );
  }
  if (inputs.clarity === 'murky') {
    tacticalTips.push(
      'В мутной воде снижайте скорость проводки на 20–30% и выбирайте модели с активной вибрацией или шумовой камерой.'
    );
  } else if (inputs.clarity === 'clear') {
    tacticalTips.push(
      'В прозрачной воде ставьте более тонкий флюорокарбоновый поводок (где нет щуки) и не мельчите с паузами.'
    );
  }
  if (depthM >= 6.5) {
    tacticalTips.push(
      `Под глубину ${depthM.toFixed(1)} м держите джиговую огрузку ${targetWeightLabel} с касанием дна через 2–3 с.`
    );
  } else if (depthM <= 2.0) {
    tacticalTips.push(
      'На мели эффективнее облов «веером» поверхностниками, SR-минноу и лёгкими вертушками до травяной стенки.'
    );
  }

  return {
    topFamily: familyScores[0],
    familyScores,
    recommendations,
    allRankedCount: scoredAll.length,
    paletteTitle: palette.title,
    paletteDescription: palette.description,
    primaryColors: palette.tones,
    targetWeightLabel,
    waterZoneLabel: getWaterZoneLabel(depthM),
    tacticalTips: tacticalTips.slice(0, 2),
  };
}

export function buildLureAdvisorCopyText(
  inputs: LureAdvisorInputs,
  result: LureAdvisorResult,
  waterBodyName?: string
): string {
  const lines = [
    `Подбор приманок${waterBodyName ? ` — ${waterBodyName}` : ''}`,
    `Условия: глубина ${inputs.depthM.toFixed(1)} м · ${LURE_CLARITY_META[inputs.clarity].shortLabel.toLowerCase()} вода · ${LURE_FLOW_META[inputs.flow].label.toLowerCase()} · ${LURE_PREDATOR_META[inputs.predator].label}`,
    `Лучший класс: ${result.topFamily.label} (${result.topFamily.score}%) · Рабочий вес: ${result.targetWeightLabel}`,
    `Цвета: ${result.primaryColors.map((c) => c.label).join(', ')}`,
    'Топ приманок:',
    ...result.recommendations.slice(0, 3).map(
      (r, i) => `${i + 1}. ${r.name} (${r.score}%) — ${r.sizeLabel}, ${r.weightLabel}`
    ),
  ];
  return lines.join('\n');
}
