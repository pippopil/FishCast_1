import { buildThermocline3dGrid } from './thermocline3d';
import type { BathymetryPoint, ThermoclineProfile, WaterBody } from './types';

export interface HypsographyBand {
  id: string;
  label: string;
  minDepthM: number;
  maxDepthM: number;
  areaPct: number;
  areaHa: number;
  measuredCount: number;
  colorHex: string;
}

export interface HypsographyCurvePoint {
  depthM: number;
  depthLabel: string;
  /** Percentage of total basin surface area with depth >= depthM (100% at 0 m -> 0% at max depth). */
  cumulativeAreaPct: number;
  cumulativeAreaHa: number;
}

export interface HypsographyAnalysis {
  bands: HypsographyBand[];
  curve: HypsographyCurvePoint[];
  totalAreaHa: number;
  maxDepthM: number;
  meanDepthM: number;
  volumeMlnM3: number;
  volumeLabelRu: string;
  /** Limnological shape ratio: meanDepth / maxDepth (low = broad flats, high = steep U-shaped bowl). */
  depthRatio: number;
  basinShapeLabel: string;
  basinShapeNote: string;
  thermoclineSubmergedAreaPct: number | null;
  hasMeasuredPoints: boolean;
  measuredPointsUsed: number;
}

const BAND_COLORS = [
  '#38BDF8', // shallowest light sky
  '#0EA5E9',
  '#0D9488',
  '#0284C7',
  '#1D4ED8',
  '#3730A3',
  '#312E81', // deepest indigo
];

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function formatDepthTick(d: number): string {
  const hasFrac = Math.abs(d - Math.round(d)) >= 0.05;
  return `${d.toFixed(hasFrac ? 1 : 0).replace('.', ',')} м`;
}

function chooseBandStepM(maxDepthM: number): number {
  if (maxDepthM <= 3.5) return 0.5;
  if (maxDepthM <= 7.5) return 1.0;
  if (maxDepthM <= 16) return 2.0;
  if (maxDepthM <= 28) return 4.0;
  return 5.0;
}

/**
 * Computes area distribution by depth bands and cumulative hypsographic curve
 * directly from the interpolated bathymetric grid (IDW over measured points or basin fallback).
 */
export function buildHypsographicCurve(params: {
  waterBody: WaterBody;
  depthPoints: BathymetryPoint[];
  profile: ThermoclineProfile;
  gridSize?: number;
}): HypsographyAnalysis {
  const { waterBody, depthPoints, profile, gridSize = 32 } = params;
  const grid = buildThermocline3dGrid({
    waterBody,
    depthPoints,
    profile,
    gridSize,
  });

  const { depths, maxDepthM, hasMeasuredPoints } = grid;
  const totalCells = Math.max(1, depths.length);
  const totalAreaHa = Math.max(0.5, Number.isFinite(waterBody.area_ha) && waterBody.area_ha > 0 ? waterBody.area_ha : 12);

  // Use measured sounding count inside each band so user immediately sees real data density
  const validDepths = depthPoints
    .map((p) => p.depth_m)
    .filter((d) => Number.isFinite(d) && d > 0);

  // 1. Build clean depth bands covering 0 -> maxDepthM
  const step = chooseBandStepM(maxDepthM);
  const bands: HypsographyBand[] = [];
  let cursor = 0;
  let bandIdx = 0;
  while (cursor < maxDepthM - 0.05 && bandIdx < 8) {
    const rawNext = cursor + step;
    const isLast = rawNext >= maxDepthM - 0.05 || bandIdx === 7;
    const next = isLast ? maxDepthM : rawNext;

    let cellCount = 0;
    for (let i = 0; i < totalCells; i += 1) {
      const d = depths[i];
      const inBand = isLast ? d >= cursor && d <= next + 0.05 : d >= cursor && d < next;
      if (inBand) cellCount += 1;
    }

    const measuredCount = validDepths.filter((d) =>
      isLast ? d >= cursor && d <= next + 0.05 : d >= cursor && d < next
    ).length;

    const areaPct = round1((cellCount / totalCells) * 100);
    const colorHex = BAND_COLORS[Math.min(BAND_COLORS.length - 1, bandIdx)];

    bands.push({
      id: `band-${bandIdx}`,
      label: `${formatDepthTick(cursor)}–${formatDepthTick(next)}`,
      minDepthM: round1(cursor),
      maxDepthM: round1(next),
      areaPct,
      areaHa: round2((totalAreaHa * areaPct) / 100),
      measuredCount,
      colorHex,
    });

    cursor = next;
    bandIdx += 1;
  }

  // Normalize rounding drift so band shares sum neatly to 100%
  if (bands.length > 0) {
    const sumPct = bands.reduce((acc, b) => acc + b.areaPct, 0);
    const diff = round1(100 - sumPct);
    if (Math.abs(diff) > 0 && Math.abs(diff) <= 1.2) {
      const largest = bands.reduce((best, b) => (b.areaPct > best.areaPct ? b : best), bands[0]);
      largest.areaPct = round1(Math.max(0, largest.areaPct + diff));
      largest.areaHa = round2((totalAreaHa * largest.areaPct) / 100);
    }
  }

  // 2. Build cumulative hypsographic curve (100% at surface -> 0% at max depth)
  const curveSteps = 22;
  const curve: HypsographyCurvePoint[] = [];
  for (let i = 0; i <= curveSteps; i += 1) {
    const d = round2((i / curveSteps) * maxDepthM);
    let deeperCount = 0;
    for (let j = 0; j < totalCells; j += 1) {
      if (depths[j] >= d - 0.001) deeperCount += 1;
    }
    const pct = i === 0 ? 100 : i === curveSteps ? 0 : round1((deeperCount / totalCells) * 100);
    curve.push({
      depthM: d,
      depthLabel: formatDepthTick(d),
      cumulativeAreaPct: pct,
      cumulativeAreaHa: round2((totalAreaHa * pct) / 100),
    });
  }

  // 3. Integrated limnological volume & mean depth
  let sumDepth = 0;
  for (let i = 0; i < totalCells; i += 1) {
    sumDepth += depths[i];
  }
  const meanDepthM = round2(sumDepth / totalCells);
  // 1 ha * 1 m = 10,000 m³ = 0.01 mln m³
  const volumeMlnM3 = round2(totalAreaHa * meanDepthM * 0.01);
  const volumeLabelRu =
    volumeMlnM3 >= 1
      ? `${volumeMlnM3.toFixed(1).replace('.', ',')} млн м³`
      : `${Math.round(volumeMlnM3 * 1000)} тыс. м³`;

  const depthRatio = round2(meanDepthM / Math.max(0.5, maxDepthM));
  let basinShapeLabel = 'Чашеобразный рельеф';
  let basinShapeNote =
    'Сбалансированное сочетание мелководных поливов, выраженных бровок и глубокой центральной зоны.';
  if (depthRatio < 0.34) {
    basinShapeLabel = 'Широкие отмели + яма';
    basinShapeNote =
      'Большая часть площади приходится на мелководья — хищник и лещ концентрируются на редких локальных свалах и в русловой канаве.';
  } else if (depthRatio > 0.5) {
    basinShapeLabel = 'Крутые свалы (U-чаша)';
    basinShapeNote =
      'Узкая прибрежная кромка быстро уходит на глубину — эффективны джиг, раттлины и облов вертикальных бровок рядом с берегом.';
  }

  // 4. Share of basin bed lying below thermocline (crucial for summer oxygen planning)
  let thermoclineSubmergedAreaPct: number | null = null;
  if (profile.thermocline_depth_m !== null && profile.status === 'stratified') {
    let belowCount = 0;
    for (let i = 0; i < totalCells; i += 1) {
      if (depths[i] >= profile.thermocline_depth_m) belowCount += 1;
    }
    thermoclineSubmergedAreaPct = round1((belowCount / totalCells) * 100);
  }

  return {
    bands,
    curve,
    totalAreaHa: round1(totalAreaHa),
    maxDepthM: round1(maxDepthM),
    meanDepthM: round1(meanDepthM),
    volumeMlnM3,
    volumeLabelRu,
    depthRatio,
    basinShapeLabel,
    basinShapeNote,
    thermoclineSubmergedAreaPct,
    hasMeasuredPoints,
    measuredPointsUsed: validDepths.length,
  };
}
