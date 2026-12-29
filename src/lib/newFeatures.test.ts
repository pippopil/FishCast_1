import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeBathymetryIntelligence, buildLocalAiTacticalBrief } from './bathymetryAi';
import {
  addRecordingWaypoint,
  appendRecordingSample,
  buildLiveRecordingGeoJson,
  createRecordingSession,
  exportGpxTrackToXml,
  finalizeRecordingSession,
  formatTrackElapsedClock,
  getActiveRecordingDurationSeconds,
  pauseRecordingSession,
  resumeRecordingSession,
} from './trackRecorder';
import { parseGpxRouteTrack } from './gpxParser';
import { GPSFilter } from './geolocation';
import { parseGeminiBriefJson } from '../server/geminiBrief';
import {
  buildDepthSlicePresets,
  buildThermocline3dGrid,
  depthToWorldY,
  getTemperatureScaleBounds,
  interpolateLayerAtDepth,
  temperatureToHex,
} from './thermocline3d';
import {
  buildAnnualThermoclineTimeline,
  estimateMonthlySurfaceWaterTempC,
  evaluateSeasonalBathymetryIntel,
  formatFractionalMonthRu,
  wrapMonthPos,
} from './seasonalThermocline';
import { buildHypsographicCurve } from './hypsography';
import {
  computeCastLineCrossSection,
  computeCastLineEndpoints,
  getCastLinePresets,
} from './castLineSlice';
import {
  deriveDefaultIceInputs,
  simulateIceGrowthAndSafety,
} from './iceSafety';
import {
  buildSeasonalIceTimeline,
  getHydroDecadeIndexFromDate,
} from './seasonalIce';
import {
  buildGroundbaitCopyText,
  calculateGroundbaitRecipe,
  deriveDefaultGroundbaitInputs,
  mapFishIdToGroundbaitTarget,
  type GroundbaitFlow,
  type GroundbaitTargetId,
} from './groundbaitCalc';
import { buildHourlyHydrologyDay } from './hourlyHydrology';
import {
  buildTackleCopyText,
  calculateTackleSetup,
  inferTackleDefaults,
} from './tackleCalc';
import {
  buildLureAdvisorCopyText,
  inferLureAdvisorDefaults,
  recommendLuresByConditions,
} from './lureAdvisor';
import {
  isAllowedUpstreamUrl,
  setBoundedCacheEntry,
} from '../server/security';
import type {
  BathymetryPoint,
  BiteForecastResponse,
  CatchReport,
  FishSpecies,
  ProspectiveZone,
  WaterBody,
  WeatherSnapshot,
} from './types';

const baseWaterBody: WaterBody = {
  id: 'wb-test-res',
  name: 'Тестовое водохранилище',
  display_label: 'Тестовое водохранилище',
  type: 'reservoir',
  center: { lat: 56.01, lng: 36.85 },
  polygon: [
    [36.8, 55.97],
    [36.9, 55.97],
    [36.9, 56.05],
    [36.8, 56.05],
    [36.8, 55.97],
  ],
  area_ha: 420,
  source: 'registry',
  confidence: 0.95,
  moderation_status: 'verified',
  connected_to: null,
  has_bathymetry: true,
  avg_depth_m: 4.5,
  max_depth_m: 9.2,
  region: 'moscow_oblast',
  ndwi_stability: 'year_round',
  vegetation_index: 'moderate',
  water_clarity: 'moderate',
};

const baseRiverBody: WaterBody = {
  ...baseWaterBody,
  id: 'wb-test-river',
  name: 'Тестовая река',
  display_label: 'Тестовая река',
  type: 'river',
  avg_depth_m: 3.1,
  max_depth_m: 6.4,
};

const zanderSpecies: FishSpecies = {
  id: 'zander',
  name: 'Судак',
  latin_name: 'Sander lucioperca',
  category: 'predator',
  water_types: ['reservoir', 'river', 'lake'],
  depth_range_m: [3.0, 8.5],
  optimal_water_temp_c: [10, 20],
  time_of_day: 'Сумерки, утро',
  season_activity: { 1: 45, 2: 40, 3: 55, 4: 60, 5: 70, 6: 82, 7: 78, 8: 80, 9: 90, 10: 94, 11: 75, 12: 50 },
  min_legal_size_cm: 40,
  release_note: 'Соблюдайте правила рыболовства.',
  lures: [],
};

const summerWeather: WeatherSnapshot = {
  lat: 56.01,
  lng: 36.85,
  captured_at: '2026-07-18T06:00:00Z',
  pressure_hpa: 1014,
  pressure_mmhg: 760,
  pressure_trend: 'falling',
  pressure_delta_6h: -3.5,
  air_temp_c: 24,
  water_temp_c: 21.5,
  wind_speed_ms: 4.5,
  wind_direction_deg: 225,
  wind_direction_label: 'ЮЗ',
  precipitation_mm: 0,
  moon_phase: 'Первая четверть',
  moon_illumination: 52,
  source: 'open-meteo',
};

const sampleDepthPoints: BathymetryPoint[] = [
  { id: 'dp-1', water_body_id: 'wb-test-res', lat: 56.01, lng: 36.85, depth_m: 1.4, source: 'manual', confidence: 0.9, created_at: '2026-07-01T00:00:00Z' },
  { id: 'dp-2', water_body_id: 'wb-test-res', lat: 56.011, lng: 36.851, depth_m: 1.9, source: 'manual', confidence: 0.9, created_at: '2026-07-01T00:00:00Z' },
  { id: 'dp-3', water_body_id: 'wb-test-res', lat: 56.012, lng: 36.852, depth_m: 3.4, source: 'manual', confidence: 0.9, created_at: '2026-07-01T00:00:00Z' },
  { id: 'dp-4', water_body_id: 'wb-test-res', lat: 56.013, lng: 36.853, depth_m: 4.6, source: 'manual', confidence: 0.9, created_at: '2026-07-01T00:00:00Z' },
  { id: 'dp-5', water_body_id: 'wb-test-res', lat: 56.014, lng: 36.854, depth_m: 7.8, source: 'manual', confidence: 0.9, created_at: '2026-07-01T00:00:00Z' },
  { id: 'dp-6', water_body_id: 'wb-test-res', lat: 56.015, lng: 36.855, depth_m: 9.2, source: 'manual', confidence: 0.9, created_at: '2026-07-01T00:00:00Z' },
];

const sampleZones: ProspectiveZone[] = [
  {
    id: 'pz-1',
    lat: 56.0125,
    lng: 36.8525,
    kind: 'dropoff',
    label: 'Резкая русловая бровка 3,4 → 7,8 м',
    depth_m: 5.6,
    gradient_m_per_10m: 1.75,
  },
];

test('analyzeBathymetryIntelligence calculates 100% depth band breakdown, summer thermocline, and jig weight', () => {
  const intel = analyzeBathymetryIntelligence({
    waterBody: baseWaterBody,
    depthPoints: sampleDepthPoints,
    prospectiveZones: sampleZones,
    weather: summerWeather,
    species: zanderSpecies,
    month: 7,
    regime: 'open_water',
  });

  const sumPct = intel.depth_bands.reduce((acc, band) => acc + band.share_pct, 0);
  assert.equal(sumPct, 100);
  assert.equal(intel.thermocline_status, 'stratified');
  assert.ok(intel.thermocline_depth_m !== null && intel.thermocline_depth_m >= 2.8 && intel.thermocline_depth_m <= 8.2);
  assert.equal(intel.steepest_gradient_m_per_10m, 1.8);
  assert.ok(intel.target_depth_band_m[0] < intel.target_depth_band_m[1]);
  assert.ok(intel.lure_weight_advice.includes('г'));
  assert.ok(intel.windward_relief_hint.includes('северо-восточный берег'));
});

test('analyzeBathymetryIntelligence distinguishes flowing river mixing vs winter inverse stratification', () => {
  const riverIntel = analyzeBathymetryIntelligence({
    waterBody: baseRiverBody,
    depthPoints: sampleDepthPoints,
    prospectiveZones: sampleZones,
    weather: summerWeather,
    species: zanderSpecies,
    month: 7,
    regime: 'open_water',
  });
  assert.equal(riverIntel.thermocline_status, 'mixing');
  assert.equal(riverIntel.thermocline_depth_m, null);

  const winterIntel = analyzeBathymetryIntelligence({
    waterBody: baseWaterBody,
    depthPoints: sampleDepthPoints,
    prospectiveZones: sampleZones,
    weather: { ...summerWeather, air_temp_c: -9, water_temp_c: 1.5 },
    species: zanderSpecies,
    month: 1,
    regime: 'ice',
  });
  assert.equal(winterIntel.thermocline_status, 'winter_inverse');
  assert.ok(winterIntel.thermocline_depth_m !== null && winterIntel.thermocline_depth_m > 2.4);
  assert.ok(winterIntel.lure_weight_advice.includes('балансир') || winterIntel.lure_weight_advice.includes('виб'));
  assert.ok(winterIntel.thermocline_profile.bottom_temp_c > winterIntel.thermocline_profile.surface_temp_c);
  assert.equal(
    winterIntel.thermocline_profile.points_above_count +
      winterIntel.thermocline_profile.points_in_band_count +
      winterIntel.thermocline_profile.points_below_count,
    sampleDepthPoints.length
  );
});

test('thermocline_profile reflects bathymetry point distribution, oxygen drop, and water temperature simulation', () => {
  const summerIntel = analyzeBathymetryIntelligence({
    waterBody: baseWaterBody,
    depthPoints: sampleDepthPoints,
    prospectiveZones: sampleZones,
    weather: summerWeather,
    species: zanderSpecies,
    month: 7,
    regime: 'open_water',
  });

  const p = summerIntel.thermocline_profile;
  assert.equal(p.bathymetry_points_used, sampleDepthPoints.length);
  assert.equal(p.surface_temp_c, 21.5);
  assert.ok(p.bottom_temp_c < p.surface_temp_c - 2.5);
  assert.ok(p.thermocline_top_m !== null && p.thermocline_bottom_m !== null && p.thermocline_depth_m !== null);
  assert.ok(p.thermocline_top_m < p.thermocline_depth_m && p.thermocline_depth_m < p.thermocline_bottom_m);
  assert.ok(p.peak_gradient_c_per_m >= 1.2);
  assert.equal(p.zones.length, 3);
  assert.equal(
    p.points_above_count + p.points_in_band_count + p.points_below_count,
    sampleDepthPoints.length
  );

  // Oxygen must be lower in summer hypolimnion than in epilimnion
  const epiLayer = p.layers[0];
  const hypoLayer = p.layers[p.layers.length - 1];
  assert.ok(hypoLayer.temp_c < epiLayer.temp_c);
  assert.ok(hypoLayer.oxygen_mg_l < epiLayer.oxygen_mg_l);

  // Adding deep bathymetric measurements updates max depth and bottom cooling
  const deeperIntel = analyzeBathymetryIntelligence({
    waterBody: baseWaterBody,
    depthPoints: [
      ...sampleDepthPoints,
      {
        id: 'dp-deep',
        water_body_id: 'wb-test-res',
        lat: 56.016,
        lng: 36.856,
        depth_m: 15.0,
        source: 'sonar',
        confidence: 0.95,
        created_at: '2026-07-02T00:00:00Z',
      },
    ],
    prospectiveZones: sampleZones,
    weather: summerWeather,
    species: zanderSpecies,
    month: 7,
    regime: 'open_water',
  });
  assert.equal(deeperIntel.max_depth_m, 15.0);
  assert.ok(deeperIntel.thermocline_profile.bottom_temp_c < p.bottom_temp_c);

  // Simulating autumn cooling (9.5C) switches to isothermal mixing with high bottom oxygen
  const autumnSim = analyzeBathymetryIntelligence({
    waterBody: baseWaterBody,
    depthPoints: sampleDepthPoints,
    prospectiveZones: sampleZones,
    weather: summerWeather,
    species: zanderSpecies,
    month: 7,
    regime: 'open_water',
    waterTempOverrideC: 9.5,
  });
  assert.equal(autumnSim.thermocline_status, 'mixing');
  assert.equal(autumnSim.thermocline_profile.thermocline_depth_m, null);
  assert.ok(autumnSim.thermocline_profile.zones[2].avg_oxygen_mg_l >= 8.5);
});

test('buildLocalAiTacticalBrief produces deterministic offline brief incorporating forecast peaks and catch reports', () => {
  const intel = analyzeBathymetryIntelligence({
    waterBody: baseWaterBody,
    depthPoints: sampleDepthPoints,
    prospectiveZones: sampleZones,
    weather: summerWeather,
    species: zanderSpecies,
    month: 7,
    regime: 'open_water',
  });

  const forecast: BiteForecastResponse = {
    lat: 56.01,
    lng: 36.85,
    fish_id: 'zander',
    fish_name: 'Судак',
    water_body_id: baseWaterBody.id,
    source: 'open-meteo-fallback',
    cached: true,
    disclaimer: 'test',
    slots: [
      {
        date: '2026-07-18',
        hour_interval: '05:00',
        day_label: 'Сегодня',
        f_index: 86,
        probability_label: 'высокая вероятность',
        factors: ['Рассвет'],
        pressure_mmhg: 760,
        wind_speed_ms: 4.5,
      },
    ],
  };

  const reports: CatchReport[] = [
    {
      id: 'rep-1',
      client_event_id: 'evt-1',
      user_id: 'local-angler',
      author_nickname: 'Рыбак',
      author_verified: true,
      water_body_id: baseWaterBody.id,
      water_body_name: baseWaterBody.display_label,
      lat: 56.01,
      lng: 36.85,
      created_at: '2026-07-17T06:00:00Z',
      updated_at: '2026-07-17T06:00:00Z',
      fish_species_id: 'zander',
      fish_species_name: 'Судак',
      outcome: 'catch',
      weight_kg: 1.45,
      length_cm: 52,
      depth_m: 4.2,
      bait: 'Поролоновая рыбка 9 см',
      retrieve: 'Ступенька',
      weather_summary: 'Ясно',
      photo_url: null,
      notes: 'Уверенная поклёвка на бровке',
      visibility: 'private',
      source: 'diary',
    },
  ];

  const brief = buildLocalAiTacticalBrief({
    waterBody: baseWaterBody,
    bathymetryIntel: intel,
    weather: summerWeather,
    forecast,
    species: zanderSpecies,
    reports,
    month: 7,
  });

  assert.equal(brief.source, 'local-hydro-ai');
  assert.ok(brief.summary.includes('Судак'));
  assert.ok(brief.summary.includes('F-86'));
  assert.ok(brief.summary.includes('Поролоновая рыбка 9 см'));
  assert.ok(brief.weather_risk.includes('Перепад давления'));
  assert.ok(brief.top_zones.length >= 1);
});

test('parseGeminiBriefJson validates strict JSON schema and rejects malformed responses', () => {
  const validJson = JSON.stringify({
    summary: 'Ищите судака на свале 4,5–6,0 м над летним термоклином.',
    target_depth_m: '4,5–6,0 м',
    thermocline_note: 'Термоклин около 5,4 м — ниже кислород падает.',
    top_zones: ['Бровка 3,4 → 7,8 м', 'Прибойный северо-восточный берег'],
    lure_tactic: 'Джиг 14–18 г с паузой 3 с на срыве свала.',
    weather_risk: 'Падение давления — замедлите проводку.',
  });

  const parsed = parseGeminiBriefJson(validJson, 'zander', 'Судак');
  assert.ok(parsed !== null);
  assert.equal(parsed?.source, 'gemini-ai');
  assert.equal(parsed?.species_id, 'zander');
  assert.equal(parsed?.top_zones.length, 2);

  assert.equal(parseGeminiBriefJson('not-json', 'zander', 'Судак'), null);
  assert.equal(parseGeminiBriefJson(JSON.stringify({ summary: 'short' }), 'zander', 'Судак'), null);
});

test('trackRecorder filters GPS jitter/teleports, pauses without counting paused time, adds waypoints, and round-trips GPX', () => {
  const filter = new GPSFilter({ jitterRadiusM: 4, smoothingAlpha: 0.4, maxAccuracyM: 80 });
  const t0 = '2026-07-18T05:00:00.000Z';
  const t1 = Date.parse('2026-07-18T05:00:10.000Z');
  const t2 = Date.parse('2026-07-18T05:00:25.000Z');

  let session = createRecordingSession({
    name: 'От дамбы до бровки',
    startPoint: { lat: 56.01, lng: 36.85, accuracy: 8, ele_m: 162 },
    nowIso: t0,
  });
  assert.equal(session.points.length, 1);
  assert.equal(session.waypoints[0]?.kind, 'start');

  // Seed filter with start point so accuracy/teleport checks have a baseline
  filter.addPoint({ lat: 56.01, lng: 36.85, accuracy_m: 8, timestamp: Date.parse(t0) });

  // Noisy GPS (>120m accuracy) should be rejected
  const noisyRes = appendRecordingSample(
    session,
    { lat: 56.02, lng: 36.86, accuracy: 240, timestampMs: t1 },
    filter
  );
  assert.equal(noisyRes.accepted, false);
  assert.equal(noisyRes.session.last_accuracy_m, 240);

  // Tiny jitter (< 4m) should be rejected
  const jitterRes = appendRecordingSample(
    noisyRes.session,
    { lat: 56.010005, lng: 36.850005, accuracy: 6, timestampMs: t1 + 1000 },
    filter
  );
  assert.equal(jitterRes.accepted, false);

  // Impossible >120km/h teleport spike within 1.5s should be rejected
  const teleportRes = appendRecordingSample(
    jitterRes.session,
    { lat: 56.06, lng: 36.91, accuracy: 10, timestampMs: t1 + 1500 },
    filter
  );
  assert.equal(teleportRes.accepted, false);

  // Valid ~120m move should be accepted
  const validMove = appendRecordingSample(
    session,
    { lat: 56.0111, lng: 36.8504, accuracy: 7, ele_m: 165.5, timestampMs: t2 },
    new GPSFilter({ smoothingAlpha: 1, jitterRadiusM: 1 })
  );
  assert.equal(validMove.accepted, true);
  session = validMove.session;
  assert.ok(session.distance_m >= 100 && session.distance_m <= 160);
  assert.equal(session.elevation_gain_m, 4);
  assert.equal(session.points.length, 2);

  // Pause & resume should open a new segment when resumed and exclude paused minutes from elapsed duration
  const pausedAt = '2026-07-18T05:01:00.000Z';
  const resumedAt = '2026-07-18T05:06:00.000Z'; // 5 min pause
  const checkAt = '2026-07-18T05:07:00.000Z'; // total wall time 7 min, active 2 min
  session = pauseRecordingSession(session, pausedAt);
  assert.equal(session.status, 'paused');
  session = resumeRecordingSession(session, resumedAt);
  assert.equal(session.status, 'recording');
  assert.equal(session.segments.length, 2);
  assert.equal(getActiveRecordingDurationSeconds(session, Date.parse(checkAt)), 120);
  assert.equal(formatTrackElapsedClock(120), '02:00');
  assert.equal(formatTrackElapsedClock(3665), '1:01:05');

  // Add second point in second segment so track exports properly
  const seg2Move = appendRecordingSample(
    session,
    { lat: 56.0118, lng: 36.8511, accuracy: 6, timestampMs: Date.parse('2026-07-18T05:06:30.000Z') },
    new GPSFilter({ smoothingAlpha: 1, jitterRadiusM: 1 })
  );
  assert.equal(seg2Move.accepted, true);
  session = seg2Move.session;

  // Add fishing waypoint with depth note
  session = addRecordingWaypoint(session, {
    kind: 'dropoff',
    lat: 56.0118,
    lng: 36.8511,
    label: 'Свал на 6 м',
    depth_m: 6.2,
    note: 'Твёрдое дно с ракушкой',
    nowIso: '2026-07-18T05:06:40.000Z',
  });
  assert.equal(session.waypoints.length, 2);
  assert.ok(session.waypoints[1].note?.includes('глубина 6,2 м'));

  const geo = buildLiveRecordingGeoJson(session);
  assert.ok(geo.features.some((f) => f.properties.kind === 'live_waypoint'));
  assert.ok(geo.features.some((f) => f.properties.kind === 'live_head'));

  const track = finalizeRecordingSession(session, { nowIso: checkAt });
  assert.equal(track.name, 'От дамбы до бровки');
  assert.equal(track.duration_s, 120);
  assert.equal(track.waypoints.length, 2);

  // Round-trip via GPX 1.1 XML export -> parseGpxRouteTrack
  const xml = exportGpxTrackToXml(track);
  assert.ok(xml.includes('<gpx version="1.1"'));
  assert.ok(xml.includes('Свал на 6 м'));
  const reparsed = parseGpxRouteTrack(xml, { fileName: track.file_name });
  assert.equal(reparsed.ok, true);
  if (reparsed.ok) {
    assert.equal(reparsed.track.name, 'От дамбы до бровки');
    assert.equal(reparsed.track.waypoints.length, 2);
    assert.equal(reparsed.track.segments.length, 1);
    assert.ok(reparsed.track.distance_m >= 100);
  }
});

test('thermocline3d builds basin grid from measured bathymetry points and parametric fallback', () => {
  const summerIntel = analyzeBathymetryIntelligence({
    waterBody: baseWaterBody,
    depthPoints: sampleDepthPoints,
    prospectiveZones: sampleZones,
    weather: summerWeather,
    species: zanderSpecies,
    month: 7,
    regime: 'open_water',
    waterTempOverrideC: 22.0,
  });

  const grid = buildThermocline3dGrid({
    waterBody: baseWaterBody,
    depthPoints: sampleDepthPoints,
    profile: summerIntel.thermocline_profile,
    gridSize: 16,
  });

  assert.equal(grid.depths.length, 16 * 16);
  assert.equal(grid.hasMeasuredPoints, true);
  assert.equal(grid.soundings.length, sampleDepthPoints.length);
  for (let i = 0; i < grid.depths.length; i += 1) {
    assert.ok(grid.depths[i] >= 0.25 && grid.depths[i] <= grid.maxDepthM + 0.01);
  }
  assert.ok(grid.maxTempC > grid.minTempC);

  // Parametric fallback when no measured depth points exist
  const riverBody: WaterBody = {
    ...baseWaterBody,
    id: 'wb-river-fallback',
    type: 'river',
    max_depth_m: 6.5,
  };
  const fallbackGrid = buildThermocline3dGrid({
    waterBody: riverBody,
    depthPoints: [],
    profile: summerIntel.thermocline_profile,
    gridSize: 12,
  });
  assert.equal(fallbackGrid.depths.length, 12 * 12);
  assert.equal(fallbackGrid.hasMeasuredPoints, false);
  assert.equal(fallbackGrid.soundings.length, 0);
});

test('thermocline3d depth slice interpolation, world Y mapping, presets, and color ramp', () => {
  const summerIntel = analyzeBathymetryIntelligence({
    waterBody: baseWaterBody,
    depthPoints: sampleDepthPoints,
    prospectiveZones: sampleZones,
    weather: summerWeather,
    species: zanderSpecies,
    month: 7,
    regime: 'open_water',
    waterTempOverrideC: 22.0,
  });
  const profile = summerIntel.thermocline_profile;

  const ySurface = depthToWorldY(0, profile.max_depth_m, 3.2);
  const yBottom = depthToWorldY(profile.max_depth_m, profile.max_depth_m, 3.2);
  assert.ok(ySurface > yBottom);
  assert.equal(Number(ySurface.toFixed(2)), 1.6);
  assert.equal(Number(yBottom.toFixed(2)), -1.6);

  const surfaceSample = interpolateLayerAtDepth(profile, 0);
  const bottomSample = interpolateLayerAtDepth(profile, profile.max_depth_m);
  assert.ok(surfaceSample.tempC > bottomSample.tempC);
  assert.ok(surfaceSample.oxygenMgL >= bottomSample.oxygenMgL);

  const presets = buildDepthSlicePresets(profile, summerIntel.target_depth_band_m);
  assert.equal(presets[0].id, 'all');
  assert.equal(presets[0].depthM, null);
  assert.ok(presets.some((p) => p.kind === 'surface' && p.depthM === 0));
  assert.ok(presets.some((p) => p.kind === 'thermocline'));
  assert.ok(presets.some((p) => p.kind === 'bottom'));

  const bounds = getTemperatureScaleBounds(profile);
  const coldHex = temperatureToHex(bounds.minTempC, bounds.minTempC, bounds.maxTempC);
  const hotHex = temperatureToHex(bounds.maxTempC, bounds.minTempC, bounds.maxTempC);
  assert.match(coldHex, /^#[0-9a-f]{6}$/);
  assert.match(hotHex, /^#[0-9a-f]{6}$/);
  assert.notEqual(coldHex, hotHex);
});

test('seasonalThermocline wraps fractional months, formats Russian labels, and models winter-summer-turnover cycle', () => {
  assert.equal(wrapMonthPos(13.25), 1.25);
  assert.equal(Number(wrapMonthPos(0.5).toFixed(2)), 12.5);
  assert.equal(formatFractionalMonthRu(1.1), 'Январь · начало');
  assert.equal(formatFractionalMonthRu(7.5), 'Июль · середина');
  assert.equal(formatFractionalMonthRu(12.9), 'Декабрь · конец');

  const janTemp = estimateMonthlySurfaceWaterTempC({
    monthPos: 1.5,
    waterBodyType: 'reservoir',
    lat: 56.0,
    maxDepthM: 12.4,
  });
  const julTemp = estimateMonthlySurfaceWaterTempC({
    monthPos: 7.5,
    waterBodyType: 'reservoir',
    lat: 56.0,
    maxDepthM: 12.4,
  });
  assert.ok(janTemp < 3.5);
  assert.ok(julTemp > 18.0);

  const timeline = buildAnnualThermoclineTimeline({
    waterBody: baseWaterBody,
    depthPoints: sampleDepthPoints,
    prospectiveZones: sampleZones,
    weather: summerWeather,
    species: zanderSpecies,
  });

  assert.equal(timeline.months.length, 12);
  assert.ok(timeline.iceMonthsCount >= 2);
  assert.ok(timeline.stratifiedMonthsCount >= 2);
  assert.ok(timeline.peakSummerMonth >= 6 && timeline.peakSummerMonth <= 8);
  assert.ok(timeline.annualTempBounds.maxTempC - timeline.annualTempBounds.minTempC >= 12);

  // Verify fixed annual color scale stays locked inside 3D grid builder
  const winterSnap = evaluateSeasonalBathymetryIntel({
    waterBody: baseWaterBody,
    depthPoints: sampleDepthPoints,
    prospectiveZones: sampleZones,
    weather: summerWeather,
    species: zanderSpecies,
    monthPos: 1.5,
  });
  assert.equal(winterSnap.regime, 'ice');
  const winterGrid = buildThermocline3dGrid({
    waterBody: baseWaterBody,
    depthPoints: sampleDepthPoints,
    profile: winterSnap.intel.thermocline_profile,
    gridSize: 10,
    tempScaleOverride: timeline.annualTempBounds,
  });
  assert.equal(winterGrid.minTempC, timeline.annualTempBounds.minTempC);
  assert.equal(winterGrid.maxTempC, timeline.annualTempBounds.maxTempC);

  // Continuous fractional transition should shift water temperature smoothly
  const mayEarly = evaluateSeasonalBathymetryIntel({
    waterBody: baseWaterBody,
    depthPoints: sampleDepthPoints,
    prospectiveZones: sampleZones,
    weather: summerWeather,
    species: zanderSpecies,
    monthPos: 5.1,
  });
  const mayLate = evaluateSeasonalBathymetryIntel({
    waterBody: baseWaterBody,
    depthPoints: sampleDepthPoints,
    prospectiveZones: sampleZones,
    weather: summerWeather,
    species: zanderSpecies,
    monthPos: 5.9,
  });
  assert.ok(mayLate.surfaceTempC > mayEarly.surfaceTempC);
});

test('seasonalThermocline distinguishes flowing river mixing from stratified deep reservoir', () => {
  const riverBody: WaterBody = {
    ...baseWaterBody,
    id: 'wb-season-river',
    type: 'river',
    max_depth_m: 6.5,
  };
  const riverJuly = evaluateSeasonalBathymetryIntel({
    waterBody: riverBody,
    depthPoints: sampleDepthPoints,
    prospectiveZones: sampleZones,
    weather: summerWeather,
    species: zanderSpecies,
    monthPos: 7.5,
  });
  assert.equal(riverJuly.intel.thermocline_profile.status, 'mixing');
  assert.equal(riverJuly.intel.thermocline_profile.thermocline_depth_m, null);

  const lakeJuly = evaluateSeasonalBathymetryIntel({
    waterBody: baseWaterBody,
    depthPoints: sampleDepthPoints,
    prospectiveZones: sampleZones,
    weather: summerWeather,
    species: zanderSpecies,
    monthPos: 7.5,
  });
  assert.equal(lakeJuly.intel.thermocline_profile.status, 'stratified');
  assert.ok(lakeJuly.intel.thermocline_profile.thermocline_depth_m !== null);
});

test('hypsography builds monotonically decreasing cumulative curve, 100% area bands, volume, and thermocline share', () => {
  const summerIntel = analyzeBathymetryIntelligence({
    waterBody: baseWaterBody,
    depthPoints: sampleDepthPoints,
    prospectiveZones: sampleZones,
    weather: summerWeather,
    species: zanderSpecies,
    month: 7,
    regime: 'open_water',
    waterTempOverrideC: 22.0,
  });

  const hypso = buildHypsographicCurve({
    waterBody: { ...baseWaterBody, area_ha: 120 },
    depthPoints: sampleDepthPoints,
    profile: summerIntel.thermocline_profile,
    gridSize: 20,
  });

  assert.equal(hypso.totalAreaHa, 120);
  assert.ok(hypso.bands.length >= 3);
  const sumPct = hypso.bands.reduce((acc, b) => acc + b.areaPct, 0);
  assert.ok(sumPct >= 98.5 && sumPct <= 101.5, `Expected bands sum ~100%, got ${sumPct}`);

  assert.equal(hypso.curve[0].cumulativeAreaPct, 100);
  assert.equal(hypso.curve[hypso.curve.length - 1].cumulativeAreaPct, 0);
  for (let i = 1; i < hypso.curve.length; i += 1) {
    assert.ok(hypso.curve[i].cumulativeAreaPct <= hypso.curve[i - 1].cumulativeAreaPct + 0.01);
  }

  assert.ok(hypso.meanDepthM > 0 && hypso.meanDepthM <= hypso.maxDepthM);
  assert.ok(hypso.volumeMlnM3 > 0);
  assert.ok(
    hypso.thermoclineSubmergedAreaPct !== null &&
      hypso.thermoclineSubmergedAreaPct >= 0 &&
      hypso.thermoclineSubmergedAreaPct <= 100
  );
  assert.equal(hypso.hasMeasuredPoints, true);
});

test('castLineSlice computes chord endpoints, cross-section profiles, presets, and steepest break edges', () => {
  const summerIntel = analyzeBathymetryIntelligence({
    waterBody: baseWaterBody,
    depthPoints: sampleDepthPoints,
    prospectiveZones: sampleZones,
    weather: summerWeather,
    species: zanderSpecies,
    month: 7,
    regime: 'open_water',
    waterTempOverrideC: 22.0,
  });

  const grid = buildThermocline3dGrid({
    waterBody: baseWaterBody,
    depthPoints: sampleDepthPoints,
    profile: summerIntel.thermocline_profile,
    gridSize: 20,
  });

  const presets = getCastLinePresets(grid);
  assert.ok(presets.length >= 4);
  assert.equal(presets[0].id, 'pit');

  const weEndpoints = computeCastLineEndpoints(grid.halfSpan, { azimuthDeg: 90, offsetNorm: 0 });
  assert.ok(weEndpoints.startWorld.x < 0 && weEndpoints.endWorld.x > 0);

  const snSection = computeCastLineCrossSection(
    grid,
    { azimuthDeg: 0, offsetNorm: 0 },
    summerIntel.thermocline_profile,
    30
  );
  const pitSection = computeCastLineCrossSection(
    grid,
    presets[0].spec,
    summerIntel.thermocline_profile,
    30
  );

  assert.equal(snSection.samples.length, 31);
  assert.ok(snSection.lengthM > 0);
  assert.ok(pitSection.maxDepthM >= snSection.maxDepthM - 0.5);
  assert.ok(pitSection.recommendedJigLabel.includes('г'));
  for (const s of pitSection.samples) {
    assert.ok(s.depthM >= 0.1 && s.depthM <= grid.maxDepthM + 0.05);
  }
});

test('iceSafety models Stefan-Ashton snow insulation, current/structure factors, and load verdicts', () => {
  const calmLake = {
    ...baseWaterBody,
    type: 'lake' as const,
    connected_to: null,
  };
  const river = {
    ...baseWaterBody,
    type: 'river' as const,
    connected_to: 'volga',
  };

  const coldDays = Array(7).fill(-12);
  const labels = coldDays.map((_, i) => `Д${i + 1}`);
  const dates = coldDays.map(() => null);

  const bareResult = simulateIceGrowthAndSafety({
    waterBody: calmLake,
    inputs: {
      initialIceCm: 6,
      snowDepthCm: 0,
      snowDensity: 'fluffy',
      iceStructure: 'clear',
      flowCondition: 'calm',
      forecastDays: 7,
      dailyTempsC: coldDays,
      dayLabels: labels,
      dayDates: dates,
      dataSourceLabel: 'test',
    },
  });

  const snowResult = simulateIceGrowthAndSafety({
    waterBody: calmLake,
    inputs: {
      initialIceCm: 6,
      snowDepthCm: 25,
      snowDensity: 'fluffy',
      iceStructure: 'clear',
      flowCondition: 'calm',
      forecastDays: 7,
      dailyTempsC: coldDays,
      dayLabels: labels,
      dayDates: dates,
      dataSourceLabel: 'test',
    },
  });

  // Heavy fluffy snow severely slows ice growth compared to bare clear ice
  assert.ok(bareResult.finalRawIceCm > snowResult.finalRawIceCm + 6);
  assert.ok(bareResult.finalEffectiveIceCm >= 15);
  assert.equal(bareResult.loads.find((l) => l.id === 'solo')?.status, 'allowed');
  assert.equal(snowResult.hasSnowInsulation, true);
  assert.ok(snowResult.warnings.length >= 1);

  // Flowing river and white snow ice yield much lower effective bearing thickness
  const weakRiverResult = simulateIceGrowthAndSafety({
    waterBody: river,
    inputs: {
      initialIceCm: 14,
      snowDepthCm: 4,
      snowDensity: 'compacted',
      iceStructure: 'white_snow',
      flowCondition: 'strong_current',
      forecastDays: 7,
      dailyTempsC: Array(7).fill(-5),
      dayLabels: labels,
      dayDates: dates,
      dataSourceLabel: 'test',
    },
  });

  assert.ok(weakRiverResult.combinedSafetyFactor < 0.5);
  assert.equal(weakRiverResult.safetyLevel, 'danger');
  assert.equal(weakRiverResult.loads.find((l) => l.id === 'group')?.status, 'forbidden');
});

test('iceSafety handles thaw melting snow before ice, spring softening, and hourly weather defaults', () => {
  const thawWithSnow = simulateIceGrowthAndSafety({
    waterBody: baseWaterBody,
    inputs: {
      initialIceCm: 18,
      snowDepthCm: 10,
      snowDensity: 'wet',
      iceStructure: 'layered',
      flowCondition: 'calm',
      forecastDays: 7,
      dailyTempsC: [4, 4, 4, 4, 4, 4, 4],
      dayLabels: ['Д1', 'Д2', 'Д3', 'Д4', 'Д5', 'Д6', 'Д7'],
      dayDates: Array(7).fill(null),
      dataSourceLabel: 'test',
    },
  });

  assert.equal(thawWithSnow.isThawing, true);
  assert.ok(thawWithSnow.finalSnowCm < 10);
  assert.ok(thawWithSnow.finalRawIceCm < 18);
  assert.ok(thawWithSnow.springSofteningFactor < 0.7);
  assert.ok(thawWithSnow.warnings.some((w) => /оттепел/i.test(w)));

  const winterDefaults = deriveDefaultIceInputs({
    waterBody: { ...baseWaterBody, type: 'lake', connected_to: null },
    weather: {
      ...summerWeather,
      air_temp_c: -8,
      avg_air_temp_7d_c: -10,
      avg_air_temp_14d_c: -7,
      hourly: [
        { time: '2026-01-10T06:00', temp_c: -12, pressure_hpa: 1015, wind_speed_ms: 2, wind_direction_deg: 0, cloud_cover_pct: 50, precipitation_mm: 0 },
        { time: '2026-01-10T18:00', temp_c: -8, pressure_hpa: 1015, wind_speed_ms: 2, wind_direction_deg: 0, cloud_cover_pct: 50, precipitation_mm: 0 },
        { time: '2026-01-11T12:00', temp_c: -6, pressure_hpa: 1014, wind_speed_ms: 3, wind_direction_deg: 90, cloud_cover_pct: 70, precipitation_mm: 0 },
      ],
    },
    forecast: null,
    forecastDays: 7,
    now: new Date('2026-01-10T09:00:00Z'),
  });

  assert.equal(winterDefaults.dailyTempsC.length, 7);
  assert.equal(winterDefaults.dailyTempsC[0], -10);
  assert.equal(winterDefaults.dailyTempsC[1], -6);
  assert.ok(winterDefaults.initialIceCm > 5);
});

test('seasonalIce builds 36 hydrological decades, reflects latitude/flow/snow regimes, and orders milestones', () => {
  assert.equal(getHydroDecadeIndexFromDate(new Date('2026-10-05T12:00:00Z')), 0);
  assert.equal(getHydroDecadeIndexFromDate(new Date('2026-01-15T12:00:00Z')), 10);
  assert.equal(getHydroDecadeIndexFromDate(new Date('2026-09-25T12:00:00Z')), 35);

  const northernLake = {
    ...baseWaterBody,
    type: 'lake' as const,
    connected_to: null,
    center: { lat: 60.2, lng: 30.3 },
  };
  const southernPond = {
    ...baseWaterBody,
    type: 'pond' as const,
    connected_to: null,
    center: { lat: 46.5, lng: 48.0 },
  };
  const centralRiver = {
    ...baseWaterBody,
    type: 'river' as const,
    connected_to: 'oka',
    center: { lat: 55.7, lng: 37.6 },
  };
  const centralLake = {
    ...baseWaterBody,
    type: 'lake' as const,
    connected_to: null,
    center: { lat: 55.7, lng: 37.6 },
  };

  const northTl = buildSeasonalIceTimeline({ waterBody: northernLake, weather: null, snowRegime: 'normal' });
  const southTl = buildSeasonalIceTimeline({ waterBody: southernPond, weather: null, snowRegime: 'normal' });
  const riverTl = buildSeasonalIceTimeline({ waterBody: centralRiver, weather: null, snowRegime: 'normal' });
  const lowSnowTl = buildSeasonalIceTimeline({ waterBody: centralLake, weather: null, snowRegime: 'low' });
  const heavySnowTl = buildSeasonalIceTimeline({ waterBody: centralLake, weather: null, snowRegime: 'heavy' });

  assert.equal(northTl.decades.length, 36);
  assert.equal(northTl.decades[0].shortLabel, 'Окт I');
  assert.equal(northTl.decades[35].shortLabel, 'Сен III');

  // Latitude contrast: northern lake freezes thicker and longer than southern Astrakhan water
  assert.ok(northTl.maxRawIceCm > southTl.maxRawIceCm + 20);
  assert.ok(northTl.totalIceDecades > southTl.totalIceDecades);

  // Flow contrast: flowing river yields significantly weaker effective ice than calm lake
  assert.ok(lowSnowTl.maxEffectiveIceCm > riverTl.maxEffectiveIceCm);

  // Snow insulation contrast: heavy snow accumulates more snow and grows thinner ice
  assert.ok(heavySnowTl.maxSnowCm > lowSnowTl.maxSnowCm + 15);
  assert.ok(lowSnowTl.maxRawIceCm > heavySnowTl.maxRawIceCm);

  // Milestones strictly ordered for Central Russia lake
  assert.ok(lowSnowTl.freezeUpIndex !== null);
  assert.ok(lowSnowTl.peakIceIndex !== null && lowSnowTl.peakIceIndex > lowSnowTl.freezeUpIndex!);
  assert.ok(lowSnowTl.iceFreeIndex !== null && lowSnowTl.iceFreeIndex > lowSnowTl.peakIceIndex!);
});

test('groundbaitCalc normalizes fractions to 100%, responds to water temp/flow, and scales linearly', () => {
  const targets: GroundbaitTargetId[] = ['bream', 'roach', 'carp', 'crucian', 'bleak', 'predator_note'];
  const flows: GroundbaitFlow[] = ['calm', 'mild', 'strong'];
  const temps = [2, 8, 16, 24];

  for (const targetId of targets) {
    for (const waterFlow of flows) {
      for (const waterTempC of temps) {
        const defaults = deriveDefaultGroundbaitInputs({
          waterBody: waterFlow === 'strong' ? baseRiverBody : baseWaterBody,
          waterTempC,
          month: waterTempC <= 4 ? 1 : waterTempC <= 10 ? 4 : waterTempC <= 19 ? 9 : 7,
        });
        const recipe = calculateGroundbaitRecipe({
          ...defaults,
          targetId,
          waterFlow,
          waterTempC,
          dryMixKg: 1.5,
        });
        const sumPct = recipe.fractions.reduce((acc, f) => acc + f.sharePct, 0);
        assert.equal(sumPct, 100, `Fractions sum for ${targetId}/${waterFlow}/${waterTempC}C must be 100%`);
        assert.ok(recipe.aromas.length >= 3, 'Should provide at least 3 aroma recommendations');
        assert.ok(recipe.mixingSteps.length >= 4, 'Should provide bankside mixing steps');
      }
    }
  }

  // Cold water vs warm water contrast for bream
  const coldBream = calculateGroundbaitRecipe({
    targetId: 'bream',
    season: 'winter',
    waterTempC: 4,
    dryMixKg: 1,
    waterFlow: 'calm',
    depthM: 5,
    clarity: 'clear',
    sessionHours: 4,
    method: 'feeder',
  });
  const warmBream = calculateGroundbaitRecipe({
    targetId: 'bream',
    season: 'summer',
    waterTempC: 22,
    dryMixKg: 1,
    waterFlow: 'calm',
    depthM: 5,
    clarity: 'moderate',
    sessionHours: 4,
    method: 'feeder',
  });

  const frac = (r: typeof coldBream, id: string) => r.fractions.find((f) => f.id === id)?.sharePct ?? 0;
  assert.ok(frac(coldBream, 'coarse') < frac(warmBream, 'coarse'), 'Cold water must reduce coarse fraction');
  assert.ok(coldBream.aromaTotalMl < warmBream.aromaTotalMl, 'Cold water must reduce aroma dosage');
  assert.ok(
    frac(coldBream, 'animal') + frac(coldBream, 'soil') > frac(warmBream, 'animal') + frac(warmBream, 'soil'),
    'Cold water must increase animal/soil share'
  );

  // River strong flow contrast vs calm lake
  const strongFlowBream = calculateGroundbaitRecipe({
    targetId: 'bream',
    season: 'summer',
    waterTempC: 20,
    dryMixKg: 1,
    waterFlow: 'strong',
    depthM: 5,
    clarity: 'moderate',
    sessionHours: 4,
    method: 'feeder',
  });
  assert.ok(
    frac(strongFlowBream, 'soil') > frac(warmBream, 'soil'),
    'Strong flow must add soil/clay ballast'
  );
  assert.ok(strongFlowBream.waterMl >= warmBream.waterMl, 'Strong flow should bind with at least as much water');

  // Dry mix weight scaling 1 -> 3 kg
  const carp1Inputs = {
    targetId: 'carp' as const,
    season: 'summer' as const,
    waterTempC: 22,
    dryMixKg: 1,
    waterFlow: 'calm' as const,
    depthM: 3,
    clarity: 'moderate' as const,
    sessionHours: 5,
    method: 'flat_method' as const,
  };
  const carp3Inputs = {
    ...carp1Inputs,
    dryMixKg: 3,
  };
  const carp1kg = calculateGroundbaitRecipe(carp1Inputs);
  const carp3kg = calculateGroundbaitRecipe(carp3Inputs);
  assert.ok(carp3kg.waterMl > carp1kg.waterMl * 2.7);
  assert.ok(carp3kg.animalG >= carp1kg.animalG * 2.7);
  assert.ok(carp3kg.aromaTotalMl > carp1kg.aromaTotalMl * 2.5);

  // Species ID mapping
  assert.equal(mapFishIdToGroundbaitTarget('bream'), 'bream');
  assert.equal(mapFishIdToGroundbaitTarget('лещ'), 'bream');
  assert.equal(mapFishIdToGroundbaitTarget('sazan'), 'carp');
  assert.equal(mapFishIdToGroundbaitTarget('pike'), 'predator_note');
  assert.equal(mapFishIdToGroundbaitTarget('плотва'), 'roach');

  // Formatted copy text
  const copyText = buildGroundbaitCopyText(carp3Inputs, carp3kg, 'Истринское водохранилище');
  assert.match(copyText, /Истринское водохранилище/);
  assert.match(copyText, /22°C/);
  assert.match(copyText, /3000 г|3 кг|3\.0 кг/);
  assert.match(copyText, /Арома|Ароматиз/i);
});

test('hourlyHydrology builds 24 hourly points, reflects thermal inertia and ice dampening, and detects distinct peaks', () => {
  const summerDate = new Date(2026, 6, 15, 10, 0, 0); // 15 July 2026 10:00 local
  const pad = (n: number) => String(n).padStart(2, '0');
  const summerHourly = Array.from({ length: 24 }, (_, h) => ({
    time: `2026-07-15T${pad(h)}:00`,
    temp_c: 19 + 7 * Math.sin(((h - 8) / 24) * Math.PI * 2),
    pressure_hpa: 1012 + 3 * Math.sin(((h - 4) / 24) * Math.PI * 2),
    wind_speed_ms: 2.8,
    wind_direction_deg: 210,
    cloud_cover_pct: 30,
    shortwave_radiation_wm2: h >= 5 && h <= 20 ? Math.max(0, 620 * Math.sin(((h - 5) / 15) * Math.PI)) : 0,
    precipitation_mm: 0,
  }));

  const summerWeather: WeatherSnapshot = {
    lat: 56.01,
    lng: 36.85,
    captured_at: summerDate.toISOString(),
    pressure_hpa: 1015,
    pressure_mmhg: 761,
    pressure_trend: 'steady',
    air_temp_c: 22.5,
    water_temp_c: 20.4,
    wind_speed_ms: 2.8,
    wind_direction_deg: 210,
    wind_direction_label: 'ЮЗ',
    cloud_cover_pct: 30,
    precipitation_mm: 0,
    moon_phase: 'Растущая луна',
    moon_illumination: 45,
    hourly: summerHourly,
    source: 'open-meteo',
  };

  const shallowPond: WaterBody = {
    ...baseWaterBody,
    id: 'wb-test-pond',
    type: 'pond',
    avg_depth_m: 1.4,
    max_depth_m: 2.3,
  };

  const deepDay = buildHourlyHydrologyDay({
    waterBody: baseWaterBody,
    species: zanderSpecies,
    weather: summerWeather,
    now: summerDate,
  });
  const pondDay = buildHourlyHydrologyDay({
    waterBody: shallowPond,
    species: zanderSpecies,
    weather: summerWeather,
    now: summerDate,
  });

  // Strict 24-hour structure and exact Open-Meteo source matching
  assert.equal(deepDay.points.length, 24);
  assert.equal(deepDay.points[0].label, '00:00');
  assert.equal(deepDay.points[23].label, '23:00');
  assert.equal(deepDay.points[10].isCurrentHour, true);
  assert.equal(deepDay.points[9].isPast, true);
  assert.equal(deepDay.dataQuality, 'hourly');
  assert.equal(deepDay.points[6].pressureHpa, Number(summerHourly[6].pressure_hpa.toFixed(1)));

  // Shallow pond must have wider diurnal water temperature swing than deep reservoir
  const deepSpan = deepDay.waterTempMaxC - deepDay.waterTempMinC;
  const pondSpan = pondDay.waterTempMaxC - pondDay.waterTempMinC;
  assert.ok(pondSpan > deepSpan, `Expected pond swing (${pondSpan}) > reservoir swing (${deepSpan})`);
  assert.ok(pondSpan >= 1.0, 'Expected realistic diurnal warming on shallow summer pond');

  // Distinct, ordered activity peak windows (>= 3h apart)
  assert.ok(deepDay.peaks.length >= 1 && deepDay.peaks.length <= 3);
  for (let i = 1; i < deepDay.peaks.length; i++) {
    assert.ok(deepDay.peaks[i].peakHour - deepDay.peaks[i - 1].peakHour >= 3);
  }
  const peakHours = deepDay.points.filter((p) => p.isPeak);
  assert.equal(peakHours.length, deepDay.peaks.length);
  assert.ok(peakHours.every((p) => Boolean(p.peakReason)));

  // Winter ice regime buffers water temperature tightly and never drops below 0.2C
  const winterDate = new Date(2026, 11, 25, 9, 0, 0);
  const winterWeather: WeatherSnapshot = {
    ...summerWeather,
    captured_at: winterDate.toISOString(),
    air_temp_c: -8,
    water_temp_c: 1.4,
    pressure_hpa: 1022,
    pressure_mmhg: 767,
    pressure_delta_6h: 5.2,
    pressure_trend: 'rising',
    hourly: undefined,
  };
  const winterDay = buildHourlyHydrologyDay({
    waterBody: baseWaterBody,
    species: zanderSpecies,
    weather: winterWeather,
    now: winterDate,
  });
  assert.equal(winterDay.isIceRegime, true);
  assert.equal(winterDay.dataQuality, 'modeled');
  assert.equal(winterDay.points.length, 24);
  assert.ok(winterDay.waterTempMinC >= 0.2);
  assert.ok(winterDay.waterTempMaxC - winterDay.waterTempMinC <= 0.8);
  assert.ok(winterDay.peaks.length >= 1);
});

test('tackleCalc scales strength by trophy/cover/flow, enforces weak-link and bite-proof leaders, and computes rod test', () => {
  const lightSpin = calculateTackleSetup({
    technique: 'spinning',
    fishClass: 'predator_soft',
    trophyWeightKg: 1.0,
    lineType: 'braid',
    cover: 'clean',
    flow: 'calm',
    clarity: 'clear',
    rigWeightG: 8,
  });
  const heavyPike = calculateTackleSetup({
    technique: 'spinning',
    fishClass: 'predator_toothy',
    trophyWeightKg: 8.0,
    lineType: 'braid',
    cover: 'snags_rocks',
    flow: 'strong',
    clarity: 'moderate',
    rigWeightG: 32,
  });

  // Trophy weight + snags + strong flow strictly increases main line breaking load & rod power
  assert.ok(heavyPike.mainLine.recommendedKg > lightSpin.mainLine.recommendedKg * 1.8);
  assert.ok(heavyPike.rod.testMaxG > lightSpin.rod.testMaxG);
  assert.ok(heavyPike.mainLine.peRange && lightSpin.mainLine.peRange);

  // Toothy predator always receives bite-proof leader
  assert.equal(heavyPike.leader.isBiteProof, true);
  assert.equal(heavyPike.leader.material, 'steel_titan');

  // Feeder weak-link rule: hooklength strictly weaker than effective knot strength of main line
  const feederBream = calculateTackleSetup({
    technique: 'feeder',
    fishClass: 'peaceful_cautious',
    trophyWeightKg: 2.0,
    lineType: 'braid',
    cover: 'clean',
    flow: 'mild',
    clarity: 'clear',
    rigWeightG: 60,
  });
  assert.equal(feederBream.leader.isBiteProof, false);
  assert.ok(
    feederBream.leader.recommendedKg < feederBream.mainLine.effectiveOnKnotKg,
    'Feeder leader must be strictly weaker than main line knot strength'
  );
  assert.ok(feederBream.drag.recommendedKg < feederBream.leader.recommendedKg);
  assert.ok(feederBream.rod.testMaxG >= 75);

  // Carp rod returns lb test curve
  const carpSetup = calculateTackleSetup({
    technique: 'carp',
    fishClass: 'carp_trophy',
    trophyWeightKg: 12.0,
    lineType: 'mono',
    cover: 'snags_rocks',
    flow: 'calm',
    clarity: 'moderate',
    rigWeightG: 100,
  });
  assert.ok(carpSetup.rod.carpTestLb && carpSetup.rod.carpTestLb.includes('lb'));
  assert.equal(carpSetup.mainLine.peRange, null);
  assert.equal(carpSetup.chainBars.length, 4);

  // Defaults adapt to river vs reservoir
  const riverDefaults = inferTackleDefaults({ waterBody: baseRiverBody, species: zanderSpecies, month: 7 });
  assert.equal(riverDefaults.flow, 'strong');
  assert.equal(riverDefaults.cover, 'snags_rocks');

  // Copy text formatting
  const copy = buildTackleCopyText(
    {
      technique: 'spinning',
      fishClass: 'predator_toothy',
      trophyWeightKg: 8.0,
      lineType: 'braid',
      cover: 'snags_rocks',
      flow: 'strong',
      clarity: 'moderate',
      rigWeightG: 32,
    },
    heavyPike,
    'Истринское водохранилище'
  );
  assert.match(copy, /Истринское водохранилище/);
  assert.match(copy, /Основа:/);
  assert.match(copy, /Поводок:/);
  assert.match(copy, /Удилище:/);
  assert.match(copy, /Фрикцион:/);
});

test('lureAdvisor adapts lure class, dynamic weight, and color palette to depth, clarity, and flow', () => {
  const deepStrongMurky = recommendLuresByConditions({
    clarity: 'murky',
    depthM: 9.5,
    flow: 'strong',
    predator: 'zander',
    familyFilter: 'all',
    month: 10,
  });

  const shallowClearStill = recommendLuresByConditions({
    clarity: 'clear',
    depthM: 1.5,
    flow: 'still',
    predator: 'perch',
    familyFilter: 'all',
    month: 7,
  });

  assert.equal(deepStrongMurky.familyScores.length, 3);
  assert.equal(deepStrongMurky.recommendations.length, 5);
  assert.ok(
    deepStrongMurky.recommendations[0].score < 99,
    'Top lure score should not saturate at 99%'
  );
  assert.ok(
    new Set(deepStrongMurky.familyScores.map((f) => f.score)).size >= 2,
    'Family scores should meaningfully differentiate under deep strong murky conditions'
  );
  assert.ok(
    deepStrongMurky.recommendations[0].weightRangeG[1] > shallowClearStill.recommendations[0].weightRangeG[1],
    'Deep strong current must recommend heavier weights than shallow still water'
  );
  assert.ok(
    deepStrongMurky.primaryColors.some((c) => /firetiger|кислот/i.test(c.label)),
    'Murky water must recommend high-contrast / chartreuse palette'
  );
  assert.ok(
    shallowClearStill.primaryColors.some((c) => /серебр|натурал|прозрач/i.test(c.label)),
    'Clear shallow water must recommend natural / translucent palette'
  );

  // Filter returns only selected family
  const wobblersOnly = recommendLuresByConditions({
    clarity: 'clear',
    depthM: 2.0,
    flow: 'mild',
    predator: 'pike',
    familyFilter: 'wobbler',
    month: 6,
  });
  assert.ok(wobblersOnly.recommendations.length > 0);
  assert.ok(wobblersOnly.recommendations.every((r) => r.family === 'wobbler'));

  // River defaults pick mild/strong flow and pull depth/clarity from water body
  const riverDefaults = inferLureAdvisorDefaults({
    waterBody: baseRiverBody,
    species: zanderSpecies,
    month: 9,
  });
  assert.equal(riverDefaults.predator, 'zander');
  assert.equal(riverDefaults.clarity, 'moderate');
  assert.ok(riverDefaults.flow === 'mild' || riverDefaults.flow === 'strong');
  assert.equal(riverDefaults.depthM, 3.0);

  // Copy text includes water body name, top family, and top lure
  const copy = buildLureAdvisorCopyText(
    {
      clarity: 'murky',
      depthM: 9.5,
      flow: 'strong',
      predator: 'zander',
      familyFilter: 'all',
      month: 10,
    },
    deepStrongMurky,
    'Тестовая река'
  );
  assert.match(copy, /Тестовая река/);
  assert.match(copy, /Лучший класс:/);
  assert.match(copy, /Топ приманок:/);
});

test('server security allowlist permits trusted HTTPS APIs and blocks SSRF targets and unbounded caches', () => {
  assert.equal(
    isAllowedUpstreamUrl('https://api.open-meteo.com/v1/forecast?latitude=56&longitude=36'),
    true
  );
  assert.equal(
    isAllowedUpstreamUrl('https://nominatim.openstreetmap.org/search?q=istra'),
    true
  );
  assert.equal(
    isAllowedUpstreamUrl('https://overpass-api.de/api/interpreter'),
    true
  );

  // Block non-HTTPS, unknown hosts, loopback, private LAN, and cloud metadata endpoints
  assert.equal(isAllowedUpstreamUrl('http://api.open-meteo.com/v1/forecast'), false);
  assert.equal(isAllowedUpstreamUrl('https://evil.example.com/hook'), false);
  assert.equal(isAllowedUpstreamUrl('https://127.0.0.1:8080/admin'), false);
  assert.equal(isAllowedUpstreamUrl('https://localhost/internal'), false);
  assert.equal(isAllowedUpstreamUrl('https://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isAllowedUpstreamUrl('https://10.0.0.5/secret'), false);
  assert.equal(isAllowedUpstreamUrl('https://192.168.1.1/status'), false);
  assert.equal(isAllowedUpstreamUrl('https://user:pass@api.open-meteo.com/v1/forecast'), false);

  // Bounded cache evicts oldest entries cleanly
  const cache = new Map<string, number>();
  setBoundedCacheEntry(cache, 'a', 1, 2);
  setBoundedCacheEntry(cache, 'b', 2, 2);
  setBoundedCacheEntry(cache, 'c', 3, 2);
  assert.equal(cache.size, 2);
  assert.equal(cache.has('a'), false);
  assert.equal(cache.get('b'), 2);
  assert.equal(cache.get('c'), 3);
});




