import {
  analyzeBarometricWindow,
  computeLunarCycleState,
  computeSunTimes,
  estimateWaterTempC,
  resolveSpeciesActiveHours,
} from './fishLogic';
import type {
  BiteForecastResponse,
  FishSpecies,
  HourlyWeatherPoint,
  SlotPressureTrend,
  WaterBody,
  WeatherSnapshot,
} from './types';

export interface HourlyHydrologyPoint {
  hour: number; // 0..23
  label: string; // '00:00'..'23:00'
  shortLabel: string; // '00'..'23'
  timestampMs: number;
  isCurrentHour: boolean;
  isPast: boolean;
  pressureHpa: number;
  pressureMmhg: number;
  pressureMmhgExact: number;
  pressureDelta1hMm: number;
  pressureDelta6hHpa: number;
  pressureTrend: SlotPressureTrend;
  waterTempC: number;
  airTempC: number;
  windSpeedMs: number;
  cloudCoverPct: number;
  fIndex: number; // 0..100 estimated hourly bite activity
  activityKind: 'peak' | 'high' | 'normal' | 'low';
  isPeak: boolean;
  peakReason: string | null;
  solunarWindow: 'major' | 'minor' | null;
  inSpeciesActiveHour: boolean;
  isCrepuscular: boolean;
  dataSource: 'open-meteo' | 'interpolated' | 'fallback';
}

export interface ActivityPeakWindow {
  id: string;
  startHour: number;
  endHour: number;
  peakHour: number;
  startLabel: string;
  endLabel: string;
  peakLabel: string;
  peakFIndex: number;
  avgFIndex: number;
  waterTempC: number;
  pressureMmhg: number;
  reason: string;
}

export interface HourlyHydrologyDay {
  dateKey: string; // YYYY-MM-DD
  dateLabelRu: string; // e.g. '25 дек'
  currentHour: number;
  points: HourlyHydrologyPoint[]; // strictly 24 entries (0..23)
  peaks: ActivityPeakWindow[]; // 1..3 distinct peak windows
  pressureMinMm: number;
  pressureMaxMm: number;
  pressureRangeMm: number;
  pressureNetDeltaMm: number;
  pressureDomainMin: number;
  pressureDomainMax: number;
  pressureHasSharpSwing: boolean;
  waterTempMinC: number;
  waterTempMaxC: number;
  waterTempDomainMin: number;
  waterTempDomainMax: number;
  waterThermalInertiaLabel: string;
  isIceRegime: boolean;
  sunriseLabel: string;
  sunsetLabel: string;
  dataQuality: 'hourly' | 'mixed' | 'modeled';
}

const MONTHS_RU_GEN = [
  'янв',
  'фев',
  'мар',
  'апр',
  'мая',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
];

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function formatDateKeyLocal(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseLocalDateHour(iso: string): { dateKey: string; hour: number; ms: number } | null {
  const m = iso.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/);
  const hasExplicitTz = /(Z|[+-]\d{2}:?\d{2})$/i.test(iso);
  if (m && !hasExplicitTz) {
    const [y, mo, d] = m[1].split('-').map(Number);
    const hour = Number(m[2]);
    const min = Number(m[3]);
    const dt = new Date(y, mo - 1, d, hour, min, 0, 0);
    return { dateKey: m[1], hour, ms: dt.getTime() };
  }
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const dt = new Date(ms);
  return { dateKey: formatDateKeyLocal(dt), hour: dt.getHours(), ms };
}

function getThermalProfile(waterBody: WaterBody | null): {
  amplitudeScale: number;
  lagHours: number;
  inertiaLabel: string;
} {
  const type = waterBody?.type ?? 'lake';
  const depth = waterBody?.avg_depth_m ?? (waterBody?.max_depth_m ? waterBody.max_depth_m * 0.5 : 3.5);

  if (type === 'pond' || depth <= 1.8) {
    return {
      amplitudeScale: 0.24,
      lagHours: 1.5,
      inertiaLabel: 'низкая инерция · быстрый прогрев',
    };
  }
  if (type === 'river') {
    return {
      amplitudeScale: 0.13,
      lagHours: 2.0,
      inertiaLabel: 'перемешанный поток · река',
    };
  }
  if (type === 'reservoir' || depth >= 5.5) {
    return {
      amplitudeScale: 0.085,
      lagHours: 3.0,
      inertiaLabel: 'высокая инерция · глубокий водоём',
    };
  }
  return {
    amplitudeScale: 0.16,
    lagHours: 2.5,
    inertiaLabel: 'средняя инерция · озеро',
  };
}

function circularHourDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 24;
  return Math.min(d, 24 - d);
}

function interpolateLinear(
  anchors: Array<{ hour: number; value: number }>,
  targetHour: number
): number | null {
  if (anchors.length === 0) return null;
  if (anchors.length === 1) return anchors[0].value;
  const sorted = [...anchors].sort((a, b) => a.hour - b.hour);
  if (targetHour <= sorted[0].hour) return sorted[0].value;
  if (targetHour >= sorted[sorted.length - 1].hour) return sorted[sorted.length - 1].value;
  for (let i = 0; i < sorted.length - 1; i++) {
    const left = sorted[i];
    const right = sorted[i + 1];
    if (targetHour >= left.hour && targetHour <= right.hour) {
      const span = right.hour - left.hour || 1;
      const t = (targetHour - left.hour) / span;
      return left.value + (right.value - left.value) * t;
    }
  }
  return sorted[sorted.length - 1].value;
}

function resolveHourlyPressureFallback(params: {
  hour: number;
  currentHour: number;
  weather: WeatherSnapshot;
  slotAnchors: Array<{ hour: number; value: number }>;
}): { valueHpa: number; source: 'interpolated' | 'fallback' } {
  const { hour, currentHour, weather, slotAnchors } = params;
  const fromSlots = interpolateLinear(slotAnchors, hour);
  if (fromSlots !== null) {
    return { valueHpa: round1(fromSlots), source: 'interpolated' };
  }
  // Smooth synoptic curve anchored to current pressure and 6h tendency
  const deltaPerHour =
    typeof weather.pressure_delta_6h === 'number'
      ? clamp(weather.pressure_delta_6h / 6, -0.9, 0.9)
      : weather.pressure_trend === 'rising'
        ? 0.3
        : weather.pressure_trend === 'falling'
          ? -0.3
          : 0;
  const hoursFromNow = hour - currentHour;
  const diurnalTide = 0.7 * Math.cos(((hour - 10) / 12) * Math.PI); // subtle atmospheric semidiurnal tide
  const currentTide = 0.7 * Math.cos(((currentHour - 10) / 12) * Math.PI);
  return {
    valueHpa: round1(
      clamp(
        weather.pressure_hpa + deltaPerHour * hoursFromNow + (diurnalTide - currentTide),
        960,
        1060
      )
    ),
    source: 'fallback',
  };
}

function resolveHourlyAirTempFallback(
  hour: number,
  currentHour: number,
  weather: WeatherSnapshot,
  slotTempAnchors: Array<{ hour: number; value: number }>
): number {
  const fromSlots = interpolateLinear(slotTempAnchors, hour);
  if (fromSlots !== null) return round1(fromSlots);
  const base = weather.air_temp_c;
  const amp = base <= -2 ? 2.6 : base >= 18 ? 4.8 : 3.6;
  const curve = (h: number) => Math.sin(((h - 9) / 24) * Math.PI * 2);
  return round1(base + amp * (curve(hour) - curve(currentHour)));
}

function classifySolunarHour(
  hour: number,
  lunar: ReturnType<typeof computeLunarCycleState>
): 'major' | 'minor' | null {
  const isMajor = lunar.majorHours.some((h) => circularHourDistance(hour, h) <= 1.0);
  if (isMajor) return 'major';
  const isMinor = lunar.minorHours.some((h) => circularHourDistance(hour, h) <= 0.75);
  if (isMinor) return 'minor';
  return null;
}

/**
 * Builds a complete 24-hour (00:00–23:00) timeline for the current day combining
 * barometric pressure (mmHg/hPa), thermally damped diurnal water temperature (°C),
 * and fish activity peaks anchored to the existing F-Index forecast & solunar cycle.
 */
export function buildHourlyHydrologyDay(params: {
  waterBody: WaterBody | null;
  species: FishSpecies;
  weather: WeatherSnapshot;
  forecast?: BiteForecastResponse | null;
  now?: Date;
}): HourlyHydrologyDay {
  const { waterBody, species, weather, forecast = null, now = new Date() } = params;
  const dateKey = formatDateKeyLocal(now);
  const currentHour = now.getHours();
  const dateLabelRu = `${now.getDate()} ${MONTHS_RU_GEN[now.getMonth()]}`;

  const lat = waterBody?.center.lat ?? weather.lat;
  const lng = waterBody?.center.lng ?? weather.lng;
  const sun = computeSunTimes(lat, lng, now);

  const waterEstimate = estimateWaterTempC(weather, waterBody);
  const baseWaterTempC =
    typeof forecast?.estimated_water_temp_c === 'number' &&
    Number.isFinite(forecast.estimated_water_temp_c)
      ? forecast.estimated_water_temp_c
      : waterEstimate.waterTempC;
  const isIceRegime = forecast?.regime === 'ice' || waterEstimate.isIceRegime || baseWaterTempC <= 1.8;

  // Index Open-Meteo hourly entries matching today's local date
  const hourlyByHour = new Map<number, HourlyWeatherPoint>();
  for (const pt of weather.hourly ?? []) {
    const parsed = parseLocalDateHour(pt.time);
    if (!parsed || parsed.dateKey !== dateKey) continue;
    if (parsed.hour >= 0 && parsed.hour <= 23) {
      hourlyByHour.set(parsed.hour, pt);
    }
  }

  // Extract today's forecast slot anchors (pressure, air temp, wind, f_index)
  const todaySlots = (forecast?.slots ?? []).filter((s) => s.date === dateKey);
  const slotPressureAnchors: Array<{ hour: number; value: number }> = [];
  const slotTempAnchors: Array<{ hour: number; value: number }> = [];
  const slotWindAnchors: Array<{ hour: number; value: number }> = [];
  const slotFAnchors: Array<{ hour: number; value: number }> = [];

  for (const slot of todaySlots) {
    const hh = parseInt(slot.hour_interval.slice(0, 2), 10);
    if (!Number.isFinite(hh) || hh < 0 || hh > 23) continue;
    if (typeof slot.pressure_hpa === 'number' && Number.isFinite(slot.pressure_hpa)) {
      slotPressureAnchors.push({ hour: hh, value: slot.pressure_hpa });
    } else if (typeof slot.pressure_mmhg === 'number' && Number.isFinite(slot.pressure_mmhg)) {
      slotPressureAnchors.push({ hour: hh, value: slot.pressure_mmhg / 0.75006 });
    }
    if (typeof slot.temp_c === 'number' && Number.isFinite(slot.temp_c)) {
      slotTempAnchors.push({ hour: hh, value: slot.temp_c });
    }
    if (typeof slot.wind_speed_ms === 'number' && Number.isFinite(slot.wind_speed_ms)) {
      slotWindAnchors.push({ hour: hh, value: slot.wind_speed_ms });
    }
    slotFAnchors.push({ hour: hh, value: slot.f_index });
  }

  // First pass: resolve raw hourly meteorological variables (0..23)
  let exactCount = 0;
  let interpCount = 0;
  const rawHours: Array<{
    hour: number;
    timestampMs: number;
    pressureHpa: number;
    airTempC: number;
    windSpeedMs: number;
    cloudCoverPct: number;
    radiationWm2: number | null;
    dataSource: 'open-meteo' | 'interpolated' | 'fallback';
  }> = [];

  for (let h = 0; h < 24; h++) {
    const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, 0, 0, 0);
    const exact = hourlyByHour.get(h);
    if (exact && Number.isFinite(exact.pressure_hpa)) {
      exactCount++;
      rawHours.push({
        hour: h,
        timestampMs: dt.getTime(),
        pressureHpa: round1(exact.pressure_hpa),
        airTempC: round1(exact.temp_c),
        windSpeedMs: round1(exact.wind_speed_ms),
        cloudCoverPct: Math.round(clamp(exact.cloud_cover_pct, 0, 100)),
        radiationWm2:
          typeof exact.shortwave_radiation_wm2 === 'number'
            ? Math.max(0, exact.shortwave_radiation_wm2)
            : null,
        dataSource: 'open-meteo',
      });
    } else {
      const pFallback = resolveHourlyPressureFallback({
        hour: h,
        currentHour,
        weather,
        slotAnchors: slotPressureAnchors,
      });
      if (pFallback.source === 'interpolated') interpCount++;
      const windFromSlot = interpolateLinear(slotWindAnchors, h);
      rawHours.push({
        hour: h,
        timestampMs: dt.getTime(),
        pressureHpa: pFallback.valueHpa,
        airTempC: resolveHourlyAirTempFallback(h, currentHour, weather, slotTempAnchors),
        windSpeedMs: round1(windFromSlot ?? weather.wind_speed_ms),
        cloudCoverPct: Math.round(weather.cloud_cover_pct ?? 55),
        radiationWm2: null,
        dataSource: pFallback.source,
      });
    }
  }

  // Synthesize extended HourlyWeatherPoint array for barometric window deltas if sparse
  const baroSource: HourlyWeatherPoint[] =
    (weather.hourly?.length ?? 0) >= 6
      ? weather.hourly!
      : rawHours.map((r) => ({
          time: new Date(r.timestampMs).toISOString(),
          temp_c: r.airTempC,
          pressure_hpa: r.pressureHpa,
          wind_speed_ms: r.windSpeedMs,
          wind_direction_deg: weather.wind_direction_deg,
          cloud_cover_pct: r.cloudCoverPct,
          precipitation_mm: weather.precipitation_mm,
        }));

  // Compute diurnal water temperature curve with thermal inertia & phase lag
  const thermal = getThermalProfile(waterBody);
  const meanAirTemp = rawHours.reduce((sum, r) => sum + r.airTempC, 0) / 24;
  const coldDamp = isIceRegime ? 0.14 : baseWaterTempC <= 6 ? 0.55 : 1.0;

  const waterTempsRaw = rawHours.map((r) => {
    const laggedHour = (r.hour - thermal.lagHours + 24) % 24;
    const hLow = Math.floor(laggedHour);
    const hHigh = (hLow + 1) % 24;
    const frac = laggedHour - hLow;
    const laggedAir =
      rawHours[hLow].airTempC * (1 - frac) + rawHours[hHigh].airTempC * frac;
    const airSwing = laggedAir - meanAirTemp;

    // Solar pulse anchored to sunrise/sunset (zero at night, peaks ~1.5h after solar noon)
    const dayLength = Math.max(5, sun.sunsetHour - sun.sunriseHour);
    const shiftedHour = r.hour - thermal.lagHours * 0.65;
    let solarPulse = 0;
    if (shiftedHour >= sun.sunriseHour && shiftedHour <= sun.sunsetHour) {
      const phase = ((shiftedHour - sun.sunriseHour) / dayLength) * Math.PI;
      const cloudAttenuation = 1 - (r.cloudCoverPct / 100) * 0.45;
      solarPulse = Math.sin(phase) * cloudAttenuation - 0.25;
    } else {
      solarPulse = -0.25;
    }

    const radiationBoost =
      r.radiationWm2 !== null
        ? clamp((r.radiationWm2 - 140) / 500, -0.2, 0.55)
        : 0;

    const deltaC =
      (airSwing * thermal.amplitudeScale + solarPulse * (thermal.amplitudeScale * 2.4) + radiationBoost * thermal.amplitudeScale * 1.6) *
      coldDamp;

    const minFloor = isIceRegime ? 0.2 : 0.6;
    const maxCap = isIceRegime ? Math.min(2.6, baseWaterTempC + 0.4) : 30.0;
    return clamp(baseWaterTempC + deltaC, minFloor, maxCap);
  });

  // Re-center water temperature around baseWaterTempC so mean matches app forecast
  const meanWaterRaw = waterTempsRaw.reduce((a, b) => a + b, 0) / 24;
  const waterTempsC = waterTempsRaw.map((w) => {
    const centered = w - (meanWaterRaw - baseWaterTempC);
    const floor = isIceRegime ? 0.2 : 0.5;
    const cap = isIceRegime ? Math.min(2.8, baseWaterTempC + 0.5) : 30.0;
    return round1(clamp(centered, floor, cap));
  });

  // Species active hours & lunar cycle state
  const activeHours = new Set(resolveSpeciesActiveHours(species));
  const [optMin, optMax] = species.optimal_water_temp_c;
  const month = now.getMonth() + 1;
  const seasonalBase = species.season_activity[month] ?? 50;

  // Build 24 points with hourly F-Index estimation
  const points: HourlyHydrologyPoint[] = rawHours.map((r, idx) => {
    const pressureMmhgExact = round1(r.pressureHpa * 0.75006);
    const pressureMmhg = Math.round(r.pressureHpa * 0.75006);
    const prevMm =
      idx > 0
        ? Math.round(rawHours[idx - 1].pressureHpa * 0.75006)
        : pressureMmhg;
    const pressureDelta1hMm = pressureMmhg - prevMm;

    const baro = analyzeBarometricWindow(baroSource, r.timestampMs, weather);
    const lunar = computeLunarCycleState({
      date: now,
      slotHour: r.hour,
      weatherMoonIllumination: weather.moon_illumination,
      weatherMoonPhase: weather.moon_phase,
      useWeatherOverride: true,
    });
    const solunarWindow = classifySolunarHour(r.hour, lunar);
    const inSpeciesActiveHour = activeHours.has(r.hour);
    const nearDawn = circularHourDistance(r.hour, sun.sunriseHour) <= 1.2;
    const nearDusk = circularHourDistance(r.hour, sun.sunsetHour) <= 1.2;
    const isCrepuscular = nearDawn || nearDusk;

    const wTemp = waterTempsC[idx];
    const inOptTemp = wTemp >= optMin && wTemp <= optMax;

    // Anchor to forecast 3-hour slot F-Index if present
    const slotBaseF = interpolateLinear(slotFAnchors, r.hour);
    let score: number;
    if (slotBaseF !== null) {
      // Smoothly modulate interpolated 3h baseline with exact hourly cues
      let microAdj = 0;
      if (inSpeciesActiveHour) microAdj += 5;
      else microAdj -= 2;
      if (isCrepuscular) microAdj += 4;
      if (solunarWindow === 'major') microAdj += 6;
      else if (solunarWindow === 'minor') microAdj += 3;
      if (baro.detailedTrend === 'sharp_drop' || baro.detailedTrend === 'sharp_rise') {
        microAdj -= 6;
      } else if (baro.detailedTrend === 'steady') {
        microAdj += 2;
      }
      score = slotBaseF + microAdj;
    } else {
      // Standalone deterministic hourly bite score (offline / pre-forecast)
      const tempDist = inOptTemp
        ? 0
        : wTemp < optMin
          ? optMin - wTemp
          : wTemp - optMax;
      const tempScore = clamp(24 - tempDist * 2.2, 4, 24);
      const baroScore =
        baro.detailedTrend === 'steady'
          ? 20
          : baro.detailedTrend === 'rising' || baro.detailedTrend === 'falling'
            ? 15
            : 8;
      const windScore = r.windSpeedMs <= 5 ? 12 : r.windSpeedMs <= 8 ? 8 : 4;
      const timeBonus =
        (inSpeciesActiveHour ? 12 : 0) +
        (isCrepuscular ? 9 : 0) +
        (solunarWindow === 'major' ? 10 : solunarWindow === 'minor' ? 5 : 0);
      score = seasonalBase * 0.28 + tempScore + baroScore + windScore + timeBonus;
    }

    const fIndex = Math.round(clamp(score, 8, 96));

    return {
      hour: r.hour,
      label: `${pad2(r.hour)}:00`,
      shortLabel: pad2(r.hour),
      timestampMs: r.timestampMs,
      isCurrentHour: r.hour === currentHour,
      isPast: r.hour < currentHour,
      pressureHpa: r.pressureHpa,
      pressureMmhg,
      pressureMmhgExact,
      pressureDelta1hMm,
      pressureDelta6hHpa: baro.delta6h,
      pressureTrend: baro.detailedTrend,
      waterTempC: wTemp,
      airTempC: r.airTempC,
      windSpeedMs: r.windSpeedMs,
      cloudCoverPct: r.cloudCoverPct,
      fIndex,
      activityKind: 'normal',
      isPeak: false,
      peakReason: null,
      solunarWindow,
      inSpeciesActiveHour,
      isCrepuscular,
      dataSource: r.dataSource,
    };
  });

  // Detect 1..3 distinct local peak windows with >= 3h spacing
  const buildPeakReason = (pt: HourlyHydrologyPoint): string => {
    const parts: string[] = [];
    if (circularHourDistance(pt.hour, sun.sunriseHour) <= 1.2) parts.push('Рассвет');
    else if (circularHourDistance(pt.hour, sun.sunsetHour) <= 1.2) parts.push('Закат');
    if (pt.solunarWindow === 'major') parts.push('майор-окно Луны');
    else if (pt.solunarWindow === 'minor') parts.push('минор-окно Луны');
    if (pt.inSpeciesActiveHour) parts.push('активный час вида');
    if (pt.pressureTrend === 'steady' && parts.length < 2) parts.push('стабильное давление');
    else if (pt.pressureTrend === 'rising' && parts.length < 2) parts.push('рост давления');
    if (parts.length === 0) parts.push('локальный максимум активности');
    const text = parts.slice(0, 2).join(' · ');
    return text.charAt(0).toUpperCase() + text.slice(1);
  };

  const candidates = points
    .map((pt, i) => {
      const prev = i > 0 ? points[i - 1].fIndex : pt.fIndex - 1;
      const next = i < 23 ? points[i + 1].fIndex : pt.fIndex - 1;
      const isLocalMax = pt.fIndex >= prev && pt.fIndex >= next && (pt.fIndex > prev || pt.fIndex > next || i === 0 || i === 23);
      return { pt, isLocalMax };
    })
    .filter((c) => c.isLocalMax)
    .sort((a, b) => b.pt.fIndex - a.pt.fIndex);

  const chosenPeakHours: HourlyHydrologyPoint[] = [];
  for (const c of candidates) {
    if (chosenPeakHours.length >= 3) break;
    if (chosenPeakHours.some((existing) => Math.abs(existing.hour - c.pt.hour) < 3)) {
      continue;
    }
    // Skip very weak secondary peaks that are far below the best hour of the day
    if (
      chosenPeakHours.length > 0 &&
      c.pt.fIndex < chosenPeakHours[0].fIndex - 14 &&
      c.pt.fIndex < 45
    ) {
      continue;
    }
    chosenPeakHours.push(c.pt);
  }

  // Fallback: always mark at least the single global maximum hour
  if (chosenPeakHours.length === 0) {
    const best = [...points].sort((a, b) => b.fIndex - a.fIndex)[0];
    if (best) chosenPeakHours.push(best);
  }

  const orderedPeaks = chosenPeakHours.sort((a, b) => a.hour - b.hour);
  const peakWindows: ActivityPeakWindow[] = orderedPeaks.map((peakPt, idx) => {
    // Expand shoulders left/right up to 1h when close in score
    let startHour = peakPt.hour;
    let endHour = peakPt.hour;
    if (startHour > 0 && points[startHour - 1].fIndex >= peakPt.fIndex - 4) {
      startHour -= 1;
    }
    if (endHour < 23 && points[endHour + 1].fIndex >= peakPt.fIndex - 4) {
      endHour += 1;
    }
    // Prevent overlapping neighboring peak windows
    if (idx > 0 && startHour <= orderedPeaks[idx - 1].hour + 1) {
      startHour = peakPt.hour;
    }
    const windowPts = points.slice(startHour, endHour + 1);
    const avgF = Math.round(
      windowPts.reduce((sum, p) => sum + p.fIndex, 0) / Math.max(1, windowPts.length)
    );
    const reason = buildPeakReason(peakPt);
    return {
      id: `peak-${peakPt.hour}`,
      startHour,
      endHour,
      peakHour: peakPt.hour,
      startLabel: `${pad2(startHour)}:00`,
      endLabel: `${pad2(endHour)}:00`,
      peakLabel: `${pad2(peakPt.hour)}:00`,
      peakFIndex: peakPt.fIndex,
      avgFIndex: avgF,
      waterTempC: peakPt.waterTempC,
      pressureMmhg: peakPt.pressureMmhg,
      reason,
    };
  });

  // Annotate points with peak / high / normal / low status
  const peakHourSet = new Set(peakWindows.map((w) => w.peakHour));
  const bestF = Math.max(...points.map((p) => p.fIndex));
  const minF = Math.min(...points.map((p) => p.fIndex));
  for (const pt of points) {
    if (peakHourSet.has(pt.hour)) {
      const win = peakWindows.find((w) => w.peakHour === pt.hour);
      pt.isPeak = true;
      pt.activityKind = 'peak';
      pt.peakReason = win?.reason ?? buildPeakReason(pt);
    } else if (pt.fIndex >= Math.max(55, bestF - 8)) {
      pt.activityKind = 'high';
    } else if (pt.fIndex <= Math.min(32, minF + 6)) {
      pt.activityKind = 'low';
    }
  }

  // Summary bounds & axis domains
  const pressuresMm = points.map((p) => p.pressureMmhg);
  const pressureMinMm = Math.min(...pressuresMm);
  const pressureMaxMm = Math.max(...pressuresMm);
  const pressureRangeMm = pressureMaxMm - pressureMinMm;
  const pressureNetDeltaMm = pressuresMm[23] - pressuresMm[0];
  const pressurePad = Math.max(2, Math.round(pressureRangeMm * 0.25));
  const pressureDomainMin = Math.floor((pressureMinMm - pressurePad) / 2) * 2;
  const pressureDomainMax = Math.ceil((pressureMaxMm + pressurePad) / 2) * 2;
  const pressureHasSharpSwing = points.some(
    (p) => p.pressureTrend === 'sharp_drop' || p.pressureTrend === 'sharp_rise'
  );

  const waterTempMinC = Math.min(...waterTempsC);
  const waterTempMaxC = Math.max(...waterTempsC);
  const wSpan = waterTempMaxC - waterTempMinC;
  const wPad = Math.max(0.4, round1(wSpan * 0.25));
  const waterTempDomainMin = round1(Math.max(0, waterTempMinC - wPad));
  const waterTempDomainMax = round1(waterTempMaxC + wPad);

  const dataQuality: HourlyHydrologyDay['dataQuality'] =
    exactCount >= 18 ? 'hourly' : exactCount > 0 || interpCount >= 8 ? 'mixed' : 'modeled';

  return {
    dateKey,
    dateLabelRu,
    currentHour,
    points,
    peaks: peakWindows,
    pressureMinMm,
    pressureMaxMm,
    pressureRangeMm,
    pressureNetDeltaMm,
    pressureDomainMin,
    pressureDomainMax,
    pressureHasSharpSwing,
    waterTempMinC,
    waterTempMaxC,
    waterTempDomainMin,
    waterTempDomainMax,
    waterThermalInertiaLabel: thermal.inertiaLabel,
    isIceRegime,
    sunriseLabel: sun.sunriseStr,
    sunsetLabel: sun.sunsetStr,
    dataQuality,
  };
}
