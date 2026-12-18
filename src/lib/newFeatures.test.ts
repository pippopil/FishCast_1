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
