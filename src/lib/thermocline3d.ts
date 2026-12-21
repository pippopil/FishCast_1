import type {
  BathymetryPoint,
  ThermoclineLayerPoint,
  ThermoclineProfile,
  WaterBody,
} from './types';

export interface Thermocline3dSounding {
  id: string;
  x: number;
  z: number;
  depthM: number;
  y: number;
  tempC: number;
  oxygenMgL: number;
  zone: ThermoclineLayerPoint['zone'];
  isMeasured: boolean;
}

export interface Thermocline3dGrid {
  gridSize: number;
  halfSpan: number;
  waterHeight: number;
  maxDepthM: number;
  minTempC: number;
  maxTempC: number;
  /** Row-major array of depth values in meters (0..maxDepthM), length gridSize * gridSize. */
  depths: Float32Array;
  spanEW_m: number;
  spanNS_m: number;
  soundings: Thermocline3dSounding[];
  hasMeasuredPoints: boolean;
}

export interface DepthSlicePreset {
  id: string;
  label: string;
  depthM: number | null; // null = show full water column overview
  kind: 'all' | 'surface' | 'thermocline' | 'target' | 'bottom' | 'mid';
}

export interface InterpolatedLayerSample {
  depthM: number;
  depthLabel: string;
  tempC: number;
  oxygenMgL: number;
  gradientCPerM: number;
  zone: ThermoclineLayerPoint['zone'];
  zoneLabel: string;
  measuredPointsNear: number;
}

export interface RgbColor {
  r: number; // 0..1
  g: number; // 0..1
  b: number; // 0..1
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export function formatDepthRu(depthM: number): string {
  return `${round1(depthM).toFixed(1).replace('.', ',')} м`;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function depthToWorldY(depthM: number, maxDepthM: number, waterHeight: number): number {
  const safeMax = Math.max(0.5, maxDepthM);
  const ratio = clamp(depthM / safeMax, 0, 1);
  return waterHeight * 0.5 - ratio * waterHeight;
}

export function interpolateLayerAtDepth(
  profile: ThermoclineProfile,
  depthM: number,
  rawDepths?: number[]
): InterpolatedLayerSample {
  const layers = profile.layers;
  const clampedDepth = round1(clamp(depthM, 0, profile.max_depth_m));

  if (layers.length === 0) {
    return {
      depthM: clampedDepth,
      depthLabel: formatDepthRu(clampedDepth),
      tempC: profile.surface_temp_c,
      oxygenMgL: 9.0,
      gradientCPerM: 0,
      zone: 'mixed',
      zoneLabel: 'Перемешанный слой',
      measuredPointsNear: 0,
    };
  }

  let lo = layers[0];
  let hi = layers[layers.length - 1];
  for (let i = 0; i < layers.length - 1; i += 1) {
    if (clampedDepth >= layers[i].depth_m && clampedDepth <= layers[i + 1].depth_m) {
      lo = layers[i];
      hi = layers[i + 1];
      break;
    }
  }
  if (clampedDepth <= layers[0].depth_m) {
    lo = layers[0];
    hi = layers[0];
  } else if (clampedDepth >= layers[layers.length - 1].depth_m) {
    lo = layers[layers.length - 1];
    hi = layers[layers.length - 1];
  }

  const span = hi.depth_m - lo.depth_m;
  const t = span > 0.0001 ? clamp((clampedDepth - lo.depth_m) / span, 0, 1) : 0;

  const tempC = round1(lo.temp_c + (hi.temp_c - lo.temp_c) * t);
  const oxygenMgL = round1(lo.oxygen_mg_l + (hi.oxygen_mg_l - lo.oxygen_mg_l) * t);
  const gradientCPerM = round1(lo.gradient_c_per_m + (hi.gradient_c_per_m - lo.gradient_c_per_m) * t);

  let zone: ThermoclineLayerPoint['zone'] = t < 0.5 ? lo.zone : hi.zone;
  let zoneLabel = t < 0.5 ? lo.zone_label : hi.zone_label;
  if (profile.thermocline_top_m !== null && profile.thermocline_bottom_m !== null) {
    if (clampedDepth < profile.thermocline_top_m) {
      zone = 'epilimnion';
      zoneLabel =
        profile.status === 'winter_inverse'
          ? 'Подлёдный верхний слой'
          : 'Эпилимнион (над термоклином)';
    } else if (clampedDepth <= profile.thermocline_bottom_m) {
      zone = 'thermocline';
      zoneLabel =
        profile.status === 'winter_inverse'
          ? 'Переходный слой (инверсия)'
          : 'Термоклин (скачок T°)';
    } else {
      zone = 'hypolimnion';
      zoneLabel =
        profile.status === 'winter_inverse'
          ? 'Тёплый придонный слой'
          : 'Гиполимнион (под термоклином)';
    }
  }

  const measuredPointsNear = rawDepths
    ? rawDepths.filter((d) => Math.abs(d - clampedDepth) <= 0.45).length
    : t < 0.5
      ? lo.measured_points_near
      : hi.measured_points_near;

  return {
    depthM: clampedDepth,
    depthLabel: formatDepthRu(clampedDepth),
    tempC,
    oxygenMgL,
    gradientCPerM,
    zone,
    zoneLabel,
    measuredPointsNear,
  };
}

/** Scientific thermal color ramp: deep cold cobalt -> cyan -> teal-lime -> amber -> warm coral-orange. */
const TEMP_STOPS: Array<{ t: number; rgb: RgbColor }> = [
  { t: 0.0, rgb: { r: 0.11, g: 0.30, b: 0.85 } }, // #1C4ED8 deep cold
  { t: 0.25, rgb: { r: 0.02, g: 0.65, b: 0.85 } }, // #06A6D9 cool cyan
  { t: 0.5, rgb: { r: 0.08, g: 0.72, b: 0.55 } }, // #14B88C emerald-teal
  { t: 0.74, rgb: { r: 0.96, g: 0.62, b: 0.05 } }, // #F59E0B amber transition
  { t: 1.0, rgb: { r: 0.92, g: 0.35, b: 0.05 } }, // #EA580C warm surface
];

export function temperatureToRgb(tempC: number, minTempC: number, maxTempC: number): RgbColor {
  const span = Math.max(0.1, maxTempC - minTempC);
  const norm = clamp((tempC - minTempC) / span, 0, 1);

  for (let i = 0; i < TEMP_STOPS.length - 1; i += 1) {
    const a = TEMP_STOPS[i];
    const b = TEMP_STOPS[i + 1];
    if (norm >= a.t && norm <= b.t) {
      const local = (norm - a.t) / Math.max(0.0001, b.t - a.t);
      return {
        r: a.rgb.r + (b.rgb.r - a.rgb.r) * local,
        g: a.rgb.g + (b.rgb.g - a.rgb.g) * local,
        b: a.rgb.b + (b.rgb.b - a.rgb.b) * local,
      };
    }
  }
  return TEMP_STOPS[TEMP_STOPS.length - 1].rgb;
}

export function temperatureToHex(tempC: number, minTempC: number, maxTempC: number): string {
  const { r, g, b } = temperatureToRgb(tempC, minTempC, maxTempC);
  const toByte = (v: number) =>
    Math.round(clamp(v, 0, 1) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

export function getTemperatureScaleBounds(profile: ThermoclineProfile): {
  minTempC: number;
  maxTempC: number;
} {
  const vals = profile.layers.map((l) => l.temp_c);
  if (vals.length === 0) {
    return { minTempC: 0, maxTempC: 24 };
  }
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  // Keep a minimum 5°C visual scale so uniform/mixing columns honestly look blue/cool rather than noisy rainbow
  if (rawMax - rawMin < 4.5) {
    const center = (rawMin + rawMax) * 0.5;
    if (center <= 6) return { minTempC: 0, maxTempC: 10 };
    if (center <= 14) return { minTempC: 4, maxTempC: 18 };
    return { minTempC: Math.max(0, center - 8), maxTempC: center + 4 };
  }
  return {
    minTempC: Math.floor(rawMin * 2) / 2,
    maxTempC: Math.ceil(rawMax * 2) / 2,
  };
}

export function buildDepthSlicePresets(
  profile: ThermoclineProfile,
  targetBand?: [number, number]
): DepthSlicePreset[] {
  const presets: DepthSlicePreset[] = [
    { id: 'all', label: 'Все слои', depthM: null, kind: 'all' },
    { id: 'surface', label: '0 м', depthM: 0, kind: 'surface' },
  ];

  if (profile.thermocline_depth_m !== null) {
    presets.push({
      id: 'thermocline',
      label: `Термоклин ${formatDepthRu(profile.thermocline_depth_m)}`,
      depthM: round1(profile.thermocline_depth_m),
      kind: 'thermocline',
    });
  } else {
    const midDepth = round1(profile.max_depth_m * 0.5);
    presets.push({
      id: 'mid',
      label: `Середина ${formatDepthRu(midDepth)}`,
      depthM: midDepth,
      kind: 'mid',
    });
  }

  if (targetBand) {
    const tMid = round1(clamp((targetBand[0] + targetBand[1]) * 0.5, 0.2, profile.max_depth_m));
    const tooClose = presets.some((p) => p.depthM !== null && Math.abs(p.depthM - tMid) < 0.7);
    if (!tooClose) {
      presets.push({
        id: 'target',
        label: `Цель ${formatDepthRu(tMid)}`,
        depthM: tMid,
        kind: 'target',
      });
    }
  }

  presets.push({
    id: 'bottom',
    label: `Дно ${formatDepthRu(profile.max_depth_m)}`,
    depthM: round1(profile.max_depth_m),
    kind: 'bottom',
  });

  return presets;
}

export function buildThermocline3dGrid(params: {
  waterBody: WaterBody;
  depthPoints: BathymetryPoint[];
  profile: ThermoclineProfile;
  gridSize?: number;
  halfSpan?: number;
  waterHeight?: number;
  tempScaleOverride?: { minTempC: number; maxTempC: number } | null;
}): Thermocline3dGrid {
  const {
    waterBody,
    depthPoints,
    profile,
    gridSize = 26,
    halfSpan = 4.2,
    waterHeight = 3.2,
    tempScaleOverride = null,
  } = params;

  const maxDepthM = Math.max(1.5, profile.max_depth_m);
  const { minTempC, maxTempC } = tempScaleOverride ?? getTemperatureScaleBounds(profile);
  const validPts = depthPoints.filter(
    (p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Number.isFinite(p.depth_m) && p.depth_m > 0
  );
  const rawDepths = validPts.map((p) => p.depth_m);

  const depths = new Float32Array(gridSize * gridSize);
  const soundings: Thermocline3dSounding[] = [];
  let spanEW_m = 400;
  let spanNS_m = 300;
  const seed = hashSeed(waterBody.id);

  if (validPts.length >= 2) {
    const lats = validPts.map((p) => p.lat);
    const lngs = validPts.map((p) => p.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const midLat = (minLat + maxLat) * 0.5;
    const midLng = (minLng + maxLng) * 0.5;

    const rawSpanEW = haversineMeters(midLat, minLng, midLat, maxLng);
    const rawSpanNS = haversineMeters(minLat, midLng, maxLat, midLng);
    spanEW_m = Math.max(60, Math.round(rawSpanEW * 1.25));
    spanNS_m = Math.max(60, Math.round(rawSpanNS * 1.25));

    const latPad = Math.max(0.0005, (maxLat - minLat) * 0.22);
    const lngPad = Math.max(0.0007, (maxLng - minLng) * 0.22);
    const extMinLat = minLat - latPad;
    const extMaxLat = maxLat + latPad;
    const extMinLng = minLng - lngPad;
    const extMaxLng = maxLng + lngPad;
    const latRange = Math.max(0.0008, extMaxLat - extMinLat);
    const lngRange = Math.max(0.001, extMaxLng - extMinLng);

    const projected = validPts.map((p) => {
      const nx = (p.lng - extMinLng) / lngRange; // 0..1 west->east
      const nz = 1 - (p.lat - extMinLat) / latRange; // 0..1 north->south
      return {
        point: p,
        x: (nx - 0.5) * halfSpan * 2,
        z: (nz - 0.5) * halfSpan * 2,
        depthM: clamp(p.depth_m, 0.25, maxDepthM),
      };
    });

    const shallowRim = Math.min(0.85, maxDepthM * 0.12);

    for (let iz = 0; iz < gridSize; iz += 1) {
      const vz = (iz / (gridSize - 1) - 0.5) * 2; // -1..1
      const z = vz * halfSpan;
      for (let ix = 0; ix < gridSize; ix += 1) {
        const vx = (ix / (gridSize - 1) - 0.5) * 2; // -1..1
        const x = vx * halfSpan;

        let num = 0;
        let den = 0;
        let nearestDist = Infinity;
        for (let k = 0; k < projected.length; k += 1) {
          const pp = projected[k];
          const dx = x - pp.x;
          const dz = z - pp.z;
          const d2 = dx * dx + dz * dz;
          const d = Math.sqrt(d2);
          if (d < nearestDist) nearestDist = d;
          const w = 1 / Math.pow(d2 + 0.55, 1.35);
          num += w * pp.depthM;
          den += w;
        }
        const idwDepth = den > 0 ? num / den : maxDepthM * 0.5;

        // Gentle rim softening near the edge so bathymetry slopes stay open in the 3D cutaway
        const edgeDist = Math.max(Math.abs(vx), Math.abs(vz));
        const bankFade = edgeDist > 0.85 ? clamp((edgeDist - 0.85) / 0.15, 0, 1) : 0;
        const farFade = clamp((nearestDist - 2.4) / 4.5, 0, 0.25);
        const dropFactor = 1 - Math.max(bankFade * 0.28, farFade * 0.22);
        const dVal = clamp(shallowRim + (idwDepth - shallowRim) * dropFactor, 0.25, maxDepthM);

        depths[iz * gridSize + ix] = dVal;
      }
    }

    for (const pp of projected) {
      const sample = interpolateLayerAtDepth(profile, pp.depthM, rawDepths);
      soundings.push({
        id: pp.point.id,
        x: pp.x,
        z: pp.z,
        depthM: pp.depthM,
        y: depthToWorldY(pp.depthM, maxDepthM, waterHeight),
        tempC: sample.tempC,
        oxygenMgL: sample.oxygenMgL,
        zone: sample.zone,
        isMeasured: true,
      });
    }
  } else {
    // Parametric bathymetric basin tailored to water body type
    spanEW_m = waterBody.area_ha > 0 ? Math.round(Math.sqrt(waterBody.area_ha * 10000) * 1.15) : 320;
    spanNS_m = Math.max(120, Math.round(spanEW_m * 0.75));
    const offsetX = (seed - 0.5) * 1.2;
    const offsetZ = (Math.sin(seed * 17.3) * 0.5) * 1.0;

    for (let iz = 0; iz < gridSize; iz += 1) {
      const vz = (iz / (gridSize - 1) - 0.5) * 2;
      for (let ix = 0; ix < gridSize; ix += 1) {
        const vx = (ix / (gridSize - 1) - 0.5) * 2;
        let shape = 0;
        if (waterBody.type === 'river') {
          // Winding river thalweg running west->east
          const meander = Math.sin(vx * 2.2 + seed * 4) * 0.28;
          const dist = Math.abs(vz - meander);
          shape = clamp(1 - Math.pow(dist / 1.02, 1.85), 0.08, 1);
          shape *= 0.88 + 0.12 * Math.cos(vx * 2.8 + seed * 6);
        } else if (waterBody.type === 'quarry') {
          // Steep quarry shelf dropping into a deep central bowl
          const r = Math.hypot((vx - offsetX * 0.12) * 1.02, (vz - offsetZ * 0.12) * 1.08);
          shape = clamp(1 - Math.pow(clamp(r / 1.05, 0, 1), 2.8), 0.12, 1);
        } else {
          // Asymmetric reservoir / lake basin with deeper channel & broad feeding flat
          const dx = vx - offsetX * 0.18;
          const dz = vz - offsetZ * 0.18;
          const r = Math.hypot(dx * 0.96, dz * 1.05);
          const ridge = 0.08 * Math.sin(vx * 3.1 + seed * 8) * Math.cos(vz * 2.7 + seed * 5);
          shape = clamp(1 - Math.pow(clamp(r / 1.12, 0, 1), 1.65) + ridge, 0.08, 1);
        }
        depths[iz * gridSize + ix] = clamp(0.3 + shape * (maxDepthM - 0.3), 0.3, maxDepthM);
      }
    }

    // Include single measured point if user added one
    if (validPts.length === 1) {
      const p = validPts[0];
      const depthM = clamp(p.depth_m, 0.25, maxDepthM);
      const sample = interpolateLayerAtDepth(profile, depthM, rawDepths);
      soundings.push({
        id: p.id,
        x: 0,
        z: 0,
        depthM,
        y: depthToWorldY(depthM, maxDepthM, waterHeight),
        tempC: sample.tempC,
        oxygenMgL: sample.oxygenMgL,
        zone: sample.zone,
        isMeasured: true,
      });
    }
  }

  return {
    gridSize,
    halfSpan,
    waterHeight,
    maxDepthM,
    minTempC,
    maxTempC,
    depths,
    spanEW_m,
    spanNS_m,
    soundings,
    hasMeasuredPoints: validPts.length > 0,
  };
}
