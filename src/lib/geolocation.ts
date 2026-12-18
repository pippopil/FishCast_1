import { registerPlugin } from '@capacitor/core';
import { Geolocation as CapacitorGeolocation } from '@capacitor/geolocation';
import { isAndroidCapacitor, isCapacitorNative } from './apiClient';
import { haversineMeters, pointInWaterBody } from './fishLogic';
import type { LatLng, WaterBody } from './types';

interface NativeGpsStatusResult {
  fineGranted: boolean;
  coarseGranted: boolean;
  permissionState: 'granted' | 'prompt' | 'denied';
  locationEnabled: boolean;
  gpsEnabled: boolean;
  networkEnabled: boolean;
}

interface NativeGpsPositionResult {
  latitude: number;
  longitude: number;
  accuracy?: number;
  altitude?: number;
  speed?: number;
  timestamp?: number;
  provider?: string;
  isLastKnown?: boolean;
}

interface NativeGpsPluginContract {
  checkStatus(): Promise<NativeGpsStatusResult>;
  requestLocationPermission(): Promise<{
    permissionState: 'granted' | 'denied';
    fineGranted: boolean;
    coarseGranted: boolean;
  }>;
  getCurrentPosition(options?: {
    timeoutMs?: number;
    maximumAgeMs?: number;
    forceFresh?: boolean;
    enableHighAccuracy?: boolean;
  }): Promise<NativeGpsPositionResult>;
}

const NativeGps = registerPlugin<NativeGpsPluginContract>('NativeGps');

const LAST_GPS_STORAGE_KEY = 'fishcast_last_gps_v1';
const DEFAULT_GPS_CACHE_TTL_MS = 5 * 60 * 1000;
const OFFLINE_FALLBACK_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface GeolocationFix {
  coords: LatLng;
  accuracy_m: number | null;
  source: 'native_gps' | 'capacitor' | 'browser' | 'cached';
  timestamp?: number;
  provider?: string;
  isLastKnown?: boolean;
}

export interface GpsSampleInput {
  lat: number;
  lng: number;
  accuracy_m?: number | null;
  timestamp?: number;
}

export interface GpsFilterResult {
  coords: LatLng;
  accuracy_m: number | null;
  rejected: boolean;
  smoothed: boolean;
  reason?: 'low_accuracy' | 'speed_spike' | 'static_jitter';
}

/**
 * Pure GPS stabilization filter:
 * - Rejects implausible teleport/jump spikes (> 30 m/s between consecutive readings)
 * - Rejects severely degraded readings (accuracy > maxAccuracyM) when a recent valid fix exists
 * - Suppresses static shore jitter (< 10 m displacement within accuracy error) via EMA smoothing
 */
export class GPSFilter {
  private lastCoords: LatLng | null = null;
  private lastAccuracyM: number | null = null;
  private lastTimestamp = 0;

  constructor(
    private readonly options: {
      maxSpeedMs?: number;
      maxAccuracyM?: number;
      jitterRadiusM?: number;
      smoothingAlpha?: number;
    } = {}
  ) {}

  reset(): void {
    this.lastCoords = null;
    this.lastAccuracyM = null;
    this.lastTimestamp = 0;
  }

  addPoint(sample: GpsSampleInput): GpsFilterResult {
    const now = typeof sample.timestamp === 'number' ? sample.timestamp : Date.now();
    const acc =
      typeof sample.accuracy_m === 'number' && Number.isFinite(sample.accuracy_m) && sample.accuracy_m >= 0
        ? Math.round(sample.accuracy_m)
        : null;
    const incoming: LatLng = {
      lat: Number(sample.lat.toFixed(5)),
      lng: Number(sample.lng.toFixed(5)),
    };

    const maxSpeedMs = this.options.maxSpeedMs ?? 30;
    const maxAccuracyM = this.options.maxAccuracyM ?? 80;
    const jitterRadiusM = this.options.jitterRadiusM ?? 10;
    const alpha = this.options.smoothingAlpha ?? 0.25;

    if (!this.lastCoords) {
      this.lastCoords = incoming;
      this.lastAccuracyM = acc;
      this.lastTimestamp = now;
      return { coords: incoming, accuracy_m: acc, rejected: false, smoothed: false };
    }

    const dtSec = Math.max(0.5, (now - this.lastTimestamp) / 1000);
    const distM = haversineMeters(this.lastCoords, incoming);

    // Reject severely degraded accuracy if we have a better fix within the last 2 minutes
    if (
      acc !== null &&
      acc > maxAccuracyM &&
      dtSec <= 120 &&
      (this.lastAccuracyM === null || this.lastAccuracyM <= maxAccuracyM)
    ) {
      return {
        coords: this.lastCoords,
        accuracy_m: this.lastAccuracyM,
        rejected: true,
        smoothed: false,
        reason: 'low_accuracy',
      };
    }

    // Reject impossible jump spikes (> 30 m/s ~ 108 km/h) on consecutive updates within 60s
    const speedMs = distM / dtSec;
    if (dtSec <= 60 && distM > 25 && speedMs > maxSpeedMs) {
      return {
        coords: this.lastCoords,
        accuracy_m: this.lastAccuracyM,
        rejected: true,
        smoothed: false,
        reason: 'speed_spike',
      };
    }

    // Suppress static jitter on shore (< 10 m drift) using exponential smoothing
    if (distM < jitterRadiusM && (acc === null || acc >= distM)) {
      const smoothed: LatLng = {
        lat: Number((this.lastCoords.lat + (incoming.lat - this.lastCoords.lat) * alpha).toFixed(5)),
        lng: Number((this.lastCoords.lng + (incoming.lng - this.lastCoords.lng) * alpha).toFixed(5)),
      };
      this.lastCoords = smoothed;
      this.lastAccuracyM = acc ?? this.lastAccuracyM;
      this.lastTimestamp = now;
      return {
        coords: smoothed,
        accuracy_m: this.lastAccuracyM,
        rejected: false,
        smoothed: true,
        reason: 'static_jitter',
      };
    }

    this.lastCoords = incoming;
    this.lastAccuracyM = acc;
    this.lastTimestamp = now;
    return { coords: incoming, accuracy_m: acc, rejected: false, smoothed: false };
  }
}

function nearestPointOnSegment(
  p: LatLng,
  a: [number, number],
  b: [number, number]
): { coords: LatLng; distance_m: number } {
  const cosLat = Math.cos((p.lat * Math.PI) / 180);
  const ax = (a[0] - p.lng) * cosLat;
  const ay = a[1] - p.lat;
  const bx = (b[0] - p.lng) * cosLat;
  const by = b[1] - p.lat;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 1e-14) {
    t = Math.max(0, Math.min(1, (-ax * dx - ay * dy) / lenSq));
  }
  const projLng = a[0] + (b[0] - a[0]) * t;
  const projLat = a[1] + (b[1] - a[1]) * t;
  const coords: LatLng = {
    lat: Number(projLat.toFixed(5)),
    lng: Number(projLng.toFixed(5)),
  };
  return { coords, distance_m: haversineMeters(p, coords) };
}

/**
 * Snaps a GPS point near a water body shoreline (< maxSnapMeters, default 30 m)
 * cleanly to the nearest shoreline edge without requiring heavy GIS libraries.
 * If already inside a water polygon, returns unchanged with waterBodyId.
 */
export function snapPointToWaterShore(
  point: LatLng,
  waterBodies: Pick<WaterBody, 'id' | 'polygon' | 'polygon_rings'>[],
  maxSnapMeters = 30
): { coords: LatLng; snapped: boolean; waterBodyId: string | null; distance_m: number | null } {
  for (const wb of waterBodies) {
    if (pointInWaterBody(point, wb)) {
      return { coords: point, snapped: false, waterBodyId: wb.id, distance_m: 0 };
    }
  }

  let bestCoords: LatLng | null = null;
  let bestDist = Infinity;
  let bestWbId: string | null = null;

  for (const wb of waterBodies) {
    const rings = wb.polygon_rings && wb.polygon_rings.length > 0 ? wb.polygon_rings : [wb.polygon];
    for (const ring of rings) {
      if (!ring || ring.length < 2) continue;
      for (let i = 0; i < ring.length - 1; i++) {
        const cand = nearestPointOnSegment(point, ring[i], ring[i + 1]);
        if (cand.distance_m < bestDist) {
          bestDist = cand.distance_m;
          bestCoords = cand.coords;
          bestWbId = wb.id;
        }
      }
    }
  }

  if (bestCoords && bestDist <= maxSnapMeters) {
    return {
      coords: bestCoords,
      snapped: true,
      waterBodyId: bestWbId,
      distance_m: Math.round(bestDist),
    };
  }

  return {
    coords: point,
    snapped: false,
    waterBodyId: null,
    distance_m: Number.isFinite(bestDist) ? Math.round(bestDist) : null,
  };
}

/**
 * Detects plain HTTP browser contexts (non-localhost, non-Capacitor) where
 * Web Geolocation API is blocked or degraded to rough IP accuracy.
 */
export function isInsecureHttpContext(): boolean {
  if (isCapacitorNative()) return false;
  if (typeof window === 'undefined' || !window.location) return false;
  const proto = window.location.protocol;
  const host = window.location.hostname;
  if (proto !== 'http:') return false;
  return host !== 'localhost' && host !== '127.0.0.1' && host !== '[::1]';
}

export function getGpsHttpWarning(): string | null {
  if (!isInsecureHttpContext()) return null;
  return 'Сайт открыт по незащищённому HTTP — браузер может блокировать точный GPS. Откройте по HTTPS или в Android-приложении.';
}

function loadSavedGpsRecord(): { coords: LatLng; accuracy_m: number | null; ts: number } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LAST_GPS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { lat?: unknown; lng?: unknown; acc?: unknown; ts?: unknown };
    if (
      typeof parsed.lat === 'number' &&
      typeof parsed.lng === 'number' &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lng) &&
      parsed.lat >= -90 &&
      parsed.lat <= 90 &&
      parsed.lng >= -180 &&
      parsed.lng <= 180
    ) {
      return {
        coords: { lat: parsed.lat, lng: parsed.lng },
        accuracy_m: typeof parsed.acc === 'number' && Number.isFinite(parsed.acc) ? Math.round(parsed.acc) : null,
        ts: typeof parsed.ts === 'number' ? parsed.ts : 0,
      };
    }
  } catch {
    // Ignore storage read errors in restricted WebViews
  }
  return null;
}

export function loadSavedGpsOrigin(): LatLng | null {
  return loadSavedGpsRecord()?.coords ?? null;
}

export function saveGpsOrigin(coords: LatLng, accuracy_m?: number | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      LAST_GPS_STORAGE_KEY,
      JSON.stringify({
        lat: Number(coords.lat.toFixed(5)),
        lng: Number(coords.lng.toFixed(5)),
        ...(typeof accuracy_m === 'number' && Number.isFinite(accuracy_m) ? { acc: Math.round(accuracy_m) } : {}),
        ts: Date.now(),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function isMobileDeviceContext(): boolean {
  if (isCapacitorNative()) return true;
  if (typeof window === 'undefined') return false;
  if (window.innerWidth <= 768) return true;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
}

export type LocationPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export type GeolocationErrorCode =
  | 'permission_denied'
  | 'location_disabled'
  | 'position_unavailable'
  | 'timeout'
  | 'insecure_context'
  | 'unsupported';

export interface GeolocationAttemptResult {
  fix: GeolocationFix | null;
  errorCode?: GeolocationErrorCode;
  errorTitle?: string;
  errorDetail?: string;
  permissionState: LocationPermissionState;
  usedOfflineCache?: boolean;
}

export function describeGeolocationError(code: GeolocationErrorCode): { title: string; detail: string } {
  switch (code) {
    case 'permission_denied':
      return {
        title: 'Доступ к геолокации запрещён',
        detail:
          'Разрешите доступ к местоположению (точное местоположение) для «Клёвый прогноз» в настройках телефона, затем нажмите «Повторить».',
      };
    case 'location_disabled':
      return {
        title: 'Служба геолокации выключена',
        detail:
          'Включите «Местоположение / GPS» в шторке Android, затем нажмите «Повторить».',
      };
    case 'position_unavailable':
      return {
        title: 'Нет сигнала спутников GPS',
        detail:
          'Без интернета «холодный» поиск спутников GPS/ГЛОНАСС занимает 15–30 сек. Выйдите на открытое место (не в помещении) и нажмите «Повторить».',
      };
    case 'timeout':
      return {
        title: 'Спутники GPS ещё ищут сигнал',
        detail:
          'В офлайн-режиме первый захват спутников GPS/ГЛОНАСС может занять до 30–40 секунд на открытом воздухе. Подержите телефон под открытым небом и нажмите «Повторить».',
      };
    case 'insecure_context':
      return {
        title: 'Геолокация заблокирована на HTTP',
        detail:
          'Браузер ограничивает точный GPS на незащищённом соединении. Откройте приложение по HTTPS или используйте Android-приложение.',
      };
    case 'unsupported':
    default:
      return {
        title: 'Геолокация не поддерживается',
        detail: 'На этом устройстве или в текущем браузере отсутствует поддержка API геолокации.',
      };
  }
}

/**
 * Explicitly checks the current location permission status before starting
 * any GPS / triangulation flow (works in both Capacitor Android/iOS and Web).
 */
export async function checkLocationPermission(): Promise<LocationPermissionState> {
  // On Android Capacitor, check permissions directly via NativeGps (LocationManager / ContextCompat)
  // so missing Google Play Services or disabled network provider never breaks the check.
  if (isAndroidCapacitor()) {
    try {
      const status = await NativeGps.checkStatus();
      if (status.fineGranted || status.coarseGranted || status.permissionState === 'granted') {
        return 'granted';
      }
      if (status.permissionState === 'denied') {
        return 'denied';
      }
      return 'prompt';
    } catch {
      // Fall through to CapacitorGeolocation / WebView check
    }
  }

  if (isCapacitorNative()) {
    try {
      const perms = await CapacitorGeolocation.checkPermissions();
      if (perms.location === 'granted' || perms.coarseLocation === 'granted') {
        return 'granted';
      }
      if (perms.location === 'denied' && (!perms.coarseLocation || perms.coarseLocation === 'denied')) {
        return 'denied';
      }
      return 'prompt';
    } catch {
      return 'prompt';
    }
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return 'unsupported';
  }

  if (navigator.permissions && typeof navigator.permissions.query === 'function') {
    try {
      const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
      if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
        return status.state;
      }
    } catch {
      // Safari / older WebViews may not support permissions.query('geolocation')
    }
  }

  return 'prompt';
}

/**
 * Explicitly checks and, on native Capacitor devices, requests location permission
 * before initializing position triangulation.
 */
export async function ensureLocationPermission(): Promise<LocationPermissionState> {
  const current = await checkLocationPermission();
  if (current === 'granted' || current === 'unsupported') {
    return current;
  }

  if (isAndroidCapacitor()) {
    try {
      const req = await NativeGps.requestLocationPermission();
      if (req.fineGranted || req.coarseGranted || req.permissionState === 'granted') {
        return 'granted';
      }
      return 'denied';
    } catch {
      // Fall through to CapacitorGeolocation permission prompt
    }
  }

  if (isCapacitorNative()) {
    try {
      const req = await CapacitorGeolocation.requestPermissions();
      if (req.location === 'granted' || req.coarseLocation === 'granted') {
        return 'granted';
      }
      return 'denied';
    } catch {
      return current;
    }
  }

  return current;
}

function classifyNativeGeolocationError(err: unknown): GeolocationErrorCode {
  const errObj = err as { code?: string; message?: string } | null;
  const code = String(errObj?.code ?? '').toLowerCase();
  const msg = String(errObj?.message ?? err ?? '').toLowerCase();
  if (code === 'permission_denied' || msg.includes('denied') || msg.includes('permission') || msg.includes('not authorized')) {
    return 'permission_denied';
  }
  if (
    code === 'location_disabled' ||
    code === 'os-plug-gloc-0007' ||
    msg.includes('not enabled') ||
    msg.includes('services are disabled')
  ) {
    return 'location_disabled';
  }
  if (code === 'timeout' || code === 'os-plug-gloc-0010' || msg.includes('timeout') || msg.includes('timed out')) {
    return 'timeout';
  }
  return 'position_unavailable';
}

function normalizeFix(
  lat: number,
  lng: number,
  accuracy: number | null | undefined,
  source: GeolocationFix['source'],
  extra?: { provider?: string; isLastKnown?: boolean; timestamp?: number }
): GeolocationFix | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat === 0 && lng === 0) return null;
  const coords: LatLng = {
    lat: Number(lat.toFixed(5)),
    lng: Number(lng.toFixed(5)),
  };
  const accuracy_m =
    typeof accuracy === 'number' && Number.isFinite(accuracy) ? Math.round(accuracy) : null;
  saveGpsOrigin(coords, accuracy_m);
  return {
    coords,
    accuracy_m,
    source,
    timestamp: extra?.timestamp && extra.timestamp > 0 ? extra.timestamp : Date.now(),
    provider: extra?.provider,
    isLastKnown: extra?.isLastKnown,
  };
}

/**
 * Direct Android LocationManager resolution via NativeGpsPlugin.
 * Works 100% offline with GPS/GLONASS satellites and never invokes GMS/IONGLOCController.
 */
async function resolveAndroidDirectLocation(
  highAccuracy: boolean,
  timeoutMs: number,
  forceFresh: boolean
): Promise<{ fix: GeolocationFix | null; errorCode?: GeolocationErrorCode; pluginAvailable: boolean }> {
  if (!isAndroidCapacitor()) {
    return { fix: null, pluginAvailable: false };
  }

  try {
    const pos = await NativeGps.getCurrentPosition({
      enableHighAccuracy: highAccuracy,
      timeoutMs: Math.max(timeoutMs, 22_000),
      maximumAgeMs: forceFresh ? 0 : 60_000,
      forceFresh,
    });
    const fix = normalizeFix(pos.latitude, pos.longitude, pos.accuracy, 'native_gps', {
      provider: pos.provider,
      isLastKnown: pos.isLastKnown,
      timestamp: pos.timestamp,
    });
    if (fix) {
      return { fix, pluginAvailable: true };
    }
    return { fix: null, errorCode: 'position_unavailable', pluginAvailable: true };
  } catch (err) {
    const msg = String((err as { message?: string })?.message ?? err ?? '').toLowerCase();
    if (msg.includes('not implemented') || msg.includes('does not have web implementation')) {
      return { fix: null, pluginAvailable: false };
    }
    return {
      fix: null,
      errorCode: classifyNativeGeolocationError(err),
      pluginAvailable: true,
    };
  }
}

async function resolveNativeCapacitorLocation(
  highAccuracy: boolean,
  timeoutMs: number,
  forceFresh: boolean
): Promise<{ fix: GeolocationFix | null; errorCode?: GeolocationErrorCode }> {
  if (!isCapacitorNative()) return { fix: null, errorCode: 'unsupported' };

  const formatPos = (pos: { coords?: { latitude: number; longitude: number; accuracy?: number } } | null): GeolocationFix | null => {
    if (!pos?.coords) return null;
    return normalizeFix(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, 'capacitor');
  };

  let lastError: GeolocationErrorCode = 'position_unavailable';

  // Step 1: High-accuracy GPS fix (20s+ window for offline cold satellite start)
  try {
    const pos = await CapacitorGeolocation.getCurrentPosition({
      enableHighAccuracy: highAccuracy,
      timeout: Math.max(timeoutMs, 20_000),
      maximumAge: forceFresh ? 0 : 60_000,
    });
    const fix = formatPos(pos);
    if (fix) return { fix };
  } catch (err) {
    lastError = classifyNativeGeolocationError(err);
    if (lastError === 'permission_denied' || lastError === 'location_disabled') {
      return { fix: null, errorCode: lastError };
    }
  }

  // Step 2: High-accuracy watchPosition to actively wake hardware GPS receiver offline
  try {
    const watchResult = await new Promise<{ fix: GeolocationFix | null; errorCode?: GeolocationErrorCode }>((resolve) => {
      let settled = false;
      let watchId: string | null = null;
      const done = (val: { fix: GeolocationFix | null; errorCode?: GeolocationErrorCode }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (watchId !== null) {
          void CapacitorGeolocation.clearWatch({ id: watchId }).catch(() => undefined);
        }
        resolve(val);
      };
      const timer = setTimeout(() => done({ fix: null, errorCode: 'timeout' }), 15_000);
      void CapacitorGeolocation.watchPosition(
        { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
        (pos, err) => {
          if (err) {
            const code = classifyNativeGeolocationError(err);
            if (code === 'permission_denied' || code === 'location_disabled') {
              done({ fix: null, errorCode: code });
            }
            return;
          }
          if (!pos) return;
          const fix = formatPos(pos);
          if (fix) done({ fix });
        }
      )
        .then((id) => {
          watchId = id;
          if (settled) {
            void CapacitorGeolocation.clearWatch({ id }).catch(() => undefined);
          }
        })
        .catch((err) => done({ fix: null, errorCode: classifyNativeGeolocationError(err) }));
    });
    if (watchResult.fix) return watchResult;
    if (watchResult.errorCode) lastError = watchResult.errorCode;
  } catch (err) {
    lastError = classifyNativeGeolocationError(err);
  }

  // Step 3: Coarse/network fix fallback when online indoors
  try {
    const pos = await CapacitorGeolocation.getCurrentPosition({
      enableHighAccuracy: false,
      timeout: 8000,
      maximumAge: 300_000,
    });
    const fix = formatPos(pos);
    if (fix) return { fix };
  } catch (err) {
    const errCode = classifyNativeGeolocationError(err);
    if (errCode === 'permission_denied') {
      return { fix: null, errorCode: 'permission_denied' };
    }
    if (lastError !== 'timeout') {
      lastError = errCode;
    }
  }

  return { fix: null, errorCode: lastError };
}

/**
 * Resolves location via WebView / Browser navigator.geolocation with active
 * high-accuracy watchPosition fallback (critical when mobile WebViews reject
 * single-shot getCurrentPosition offline with POSITION_UNAVAILABLE).
 */
export async function resolveBrowserGeolocation(options: {
  highAccuracy: boolean;
  timeoutMs: number;
  forceFresh: boolean;
  watchTimeoutMs?: number;
  geolocationApi?: Pick<Geolocation, 'getCurrentPosition' | 'watchPosition' | 'clearWatch'>;
}): Promise<{ fix: GeolocationFix | null; errorCode?: GeolocationErrorCode }> {
  const geo =
    options.geolocationApi ??
    (typeof navigator !== 'undefined' ? navigator.geolocation : undefined);
  if (!geo) return { fix: null, errorCode: 'unsupported' };

  const mapBrowserErr = (err: unknown): GeolocationErrorCode => {
    const code = (err as { code?: number })?.code;
    if (code === 1) return 'permission_denied';
    if (code === 3) return 'timeout';
    return 'position_unavailable';
  };

  const requestSingle = (
    enableHighAccuracy: boolean,
    timeout: number,
    maximumAge: number
  ): Promise<GeolocationFix> =>
    new Promise((resolve, reject) => {
      geo.getCurrentPosition(
        (pos) => {
          const fix = normalizeFix(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, 'browser');
          if (fix) {
            resolve(fix);
          } else {
            reject({ code: 2 });
          }
        },
        (err) => reject(err),
        { enableHighAccuracy, timeout, maximumAge }
      );
    });

  const requestWatch = (
    enableHighAccuracy: boolean,
    watchTimeoutMs: number
  ): Promise<GeolocationFix> =>
    new Promise((resolve, reject) => {
      if (typeof geo.watchPosition !== 'function') {
        reject({ code: 2 });
        return;
      }
      let settled = false;
      let watchId: number | null = null;
      const cleanup = () => {
        clearTimeout(timer);
        if (watchId !== null && typeof geo.clearWatch === 'function') {
          try {
            geo.clearWatch(watchId);
          } catch {
            // Ignore cleanup errors
          }
        }
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject({ code: 3 });
      }, watchTimeoutMs);

      try {
        watchId = geo.watchPosition(
          (pos) => {
            if (settled) return;
            const fix = normalizeFix(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, 'browser');
            if (fix) {
              settled = true;
              cleanup();
              resolve(fix);
            }
          },
          (err) => {
            if (settled) return;
            // Only abort watch immediately on explicit permission denial;
            // transient POSITION_UNAVAILABLE while GPS satellites are acquiring should keep listening!
            if (err && err.code === 1) {
              settled = true;
              cleanup();
              reject(err);
            }
          },
          { enableHighAccuracy, timeout: watchTimeoutMs, maximumAge: 60_000 }
        );
      } catch (err) {
        if (!settled) {
          settled = true;
          cleanup();
          reject(err);
        }
      }
    });

  let lastError: GeolocationErrorCode = 'position_unavailable';

  // Step 1: Single-shot high-accuracy GPS fix
  try {
    const fix = await requestSingle(
      options.highAccuracy,
      Math.max(options.timeoutMs, 15_000),
      options.forceFresh ? 0 : 60_000
    );
    return { fix };
  } catch (err) {
    lastError = mapBrowserErr(err);
    if (lastError === 'permission_denied') {
      return { fix: null, errorCode: 'permission_denied' };
    }
  }

  // Step 2: Active high-accuracy watchPosition (wakes hardware GPS receiver offline)
  try {
    const fix = await requestWatch(true, options.watchTimeoutMs ?? 12_000);
    return { fix };
  } catch (err) {
    const watchCode = mapBrowserErr(err);
    if (watchCode === 'permission_denied') {
      return { fix: null, errorCode: 'permission_denied' };
    }
    lastError = watchCode;
  }

  // Step 3: Coarse/network fallback (helps indoors when online)
  try {
    const fix = await requestSingle(false, 8000, 300_000);
    return { fix };
  } catch (err) {
    const coarseCode = mapBrowserErr(err);
    if (coarseCode === 'permission_denied') {
      return { fix: null, errorCode: 'permission_denied' };
    }
    return { fix: null, errorCode: lastError === 'timeout' ? 'timeout' : coarseCode };
  }
}

/**
 * Resolves the user's real GPS position with explicit pre-check of permissions,
 * direct offline-capable Android LocationManager hardware access, active GPS watch
 * fallback, and graceful offline cache fallback.
 */
export async function detectUserLocationDetailed(options?: {
  highAccuracy?: boolean;
  timeoutMs?: number;
  forceFresh?: boolean;
  useCache?: boolean;
  cacheTtlMs?: number;
  requestPermission?: boolean;
  allowStaleOfflineFallback?: boolean;
  geolocationApi?: Pick<Geolocation, 'getCurrentPosition' | 'watchPosition' | 'clearWatch'>;
}): Promise<GeolocationAttemptResult> {
  const highAccuracy = options?.highAccuracy ?? true;
  const timeoutMs = options?.timeoutMs ?? 20_000;
  const forceFresh = options?.forceFresh ?? false;
  const cacheTtlMs = options?.cacheTtlMs ?? DEFAULT_GPS_CACHE_TTL_MS;
  const requestPermission = options?.requestPermission ?? true;
  const allowStaleOfflineFallback = options?.allowStaleOfflineFallback ?? true;

  if (isInsecureHttpContext()) {
    const desc = describeGeolocationError('insecure_context');
    return {
      fix: null,
      errorCode: 'insecure_context',
      errorTitle: desc.title,
      errorDetail: desc.detail,
      permissionState: 'denied',
    };
  }

  // Explicit permission check before initializing GPS triangulation
  const permState = options?.geolocationApi
    ? 'granted'
    : requestPermission
      ? await ensureLocationPermission()
      : await checkLocationPermission();

  if (permState === 'unsupported') {
    const desc = describeGeolocationError('unsupported');
    return {
      fix: null,
      errorCode: 'unsupported',
      errorTitle: desc.title,
      errorDetail: desc.detail,
      permissionState: 'unsupported',
    };
  }

  if (permState === 'denied') {
    const desc = describeGeolocationError('permission_denied');
    return {
      fix: null,
      errorCode: 'permission_denied',
      errorTitle: desc.title,
      errorDetail: desc.detail,
      permissionState: 'denied',
    };
  }

  if (options?.useCache && !forceFresh) {
    const saved = loadSavedGpsRecord();
    if (saved && saved.ts > 0 && Date.now() - saved.ts <= cacheTtlMs) {
      return {
        fix: {
          coords: saved.coords,
          accuracy_m: saved.accuracy_m,
          source: 'cached',
          timestamp: saved.ts,
        },
        permissionState: permState,
      };
    }
  }

  let bestErrorCode: GeolocationErrorCode = 'position_unavailable';

  // 1. Direct Android hardware LocationManager (NativeGps) — bypasses GMS / IONGLOCController completely
  if (isAndroidCapacitor() && !options?.geolocationApi) {
    const directAttempt = await resolveAndroidDirectLocation(highAccuracy, timeoutMs, forceFresh);
    if (directAttempt.fix) {
      return { fix: directAttempt.fix, permissionState: 'granted' };
    }
    if (directAttempt.pluginAvailable) {
      const code = directAttempt.errorCode ?? 'position_unavailable';
      bestErrorCode = code;
      if (code === 'permission_denied' || code === 'location_disabled') {
        const desc = describeGeolocationError(code);
        return {
          fix: null,
          errorCode: code,
          errorTitle: desc.title,
          errorDetail: desc.detail,
          permissionState: code === 'permission_denied' ? 'denied' : permState,
        };
      }
      // On Android, when NativeGps is active and timed out waiting for satellites offline,
      // do NOT invoke @capacitor/geolocation (IONGLOCController/GMS) which can crash offline!
      // Instead jump straight to WebView fallback or saved GPS cache below.
    }
  }

  // 2. Capacitor Geolocation plugin (iOS or fallback when NativeGps plugin is not installed)
  if (isCapacitorNative() && !isAndroidCapacitor() && !options?.geolocationApi) {
    const nativeAttempt = await resolveNativeCapacitorLocation(highAccuracy, timeoutMs, forceFresh);
    if (nativeAttempt.fix) {
      return { fix: nativeAttempt.fix, permissionState: 'granted' };
    }
    const errCode = nativeAttempt.errorCode ?? 'position_unavailable';
    bestErrorCode = errCode;
    if (errCode === 'permission_denied' || errCode === 'location_disabled') {
      const desc = describeGeolocationError(errCode);
      return {
        fix: null,
        errorCode: errCode,
        errorTitle: desc.title,
        errorDetail: desc.detail,
        permissionState: errCode === 'permission_denied' ? 'denied' : permState,
      };
    }
  }

  // 3. Standard WebView / Browser Geolocation API (with high-accuracy watchPosition fallback)
  const hasBrowserGeo = Boolean(
    options?.geolocationApi || (typeof navigator !== 'undefined' && navigator.geolocation)
  );
  if (hasBrowserGeo) {
    const browserAttempt = await resolveBrowserGeolocation({
      highAccuracy,
      timeoutMs: isAndroidCapacitor() ? 8000 : timeoutMs,
      watchTimeoutMs: isAndroidCapacitor() ? 6000 : 12_000,
      forceFresh,
      geolocationApi: options?.geolocationApi,
    });
    if (browserAttempt.fix) {
      return { fix: browserAttempt.fix, permissionState: 'granted' };
    }
    if (browserAttempt.errorCode === 'permission_denied') {
      const desc = describeGeolocationError('permission_denied');
      return {
        fix: null,
        errorCode: 'permission_denied',
        errorTitle: desc.title,
        errorDetail: desc.detail,
        permissionState: 'denied',
      };
    }
    if (browserAttempt.errorCode && bestErrorCode !== 'timeout') {
      bestErrorCode = browserAttempt.errorCode;
    }
  }

  // 4. Graceful offline fallback: if we have a recent saved real GPS point (< 24h), use it instead of failing hard
  if (allowStaleOfflineFallback) {
    const saved = loadSavedGpsRecord();
    if (saved && saved.ts > 0 && Date.now() - saved.ts <= OFFLINE_FALLBACK_CACHE_MAX_AGE_MS) {
      return {
        fix: {
          coords: saved.coords,
          accuracy_m: saved.accuracy_m,
          source: 'cached',
          timestamp: saved.ts,
          isLastKnown: true,
        },
        permissionState: permState,
        usedOfflineCache: true,
      };
    }
  }

  const desc = describeGeolocationError(bestErrorCode);
  return {
    fix: null,
    errorCode: bestErrorCode,
    errorTitle: desc.title,
    errorDetail: desc.detail,
    permissionState: permState,
  };
}

/**
 * Backwards-compatible helper returning only the GeolocationFix or null.
 */
export async function detectUserLocation(options?: {
  highAccuracy?: boolean;
  timeoutMs?: number;
  forceFresh?: boolean;
  useCache?: boolean;
  cacheTtlMs?: number;
}): Promise<GeolocationFix | null> {
  const attempt = await detectUserLocationDetailed(options);
  return attempt.fix;
}

export interface LiveGpsSample {
  lat: number;
  lng: number;
  accuracy_m: number;
  ele_m: number | null;
  timestampMs: number;
}

export interface LiveGpsWatchHandle {
  stop: () => void;
}

/**
 * Starts a continuous live GPS watcher for in-app route recording.
 * - On Android Capacitor: uses direct LocationManager (`NativeGps`) polling to avoid GMS crashes offline.
 * - On Web / Desktop / iOS: uses `navigator.geolocation.watchPosition` with `enableHighAccuracy: true`.
 */
export function startLiveLocationWatch(callbacks: {
  onSample: (sample: LiveGpsSample) => void;
  onError?: (code: GeolocationErrorCode, message: string) => void;
  intervalMs?: number;
}): LiveGpsWatchHandle {
  let stopped = false;
  let watchId: number | null = null;
  let timerId: ReturnType<typeof setTimeout> | null = null;

  if (isAndroidCapacitor()) {
    const pollMs = callbacks.intervalMs ?? 3000;
    const pollLoop = async () => {
      if (stopped) return;
      try {
        const res = await resolveAndroidDirectLocation(true, 6500, true);
        if (stopped) return;
        if (res.fix) {
          callbacks.onSample({
            lat: res.fix.coords.lat,
            lng: res.fix.coords.lng,
            accuracy_m: res.fix.accuracy_m ?? 15,
            ele_m: null,
            timestampMs: res.fix.timestamp ?? Date.now(),
          });
        } else if (res.errorCode && (res.errorCode === 'permission_denied' || res.errorCode === 'location_disabled')) {
          const desc = describeGeolocationError(res.errorCode);
          callbacks.onError?.(res.errorCode, desc.title);
          return;
        }
      } catch {
        // Transient read timeout; keep watching on next interval
      }
      if (!stopped) {
        timerId = setTimeout(pollLoop, pollMs);
      }
    };
    void pollLoop();
    return {
      stop: () => {
        stopped = true;
        if (timerId) clearTimeout(timerId);
      },
    };
  }

  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    try {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (stopped) return;
          const coords = pos.coords;
          const lat = coords.latitude;
          const lng = coords.longitude;
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
          const accuracy_m = Math.round(coords.accuracy || 15);
          saveGpsOrigin({ lat, lng }, accuracy_m);
          callbacks.onSample({
            lat,
            lng,
            accuracy_m,
            ele_m: typeof coords.altitude === 'number' && Number.isFinite(coords.altitude) ? coords.altitude : null,
            timestampMs: pos.timestamp || Date.now(),
          });
        },
        (err) => {
          if (stopped) return;
          const code: GeolocationErrorCode =
            err.code === 1
              ? 'permission_denied'
              : err.code === 3
                ? 'timeout'
                : 'position_unavailable';
          const desc = describeGeolocationError(code);
          callbacks.onError?.(code, desc.title);
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 15000,
        }
      );
    } catch {
      callbacks.onError?.('position_unavailable', 'Не удалось запустить GPS-трекинг.');
    }
  } else {
    callbacks.onError?.('unsupported', 'Геолокация не поддерживается на устройстве.');
  }

  return {
    stop: () => {
      stopped = true;
      if (watchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        try {
          navigator.geolocation.clearWatch(watchId);
        } catch {
          // ignore
        }
      }
      if (timerId) clearTimeout(timerId);
    },
  };
}

