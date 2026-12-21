import { depthToWorldY, interpolateLayerAtDepth, type Thermocline3dGrid } from './thermocline3d';
import type { ThermoclineProfile } from './types';

export interface CastLineSpec {
  /** Compass bearing of cast line A -> B in degrees (0 = S->N, 90 = W->E, 45 = SW->NE, 135 = NW->SE). */
  azimuthDeg: number;
  /** Parallel shift perpendicular to cast line normalized to [-0.55, +0.55] of halfSpan. */
  offsetNorm: number;
}

export interface CastLineSample {
  distanceM: number;
  /** Normalized progress along A -> B (0..1). */
  t: number;
  x: number;
  z: number;
  depthM: number;
  yBed: number;
  slopeDeg: number;
  tempCAtBottom: number;
  oxygenAtBottom: number;
  isBreakEdge: boolean;
}

export interface CastLinePreset {
  id: string;
  label: string;
  spec: CastLineSpec;
}

export interface CastLineCrossSection {
  spec: CastLineSpec;
  startWorld: { x: number; z: number };
  endWorld: { x: number; z: number };
  /** Normal vector in XZ pointing away from the clipped/hidden side toward the kept solid side. */
  cutNormalXZ: { nx: number; nz: number };
  samples: CastLineSample[];
  lengthM: number;
  minDepthM: number;
  maxDepthM: number;
  avgDepthM: number;
  steepestSlopeDeg: number;
  breakEdgeCount: number;
  primaryBreakDistanceM: number | null;
  primaryBreakDepthM: number | null;
  recommendedJigLabel: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Bilinearly samples seabed depth at world coordinates (x, z) inside the grid footprint. */
export function sampleGridDepthBilinear(grid: Thermocline3dGrid, x: number, z: number): number {
  const { gridSize, halfSpan, depths, maxDepthM } = grid;
  const u = clamp(((x + halfSpan) / (halfSpan * 2)) * (gridSize - 1), 0, gridSize - 1);
  const v = clamp(((z + halfSpan) / (halfSpan * 2)) * (gridSize - 1), 0, gridSize - 1);

  const ix0 = Math.floor(u);
  const iz0 = Math.floor(v);
  const ix1 = Math.min(gridSize - 1, ix0 + 1);
  const iz1 = Math.min(gridSize - 1, iz0 + 1);
  const fx = u - ix0;
  const fz = v - iz0;

  const d00 = depths[iz0 * gridSize + ix0];
  const d10 = depths[iz0 * gridSize + ix1];
  const d01 = depths[iz1 * gridSize + ix0];
  const d11 = depths[iz1 * gridSize + ix1];

  const top = d00 + (d10 - d00) * fx;
  const bot = d01 + (d11 - d01) * fx;
  return clamp(top + (bot - top) * fz, 0.15, maxDepthM);
}

/**
 * Computes exact intersection chord A -> B of an oriented cast line with the square basin footprint.
 */
export function computeCastLineEndpoints(
  halfSpan: number,
  spec: CastLineSpec
): {
  startWorld: { x: number; z: number };
  endWorld: { x: number; z: number };
  cutNormalXZ: { nx: number; nz: number };
} {
  const rad = (spec.azimuthDeg * Math.PI) / 180;
  // Direction vector A -> B (0 deg = S->N means +X=0, -Z=1; 90 deg = W->E means +X=1, Z=0)
  const dx = Math.sin(rad);
  const dz = -Math.cos(rad);
  // Perpendicular normal vector
  const nx = Math.cos(rad);
  const nz = Math.sin(rad);

  const offset = clamp(spec.offsetNorm, -0.58, 0.58) * halfSpan;
  const px = nx * offset;
  const pz = nz * offset;

  // Clip ray P + s * D against [-bound, +bound] square
  const bound = halfSpan * 0.99;
  let sMin = -Infinity;
  let sMax = Infinity;

  if (Math.abs(dx) > 1e-6) {
    const sx1 = (-bound - px) / dx;
    const sx2 = (bound - px) / dx;
    sMin = Math.max(sMin, Math.min(sx1, sx2));
    sMax = Math.min(sMax, Math.max(sx1, sx2));
  }
  if (Math.abs(dz) > 1e-6) {
    const sz1 = (-bound - pz) / dz;
    const sz2 = (bound - pz) / dz;
    sMin = Math.max(sMin, Math.min(sz1, sz2));
    sMax = Math.min(sMax, Math.max(sz1, sz2));
  }

  if (!Number.isFinite(sMin) || !Number.isFinite(sMax) || sMax <= sMin) {
    return {
      startWorld: { x: -bound, z: 0 },
      endWorld: { x: bound, z: 0 },
      cutNormalXZ: { nx: 0, nz: -1 },
    };
  }

  return {
    startWorld: { x: px + dx * sMin, z: pz + dz * sMin },
    endWorld: { x: px + dx * sMax, z: pz + dz * sMax },
    cutNormalXZ: { nx, nz },
  };
}

/** Finds the optimal preset cast lines, including one passing directly through the deepest hole. */
export function getCastLinePresets(grid: Thermocline3dGrid): CastLinePreset[] {
  const { gridSize, halfSpan, depths } = grid;
  let maxD = -1;
  let maxX = 0;
  let maxZ = 0;
  for (let iz = 0; iz < gridSize; iz += 1) {
    for (let ix = 0; ix < gridSize; ix += 1) {
      const d = depths[iz * gridSize + ix];
      if (d > maxD) {
        maxD = d;
        maxX = -halfSpan + (ix / (gridSize - 1)) * halfSpan * 2;
        maxZ = -halfSpan + (iz / (gridSize - 1)) * halfSpan * 2;
      }
    }
  }

  // Offset perpendicular to 90° (W->E) is along +Z
  const pitOffsetNorm = round1(clamp((maxZ / halfSpan) * 10, -5, 5) / 10);
  // Keep pit preset aligned nicely at an angle that intersects max point
  const pitSpec: CastLineSpec =
    Math.abs(maxX) > Math.abs(maxZ) * 1.15
      ? { azimuthDeg: 0, offsetNorm: clamp(maxX / halfSpan, -0.5, 0.5) }
      : { azimuthDeg: 90, offsetNorm: pitOffsetNorm };

  return [
    { id: 'pit', label: 'Через яму', spec: pitSpec },
    { id: 'we', label: 'З → В', spec: { azimuthDeg: 90, offsetNorm: 0 } },
    { id: 'sn', label: 'Ю → С', spec: { azimuthDeg: 0, offsetNorm: 0 } },
    { id: 'diag', label: 'ЮЗ → СВ', spec: { azimuthDeg: 45, offsetNorm: 0 } },
  ];
}

function recommendedJigForDepth(maxDepthM: number): string {
  if (maxDepthM <= 2.5) return '4–8 г';
  if (maxDepthM <= 4.5) return '8–14 г';
  if (maxDepthM <= 7.5) return '12–20 г';
  if (maxDepthM <= 11) return '16–26 г';
  return '20–36 г';
}

/**
 * Slices the 3D bathymetric grid along cast line A -> B, returning world-space endpoints,
 * clipping plane normal, sampled bed profile, slope angles, and detected drop-offs («бровки»).
 */
export function computeCastLineCrossSection(
  grid: Thermocline3dGrid,
  spec: CastLineSpec,
  profile: ThermoclineProfile,
  sampleCount = 44
): CastLineCrossSection {
  const { startWorld, endWorld, cutNormalXZ } = computeCastLineEndpoints(grid.halfSpan, spec);

  const worldDx = endWorld.x - startWorld.x;
  const worldDz = endWorld.z - startWorld.z;
  const scaleX = grid.spanEW_m / (grid.halfSpan * 2);
  const scaleZ = grid.spanNS_m / (grid.halfSpan * 2);
  const realDx = worldDx * scaleX;
  const realDz = worldDz * scaleZ;
  const lengthM = Math.max(10, Math.round(Math.hypot(realDx, realDz)));

  const samples: CastLineSample[] = [];
  let minDepthM = Infinity;
  let maxDepthM = -Infinity;
  let sumDepthM = 0;

  for (let i = 0; i <= sampleCount; i += 1) {
    const t = i / sampleCount;
    const x = startWorld.x + worldDx * t;
    const z = startWorld.z + worldDz * t;
    const depthM = round1(sampleGridDepthBilinear(grid, x, z));
    const yBed = depthToWorldY(depthM, grid.maxDepthM, grid.waterHeight);
    const layer = interpolateLayerAtDepth(profile, depthM);

    minDepthM = Math.min(minDepthM, depthM);
    maxDepthM = Math.max(maxDepthM, depthM);
    sumDepthM += depthM;

    samples.push({
      distanceM: Math.round(t * lengthM),
      t,
      x,
      z,
      depthM,
      yBed,
      slopeDeg: 0,
      tempCAtBottom: layer.tempC,
      oxygenAtBottom: layer.oxygenMgL,
      isBreakEdge: false,
    });
  }

  // Compute local bed slope angles and detect sharpest break-edges («бровки»)
  let steepestSlopeDeg = 0;
  let steepestIdx = -1;
  let breakEdgeCount = 0;

  for (let i = 1; i < samples.length; i += 1) {
    const prev = samples[i - 1];
    const curr = samples[i];
    const dd = Math.abs(curr.depthM - prev.depthM);
    const ds = Math.max(1, curr.distanceM - prev.distanceM);
    // Use realistic visual aspect multiplier (rivers/lakes typically have slopes of 2-25°)
    const slopeDeg = round1((Math.atan2(dd, ds) * 180) / Math.PI);
    curr.slopeDeg = slopeDeg;
    if (slopeDeg > steepestSlopeDeg) {
      steepestSlopeDeg = slopeDeg;
      steepestIdx = i;
    }
  }

  // Adaptive break-edge threshold so both gentle reservoirs and steep quarries reveal useful drops
  const breakThreshold = Math.max(1.8, steepestSlopeDeg * 0.62);
  let lastBreakIdx = -99;
  for (let i = 1; i < samples.length - 1; i += 1) {
    const s = samples[i];
    if (s.slopeDeg >= breakThreshold && i - lastBreakIdx >= 3) {
      s.isBreakEdge = true;
      breakEdgeCount += 1;
      lastBreakIdx = i;
    }
  }

  const primaryBreak = steepestIdx > 0 && steepestSlopeDeg >= 1.2 ? samples[steepestIdx] : null;
  const avgDepthM = round1(sumDepthM / samples.length);

  return {
    spec,
    startWorld,
    endWorld,
    cutNormalXZ,
    samples,
    lengthM,
    minDepthM: round1(Number.isFinite(minDepthM) ? minDepthM : 0.5),
    maxDepthM: round1(Number.isFinite(maxDepthM) ? maxDepthM : grid.maxDepthM),
    avgDepthM,
    steepestSlopeDeg,
    breakEdgeCount,
    primaryBreakDistanceM: primaryBreak ? primaryBreak.distanceM : null,
    primaryBreakDepthM: primaryBreak ? primaryBreak.depthM : null,
    recommendedJigLabel: recommendedJigForDepth(maxDepthM),
  };
}
