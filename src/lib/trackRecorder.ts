import { haversineMeters } from './fishLogic';
import { GPSFilter } from './geolocation';
import type {
  GpxRouteTrack,
  GpxTrackPoint,
  LiveRecordingSession,
  LiveRecordingWaypoint,
  MapBbox,
  WaypointKind,
} from './types';

export const WAYPOINT_KIND_META: Record<
  WaypointKind,
  { label: string; shortLabel: string; color: string; descPrefix: string }
> = {
  hole: {
    label: 'Лунка',
    shortLabel: 'Лунка',
    color: '#0284C7',
    descPrefix: 'Перспективная лунка / точка заброса',
  },
  dropoff: {
    label: 'Бровка / яма',
    shortLabel: 'Бровка',
    color: '#7C3AED',
    descPrefix: 'Перепад глубин',
  },
  snag: {
    label: 'Коряга',
    shortLabel: 'Коряга',
    color: '#D97706',
    descPrefix: 'Зацеп / подводное укрытие',
  },
  catch: {
    label: 'Улов / поклёвка',
    shortLabel: 'Улов',
    color: '#0D9488',
    descPrefix: 'Точка поклёвки или поимки',
  },
  parking: {
    label: 'Парковка / выход',
    shortLabel: 'Старт',
    color: '#475569',
    descPrefix: 'Точка выхода или стоянки',
  },
  start: {
    label: 'Старт маршрута',
    shortLabel: 'Старт',
    color: '#0EA5E9',
    descPrefix: 'Начало маршрута',
  },
};

export function formatTrackElapsedClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getActiveRecordingDurationSeconds(
  session: LiveRecordingSession,
  nowMs: number = Date.now()
): number {
  const startMs = Date.parse(session.started_at);
  if (!Number.isFinite(startMs)) return 0;
  const extraPauseMs =
    session.status === 'paused' && session.last_paused_at
      ? Math.max(0, nowMs - Date.parse(session.last_paused_at))
      : 0;
  return Math.max(0, Math.round((nowMs - startMs - session.paused_total_ms - extraPauseMs) / 1000));
}

export function createRecordingSession(params?: {
  name?: string;
  startPoint?: { lat: number; lng: number; accuracy?: number | null; ele_m?: number | null };
  nowIso?: string;
}): LiveRecordingSession {
  const nowIso = params?.nowIso ?? new Date().toISOString();
  const dateObj = new Date(nowIso);
  const timeStampLabel = `${String(dateObj.getHours()).padStart(2, '0')}:${String(
    dateObj.getMinutes()
  ).padStart(2, '0')}`;
  const defaultName = `Выезд ${dateObj.toLocaleDateString('ru-RU')} ${timeStampLabel}`;

  const segments: [number, number][][] = [[]];
  const points: GpxTrackPoint[] = [];
  const waypoints: LiveRecordingWaypoint[] = [];

  if (params?.startPoint) {
    const { lat, lng, ele_m = null } = params.startPoint;
    segments[0].push([lng, lat]);
    points.push({ lat, lng, ele_m, time: nowIso });
    waypoints.push({
      id: `wpt-start-${Date.now()}`,
      kind: 'start',
      label: 'Старт',
      lat,
      lng,
      ele_m,
      depth_m: null,
      note: 'Начало записи маршрута',
      created_at: nowIso,
    });
  }

  return {
    id: `live-track-${Date.now()}`,
    name: params?.name?.trim() || defaultName,
    status: 'recording',
    started_at: nowIso,
    paused_total_ms: 0,
    last_paused_at: null,
    distance_m: 0,
    elevation_gain_m: 0,
    max_speed_kmh: 0,
    current_speed_kmh: 0,
    last_accuracy_m: params?.startPoint?.accuracy ?? null,
    last_sample_at: params?.startPoint ? nowIso : null,
    segments,
    points,
    waypoints,
  };
}

export function appendRecordingSample(
  session: LiveRecordingSession,
  sample: {
    lat: number;
    lng: number;
    accuracy?: number | null;
    ele_m?: number | null;
    timestampMs?: number;
  },
  gpsFilter?: GPSFilter,
  options?: { minDistanceM?: number }
): { session: LiveRecordingSession; accepted: boolean } {
  if (session.status !== 'recording') {
    return { session, accepted: false };
  }

  const acc = typeof sample.accuracy === 'number' && Number.isFinite(sample.accuracy) ? sample.accuracy : null;
  if (acc !== null && acc > 120) {
    // Discard coarse jumps while keeping last_accuracy_m updated so user sees signal quality
    return {
      session: { ...session, last_accuracy_m: Math.round(acc) },
      accepted: false,
    };
  }

  const tsMs = sample.timestampMs ?? Date.now();
  const sampleIso = new Date(tsMs).toISOString();
  const filterRes = gpsFilter
    ? gpsFilter.addPoint({ lat: sample.lat, lng: sample.lng, accuracy_m: acc ?? 12, timestamp: tsMs })
    : null;
  if (filterRes?.rejected) {
    return {
      session: {
        ...session,
        last_accuracy_m: acc !== null ? Math.round(acc) : session.last_accuracy_m,
      },
      accepted: false,
    };
  }
  const filtered = filterRes ? filterRes.coords : { lat: sample.lat, lng: sample.lng };

  const prevPoint = session.points[session.points.length - 1];
  const minDist = options?.minDistanceM ?? 4;

  if (prevPoint) {
    const stepDist = haversineMeters(
      { lat: prevPoint.lat, lng: prevPoint.lng },
      { lat: filtered.lat, lng: filtered.lng }
    );
    if (stepDist < minDist) {
      return {
        session: {
          ...session,
          last_accuracy_m: acc !== null ? Math.round(acc) : session.last_accuracy_m,
          current_speed_kmh: 0,
        },
        accepted: false,
      };
    }

    const prevTimeMs = prevPoint.time ? Date.parse(prevPoint.time) : tsMs - 3000;
    const dtSec = Math.max(0.5, (tsMs - prevTimeMs) / 1000);
    const speedKmh = Math.min(130, Number(((stepDist / dtSec) * 3.6).toFixed(1)));

    // Reject impossible teleport (> 120 km/h spike within 2 sec from noisy cell jump)
    if (stepDist > 400 && dtSec < 5) {
      return { session, accepted: false };
    }

    let elevDelta = 0;
    if (
      typeof sample.ele_m === 'number' &&
      Number.isFinite(sample.ele_m) &&
      typeof prevPoint.ele_m === 'number' &&
      Number.isFinite(prevPoint.ele_m)
    ) {
      const diff = sample.ele_m - prevPoint.ele_m;
      if (diff > 1.2 && diff < 80) {
        elevDelta = diff;
      }
    }

    const nextSegments = session.segments.map((seg) => [...seg]);
    if (nextSegments.length === 0) nextSegments.push([]);
    nextSegments[nextSegments.length - 1].push([filtered.lng, filtered.lat]);

    return {
      accepted: true,
      session: {
        ...session,
        distance_m: Math.round(session.distance_m + stepDist),
        elevation_gain_m: Math.round(session.elevation_gain_m + elevDelta),
        current_speed_kmh: speedKmh,
        max_speed_kmh: Math.max(session.max_speed_kmh, speedKmh),
        last_accuracy_m: acc !== null ? Math.round(acc) : session.last_accuracy_m,
        last_sample_at: sampleIso,
        segments: nextSegments,
        points: [
          ...session.points,
          {
            lat: filtered.lat,
            lng: filtered.lng,
            ele_m: typeof sample.ele_m === 'number' ? Number(sample.ele_m.toFixed(1)) : null,
            time: sampleIso,
          },
        ],
      },
    };
  }

  // First point of session
  const nextSegments = session.segments.length > 0 ? session.segments.map((seg) => [...seg]) : [[]];
  nextSegments[nextSegments.length - 1].push([filtered.lng, filtered.lat]);

  return {
    accepted: true,
    session: {
      ...session,
      last_accuracy_m: acc !== null ? Math.round(acc) : session.last_accuracy_m,
      last_sample_at: sampleIso,
      segments: nextSegments,
      points: [
        {
          lat: filtered.lat,
          lng: filtered.lng,
          ele_m: typeof sample.ele_m === 'number' ? Number(sample.ele_m.toFixed(1)) : null,
          time: sampleIso,
        },
      ],
    },
  };
}

export function pauseRecordingSession(
  session: LiveRecordingSession,
  nowIso: string = new Date().toISOString()
): LiveRecordingSession {
  if (session.status === 'paused') return session;
  return {
    ...session,
    status: 'paused',
    current_speed_kmh: 0,
    last_paused_at: nowIso,
  };
}

export function resumeRecordingSession(
  session: LiveRecordingSession,
  nowIso: string = new Date().toISOString()
): LiveRecordingSession {
  if (session.status === 'recording') return session;
  const pauseDelta =
    session.last_paused_at && Number.isFinite(Date.parse(session.last_paused_at))
      ? Math.max(0, Date.parse(nowIso) - Date.parse(session.last_paused_at))
      : 0;
  // Start a new segment on resume if current segment already has points so paused gaps aren't bridged blindly if large
  const lastSeg = session.segments[session.segments.length - 1];
  const nextSegments =
    lastSeg && lastSeg.length >= 2 ? [...session.segments, []] : session.segments;
  return {
    ...session,
    status: 'recording',
    paused_total_ms: session.paused_total_ms + pauseDelta,
    last_paused_at: null,
    segments: nextSegments,
  };
}

export function addRecordingWaypoint(
  session: LiveRecordingSession,
  params: {
    kind: WaypointKind;
    lat: number;
    lng: number;
    label?: string;
    depth_m?: number | null;
    note?: string;
    ele_m?: number | null;
    nowIso?: string;
  }
): LiveRecordingSession {
  const meta = WAYPOINT_KIND_META[params.kind];
  const sameKindCount = session.waypoints.filter((w) => w.kind === params.kind).length + 1;
  const defaultLabel = `${meta.shortLabel} #${sameKindCount}`;
  const label = params.label?.trim() || defaultLabel;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const depthText =
    typeof params.depth_m === 'number' && Number.isFinite(params.depth_m) && params.depth_m > 0
      ? `глубина ${params.depth_m.toFixed(1).replace('.', ',')} м`
      : '';
  const combinedNote = [meta.descPrefix, depthText, params.note?.trim()]
    .filter(Boolean)
    .join(' · ');

  const waypoint: LiveRecordingWaypoint = {
    id: `wpt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind: params.kind,
    label,
    lat: params.lat,
    lng: params.lng,
    ele_m: params.ele_m ?? null,
    depth_m:
      typeof params.depth_m === 'number' && Number.isFinite(params.depth_m) && params.depth_m > 0
        ? Number(params.depth_m.toFixed(1))
        : null,
    note: combinedNote,
    created_at: nowIso,
  };

  // Ensure route geometry includes waypoint anchor if session has no points yet
  const nextSegments = session.segments.map((seg) => [...seg]);
  const nextPoints = [...session.points];
  if (nextPoints.length === 0) {
    if (nextSegments.length === 0) nextSegments.push([]);
    nextSegments[0].push([params.lng, params.lat]);
    nextPoints.push({ lat: params.lat, lng: params.lng, ele_m: params.ele_m ?? null, time: nowIso });
  }

  return {
    ...session,
    segments: nextSegments,
    points: nextPoints,
    waypoints: [...session.waypoints, waypoint],
  };
}

export function finalizeRecordingSession(
  session: LiveRecordingSession,
  params?: { name?: string; color?: string; nowIso?: string }
): GpxRouteTrack {
  const nowIso = params?.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const nonEmptySegments = session.segments.filter((seg) => seg.length > 0);
  const allCoords = nonEmptySegments.flat();

  const fallbackCoord: [number, number] =
    session.waypoints[0] ? [session.waypoints[0].lng, session.waypoints[0].lat] : [37.6173, 55.7558];
  const coordsForBbox = allCoords.length > 0 ? allCoords : [fallbackCoord];

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const [lng, lat] of coordsForBbox) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }

  // Expand slightly if single-point track
  if (maxLat - minLat < 0.001) {
    minLat -= 0.0008;
    maxLat += 0.0008;
  }
  if (maxLng - minLng < 0.001) {
    minLng -= 0.001;
    maxLng += 0.001;
  }

  const bbox: MapBbox = {
    south: minLat,
    north: maxLat,
    west: minLng,
    east: maxLng,
  };

  const firstCoord = coordsForBbox[0];
  const lastCoord = coordsForBbox[coordsForBbox.length - 1];
  const durationSec = getActiveRecordingDurationSeconds(session, Number.isFinite(nowMs) ? nowMs : Date.now());
  const trackName = params?.name?.trim() || session.name;
  const safeSlug = trackName
    .toLowerCase()
    .replace(/[^a-zа-яё0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '') || 'gps-track';

  return {
    id: `gpx-live-${Date.now()}`,
    name: trackName,
    file_name: `${safeSlug}.gpx`,
    description: `Записано в FishCast GPS · точек: ${session.waypoints.length}`,
    color: params?.color ?? '#0284C7',
    visible: true,
    segments: nonEmptySegments.length > 0 ? nonEmptySegments : [[fallbackCoord]],
    waypoints: session.waypoints.map((w) => ({
      name: w.label,
      lat: w.lat,
      lng: w.lng,
      ele_m: w.ele_m,
      desc: w.note || undefined,
    })),
    start_point: { lat: firstCoord[1], lng: firstCoord[0] },
    end_point: { lat: lastCoord[1], lng: lastCoord[0] },
    bbox,
    distance_m: session.distance_m,
    duration_s: durationSec,
    elevation_gain_m: session.elevation_gain_m > 0 ? session.elevation_gain_m : null,
    point_count: session.points.length,
    recorded_at: session.started_at,
    imported_at: nowIso,
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function exportGpxTrackToXml(track: GpxRouteTrack): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="FishCast AI Offline GPS" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <metadata>',
    `    <name>${escapeXml(track.name)}</name>`,
  ];
  if (track.description) {
    lines.push(`    <desc>${escapeXml(track.description)}</desc>`);
  }
  if (track.recorded_at) {
    lines.push(`    <time>${escapeXml(track.recorded_at)}</time>`);
  }
  lines.push('  </metadata>');

  for (const wpt of track.waypoints) {
    lines.push(`  <wpt lat="${wpt.lat.toFixed(6)}" lon="${wpt.lng.toFixed(6)}">`);
    if (typeof wpt.ele_m === 'number' && Number.isFinite(wpt.ele_m)) {
      lines.push(`    <ele>${wpt.ele_m.toFixed(1)}</ele>`);
    }
    lines.push(`    <name>${escapeXml(wpt.name)}</name>`);
    if (wpt.desc) {
      lines.push(`    <desc>${escapeXml(wpt.desc)}</desc>`);
    }
    lines.push('  </wpt>');
  }

  lines.push('  <trk>');
  lines.push(`    <name>${escapeXml(track.name)}</name>`);
  for (const seg of track.segments) {
    if (seg.length === 0) continue;
    lines.push('    <trkseg>');
    for (const [lng, lat] of seg) {
      lines.push(`      <trkpt lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}" />`);
    }
    lines.push('    </trkseg>');
  }
  lines.push('  </trk>');
  lines.push('</gpx>');
  return lines.join('\n');
}

export function buildLiveRecordingGeoJson(session: LiveRecordingSession | null): {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry:
      | { type: 'LineString'; coordinates: [number, number][] }
      | { type: 'Point'; coordinates: [number, number] };
    properties: Record<string, string | number>;
  }>;
} {
  if (!session) {
    return { type: 'FeatureCollection', features: [] };
  }

  const features: Array<{
    type: 'Feature';
    geometry:
      | { type: 'LineString'; coordinates: [number, number][] }
      | { type: 'Point'; coordinates: [number, number] };
    properties: Record<string, string | number>;
  }> = [];

  for (const seg of session.segments) {
    if (seg.length >= 2) {
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: seg },
        properties: {
          kind: 'live_line',
          status: session.status,
          color: session.status === 'recording' ? '#0EA5E9' : '#F59E0B',
        },
      });
    }
  }

  for (const wpt of session.waypoints) {
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [wpt.lng, wpt.lat] },
      properties: {
        kind: 'live_waypoint',
        wpt_kind: wpt.kind,
        label: wpt.label,
        color: WAYPOINT_KIND_META[wpt.kind]?.color ?? '#0D9488',
      },
    });
  }

  const lastPt = session.points[session.points.length - 1];
  if (lastPt) {
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lastPt.lng, lastPt.lat] },
      properties: {
        kind: 'live_head',
        color: session.status === 'recording' ? '#0284C7' : '#D97706',
      },
    });
  }

  return { type: 'FeatureCollection', features };
}
