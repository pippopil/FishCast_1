import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronUp, Filter, RefreshCw, Search, WifiOff, X } from 'lucide-react';
import { FishMap, type HistoricMapOverlay, type MapLayerToggles } from './components/FishMap';
import { TopNav, type AppTab } from './components/TopNav';
import { WaterBodySheet } from './components/WaterBodySheet';
import { WaterBodiesDirectory } from './components/WaterBodiesDirectory';
import { SpeciesReference } from './components/SpeciesReference';
import { DiaryAndProfile } from './components/DiaryAndProfile';
import { QuickMarkModal } from './components/QuickMarkModal';
import { GoodBiteWidget } from './components/GoodBiteWidget';
import { BiteAlertsModal } from './components/BiteAlertsModal';
import { LiveTrackDock } from './components/LiveTrackDock';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { useRealtimeReports } from './hooks/useRealtimeReports';
import {
  apiUrl,
  buildFallbackWeather,
  discoverOsmWaterBodiesDirect,
  fetchOpenMeteoWeatherDirect,
  getApiBaseUrl,
  hasRemoteBackendApi,
  isCapacitorNative,
  searchWaterBodiesDirect,
} from './lib/apiClient';
import {
  analyzeWaterBody,
  applySpeciesVerificationVote,
  buildBiteForecastMetadata,
  buildSplitRouteMetrics,
  computeFIndexForecast,
  detectProspectiveZones,
  evaluateFIndexAlerts,
  evaluateGoodBiteWaterBodies,
  getWaterBodyImageBounds,
  haversineMeters,
  recommendLures,
  validateCatchReportInput,
  validateDepthPointInput,
  type SonarImportPoint,
} from './lib/fishLogic';
import {
  GPSFilter,
  checkLocationPermission,
  describeGeolocationError,
  detectUserLocationDetailed,
  ensureLocationPermission,
  isMobileDeviceContext,
  loadSavedGpsOrigin,
  saveGpsOrigin,
  startLiveLocationWatch,
  type GeolocationErrorCode,
  type LiveGpsWatchHandle,
} from './lib/geolocation';
import { assessCrayfishPresence } from './data/crayfishData';
import {
  filterWaterBodiesByRegionAndScale,
  getRegionById,
  isMajorWaterBody,
} from './lib/regions';
import {
  getNotificationPermissionState,
  requestPWANotificationPermission,
  sendPWABiteNotification,
  type PWANotificationPermission,
} from './lib/notifications';
import {
  downloadOfflineMapRegion,
  isPointInBbox,
  removeOfflineRegionTiles,
  type OfflineDownloadProgress,
} from './lib/offlineMapRegions';
import { estimateZoomForBbox } from './lib/gpxParser';
import {
  WAYPOINT_KIND_META,
  addRecordingWaypoint,
  appendRecordingSample,
  createRecordingSession,
  finalizeRecordingSession,
  pauseRecordingSession,
  resumeRecordingSession,
} from './lib/trackRecorder';
import {
  SEED_ACCESS_POINTS,
  SEED_BATHYMETRY_POINTS,
  SEED_DATA_VERSION,
  SEED_KNOTS,
  SEED_REPORTS,
  SEED_SPECIES,
  SEED_WATER_BODIES,
} from './data/seedData';
import type {
  BathymetryPoint,
  BiteAlertEvent,
  BiteAlertLogEntry,
  BiteAlertSettings,
  BiteForecastResponse,
  CatchReport,
  FishAbundance,
  FishSpecies,
  GoodBiteWaterBodyItem,
  GpxRouteTrack,
  KnotGuide,
  LatLng,
  LiveRecordingSession,
  MapBbox,
  NearbyWaterBody,
  OfflineMapRegion,
  ReportOutcome,
  ReportVisibility,
  ReportWeatherVector,
  RouteMultiResult,
  ThemeMode,
  UserProfile,
  WaterBody,
  WaterBodyAnalysis,
  WaterBodyType,
  WaypointKind,
  WeatherSnapshot,
} from './lib/types';
import { mergeSpeciesCatalog, offlineDb, type KnotsCacheMeta } from './utils/offlineDb';

const DEFAULT_ORIGIN: LatLng = { lat: 55.975, lng: 36.825 };
const DEFAULT_LOCAL_PROFILE: UserProfile = {
  id: 'local-angler',
  email: 'local@device',
  nickname: 'Рыбак',
  verified: true,
  privacy_default: 'private',
  created_at: '2026-01-01T00:00:00.000Z',
};
const DEFAULT_ALERT_SETTINGS: BiteAlertSettings = {
  enabled: true,
  threshold: 75,
  scope: 'favorites_and_nearby',
  nearby_radius_km: 35,
  last_notified: {},
};

function readInitialThemeMode(): ThemeMode {
  try {
    const raw = localStorage.getItem('fishcast_theme_mode');
    if (raw === 'day' || raw === 'glare' || raw === 'night') return raw;
  } catch {
    // ignore storage read errors
  }
  return 'day';
}

export default function App() {
  const { isOnline, manualOffline, setManualOffline } = useOnlineStatus();
  const [themeMode, setThemeMode] = useState<ThemeMode>(readInitialThemeMode);
  const [activeTab, setActiveTab] = useState<AppTab>('map');

  // Core data states (instant first-paint from seed data, refreshed from IndexedDB / API)
  const [waterBodies, setWaterBodies] = useState<WaterBody[]>(SEED_WATER_BODIES);
  const [nearbyItems, setNearbyItems] = useState<NearbyWaterBody[]>([]);
  const [selectedWaterBody, setSelectedWaterBody] = useState<WaterBody | null>(SEED_WATER_BODIES[0] ?? null);
  const [speciesList, setSpeciesList] = useState<FishSpecies[]>(SEED_SPECIES);
  const [knotsList, setKnotsList] = useState<KnotGuide[]>(SEED_KNOTS);
  const [knotsCacheMeta, setKnotsCacheMeta] = useState<KnotsCacheMeta | null>(null);
  const [reports, setReports] = useState<CatchReport[]>(SEED_REPORTS);
  const [depthPoints, setDepthPoints] = useState<BathymetryPoint[]>([]);
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
  const [forecast, setForecast] = useState<BiteForecastResponse | null>(null);
  const [forecastLoading, setForecastLoading] = useState(false);
  const [analysis, setAnalysis] = useState<WaterBodyAnalysis | null>(null);
  const [reconRunning, setReconRunning] = useState(false);
  const [routeResult, setRouteResult] = useState<RouteMultiResult | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [user, setUser] = useState<UserProfile>(DEFAULT_LOCAL_PROFILE);

  // Filters & interactive controls
  const [selectedFishId, setSelectedFishId] = useState('pike');
  const [selectedRegionId, setSelectedRegionId] = useState('all');
  const [majorOnly, setMajorOnly] = useState(false);
  const [radiusKm, setRadiusKm] = useState(35);
  const [includeUnnamed, setIncludeUnnamed] = useState(true);
  const [avoidUnpaved, setAvoidUnpaved] = useState(true);
  const [reportSpeciesFilter, setReportSpeciesFilter] = useState('all');
  const [reportSinceFilter, setReportSinceFilter] = useState('all');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    {
      id: string;
      title: string;
      subtitle: string;
      water_body_id: string | null;
      lat?: number;
      lng?: number;
      is_water_body?: boolean;
      water_type?: WaterBodyType;
    }[]
  >([]);
  const [discoveringOsm, setDiscoveringOsm] = useState(false);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [mapFocusPoint, setMapFocusPoint] = useState<{ lat: number; lng: number; zoom?: number; ts: number } | null>(null);

  useEffect(() => {
    const handleQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  // Map & Modal states
  const [layers, setLayers] = useState<MapLayerToggles>({
    baseStyle: 'scheme',
    contours: true,
    heatmap: true,
    fishActivityHeatmap: true,
    gpxTracks: true,
    prospective: true,
    openSeaMap: false,
    topoOverlay: false,
    historicOpacity: 0.55,
  });
  const [historicOverlay, setHistoricOverlay] = useState<HistoricMapOverlay | null>(null);
  const [pickDepthMode, setPickDepthMode] = useState(false);
  const [pickedCoords, setPickedCoords] = useState<LatLng | null>(null);
  const [quickMarkOpen, setQuickMarkOpen] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [goodBiteSpeciesId, setGoodBiteSpeciesId] = useState('all');
  const [goodBiteDay, setGoodBiteDay] = useState<'Сегодня' | 'Завтра'>('Сегодня');
  const [goodBiteExpandedDesktop, setGoodBiteExpandedDesktop] = useState(true);
  const [goodBiteMobileOpen, setGoodBiteMobileOpen] = useState(false);
  const [userOrigin, setUserOrigin] = useState<LatLng>(() => loadSavedGpsOrigin() ?? DEFAULT_ORIGIN);
  const [usingRealGps, setUsingRealGps] = useState<boolean>(() => Boolean(loadSavedGpsOrigin()));
  const [locatingGps, setLocatingGps] = useState(false);
  const [recordingSession, setRecordingSession] = useState<LiveRecordingSession | null>(null);
  const [layerMenuToggleSignal, setLayerMenuToggleSignal] = useState(0);
  const [locationError, setLocationError] = useState<{
    code: GeolocationErrorCode;
    title: string;
    detail: string;
  } | null>(null);
  const [referenceSection, setReferenceSection] = useState<'species' | 'crayfish' | 'knots'>('species');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Favorites, PWA Bite Alerts & Offline Map Regions
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [alertSettings, setAlertSettings] = useState<BiteAlertSettings>(DEFAULT_ALERT_SETTINGS);
  const [alertHistory, setAlertHistory] = useState<BiteAlertLogEntry[]>([]);
  const [alertsModalOpen, setAlertsModalOpen] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<PWANotificationPermission>(() =>
    getNotificationPermissionState()
  );
  const [offlineRegions, setOfflineRegions] = useState<OfflineMapRegion[]>([]);
  const [gpxTracks, setGpxTracks] = useState<GpxRouteTrack[]>([]);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const alertDispatchLockRef = useRef<Set<string>>(new Set());
  const waterBodiesRef = useRef<WaterBody[]>(waterBodies);
  const mobileGpsBootstrappedRef = useRef(false);
  const liveWatchRef = useRef<LiveGpsWatchHandle | null>(null);
  const liveGpsFilterRef = useRef<GPSFilter>(new GPSFilter());

  useEffect(() => {
    waterBodiesRef.current = waterBodies;
  }, [waterBodies]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 4000);
  }, []);

  // Sync theme mode ('day' | 'glare' | 'night') on <html> + IndexedDB
  useEffect(() => {
    document.documentElement.dataset.theme = themeMode;
    document.documentElement.classList.toggle('dark', themeMode === 'night');
    void offlineDb.saveThemeMode(themeMode);
  }, [themeMode]);

  const handleCycleTheme = useCallback(() => {
    setThemeMode((prev) => (prev === 'day' ? 'glare' : prev === 'glare' ? 'night' : 'day'));
  }, []);

  // WebSocket realtime handler (idempotent by id & client_event_id)
  const handleIncomingReport = useCallback((incoming: CatchReport) => {
    setReports((prev) => {
      if (prev.some((r) => r.id === incoming.id || r.client_event_id === incoming.client_event_id)) {
        return prev;
      }
      return [incoming, ...prev];
    });
  }, []);

  const handleIncomingDepthPoint = useCallback((pt: BathymetryPoint) => {
    setDepthPoints((prev) => {
      if (prev.some((p) => p.id === pt.id)) return prev;
      return [...prev, pt];
    });
  }, []);

  const { wsConnected } = useRealtimeReports({
    isOnline,
    onNewReport: handleIncomingReport,
    onNewDepthPoint: handleIncomingDepthPoint,
  });

  const [alertsReady, setAlertsReady] = useState(false);

  // Defer heavy cross-catalog alert scoring slightly so mobile first paint & map init finish smoothly without ANR/OOM
  useEffect(() => {
    const timer = setTimeout(() => setAlertsReady(true), 700);
    return () => clearTimeout(timer);
  }, []);

  // Hydrate persistent favorites, alert settings, local profile, live recording, and GPX tracks
  useEffect(() => {
    let active = true;
    async function loadPreferences() {
      try {
        const [
          favs,
          savedAlerts,
          savedHistory,
          savedRegions,
          savedGpxTracks,
          savedProfile,
          savedTheme,
          savedRecording,
        ] = await Promise.all([
          offlineDb.getFavoriteIds().catch(() => [] as string[]),
          offlineDb.getAlertSettings().catch(() => null),
          offlineDb.getAlertHistory().catch(() => [] as BiteAlertLogEntry[]),
          offlineDb.getOfflineRegions().catch(() => [] as OfflineMapRegion[]),
          offlineDb.getGpxTracks().catch(() => [] as GpxRouteTrack[]),
          offlineDb.getLocalProfile().catch(() => null),
          offlineDb.getThemeMode().catch(() => null),
          offlineDb.getActiveRecording().catch(() => null),
        ]);
        if (!active) return;
        setFavoriteIds(favs);
        if (savedAlerts) setAlertSettings(savedAlerts);
        setAlertHistory(savedHistory);
        setOfflineRegions(savedRegions);
        setGpxTracks(savedGpxTracks);
        if (savedProfile) setUser(savedProfile);
        if (savedTheme) setThemeMode(savedTheme);
        if (savedRecording) setRecordingSession(savedRecording);
        setNotificationPermission(getNotificationPermissionState());
      } catch {
        // Continue with defaults if IndexedDB is temporarily locked on mobile WebView
      } finally {
        if (active) setPrefsLoaded(true);
      }
    }
    void loadPreferences();
    return () => {
      active = false;
    };
  }, []);

  // Initial bootstrap (network-first when remote backend exists, instant IndexedDB/seed offline fallback)
  useEffect(() => {
    let active = true;
    async function hydrateOfflineOrStandalone(fetchDirectWeather: boolean) {
      const [cachedWbs, cachedRef, cachedKnots, cachedKnotsMeta, cachedReports, cachedWeather, lastWb] =
        await Promise.all([
          offlineDb.getWaterBodies().catch(() => [] as WaterBody[]),
          offlineDb.getSpeciesAndKnots().catch(() => ({ species: [] as FishSpecies[], knots: [] as KnotGuide[] })),
          offlineDb.getKnotsCache().catch(() => [] as KnotGuide[]),
          offlineDb.getKnotsCacheMeta().catch(() => null),
          offlineDb.getReportsCache().catch(() => [] as CatchReport[]),
          offlineDb.getWeather().catch(() => null),
          offlineDb.getLastOpenedWaterBody().catch(() => null),
        ]);
      if (!active) return;

      const wbs = cachedWbs.length > 0 ? cachedWbs : SEED_WATER_BODIES;
      const sp = mergeSpeciesCatalog(cachedRef.species, SEED_SPECIES);
      const kn =
        cachedKnots.length > 0
          ? cachedKnots
          : cachedRef.knots.length > 0
            ? cachedRef.knots
            : SEED_KNOTS;
      const reps = cachedReports.length > 0 ? cachedReports : SEED_REPORTS;
      const initialWx = cachedWeather ?? buildFallbackWeather(DEFAULT_ORIGIN.lat, DEFAULT_ORIGIN.lng);

      setWaterBodies(wbs);
      setSpeciesList(sp);
      setKnotsList(kn);
      setReports(reps);
      setWeather(initialWx);

      if (cachedKnotsMeta) {
        setKnotsCacheMeta(cachedKnotsMeta);
      } else {
        const savedMeta = await offlineDb.saveKnotsCache(kn).catch(() => null);
        if (active && savedMeta) setKnotsCacheMeta(savedMeta);
      }

      if (lastWb) {
        setSelectedWaterBody(lastWb.water_body);
        setDepthPoints(lastWb.depth_points);
        setAnalysis(lastWb.analysis);
        if (lastWb.forecast) setForecast(lastWb.forecast);
      } else if (wbs.length > 0) {
        setSelectedWaterBody((prev) => prev ?? wbs[0]);
      }

      // Persist seed/merged data safely without crashing if storage quota is tight
      void Promise.all([
        offlineDb.saveWaterBodies(wbs),
        offlineDb.saveSpeciesAndKnots(sp, kn),
        offlineDb.saveReportsCache(reps),
        offlineDb.saveWeather(initialWx),
      ]).catch(() => undefined);

      // In standalone online APK, refresh weather directly from Open-Meteo in background
      if (fetchDirectWeather && isOnline) {
        const directWx = await fetchOpenMeteoWeatherDirect(DEFAULT_ORIGIN.lat, DEFAULT_ORIGIN.lng).catch(() => null);
        if (active && directWx) {
          setWeather(directWx);
          void offlineDb.saveWeather(directWx).catch(() => undefined);
        }
      }
    }

    async function bootstrap() {
      try {
        const storedSeedVersion = await offlineDb.getSeedVersion().catch(() => 0);
        if (storedSeedVersion !== SEED_DATA_VERSION) {
          await offlineDb.clearStaleSeedCaches().catch(() => undefined);
          await offlineDb.setSeedVersion(SEED_DATA_VERSION).catch(() => undefined);
        }

        // Preserve any locally created reports/water bodies over remote resets
        const localReports = await offlineDb.getReportsCache().catch(() => [] as CatchReport[]);
        const canUseBackend = isOnline && hasRemoteBackendApi();
        if (!canUseBackend) {
          await hydrateOfflineOrStandalone(isOnline);
          return;
        }

        // Stale-While-Revalidate for speciesList: serve IndexedDB cache immediately and force-revalidate on stable connection
        const fetchFreshSpecies = async (): Promise<FishSpecies[]> => {
          const res = await fetch(apiUrl(`/api/v1/species?v=${SEED_DATA_VERSION}`), { cache: 'no-store' });
          if (!res.ok) throw new Error('Species fetch failed');
          const json = (await res.json()) as { species?: FishSpecies[] };
          return mergeSpeciesCatalog(Array.isArray(json.species) ? json.species : [], SEED_SPECIES);
        };

        const swrSpecies = await offlineDb
          .getSpeciesListSWR({
            fetcher: fetchFreshSpecies,
            fallback: SEED_SPECIES,
            isOnline,
            forceRevalidate: isOnline,
            onRevalidated: (fresh) => {
              if (active && fresh.length > 0) {
                setSpeciesList(mergeSpeciesCatalog(fresh, SEED_SPECIES));
              }
            },
          })
          .catch(() => ({ species: SEED_SPECIES, source: 'fallback' as const, revalidating: false }));
        if (active && swrSpecies.species.length > 0) {
          setSpeciesList(mergeSpeciesCatalog(swrSpecies.species, SEED_SPECIES));
        }

        try {
          const [wbRes, spRes, knotsRes, repRes, weatherRes] = await Promise.all([
            fetch(apiUrl('/api/v1/water-bodies?include_unnamed=true')),
            fetch(apiUrl(`/api/v1/species?v=${SEED_DATA_VERSION}`), { cache: 'no-store' }),
            fetch(apiUrl('/api/v1/knots')),
            fetch(apiUrl('/api/v1/reports')),
            fetch(apiUrl(`/api/v1/weather?lat=${DEFAULT_ORIGIN.lat}&lng=${DEFAULT_ORIGIN.lng}`)),
          ]);

          const [wbJson, spJson, knotsJson, repJson, weatherJson] = await Promise.all([
            wbRes.json(),
            spRes.json(),
            knotsRes.ok ? knotsRes.json() : Promise.resolve({ items: null }),
            repRes.json(),
            weatherRes.json(),
          ]);

          if (!active) return;
          const cachedWbs = await offlineDb.getWaterBodies().catch(() => [] as WaterBody[]);
          const wbById = new Map<string, WaterBody>();
          for (const w of wbJson.items ?? []) wbById.set(w.id, w);
          for (const cw of cachedWbs) {
            if (cw.source === 'user' || cw.verified_species?.length) {
              const existing = wbById.get(cw.id);
              wbById.set(cw.id, existing ? { ...existing, ...cw } : cw);
            }
          }
          const wbs: WaterBody[] = Array.from(wbById.values());

          const sp: FishSpecies[] = mergeSpeciesCatalog(
            Array.isArray(spJson.species) ? spJson.species : [],
            SEED_SPECIES
          );
          const kn: KnotGuide[] =
            Array.isArray(knotsJson.items) && knotsJson.items.length > 0
              ? knotsJson.items
              : spJson.knots ?? [];

          // Standalone-first merge for catch reports (local device records always preserved)
          const repById = new Map<string, CatchReport>();
          for (const r of localReports) repById.set(r.id, r);
          for (const r of repJson.items ?? []) {
            if (!repById.has(r.id)) repById.set(r.id, r);
          }
          const reps: CatchReport[] = Array.from(repById.values()).sort(
            (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
          );

          setWaterBodies(wbs);
          setSpeciesList(sp);
          setKnotsList(kn);
          setReports(reps);
          setWeather(weatherJson.weather ?? null);

          if (wbs.length > 0) {
            setSelectedWaterBody((prev) =>
              prev ? wbs.find((w) => w.id === prev.id) ?? wbs[0] : wbs[0]
            );
          }

          const [, knotsMeta] = await Promise.all([
            offlineDb.saveWaterBodies(wbs),
            offlineDb.saveSpeciesAndKnots(sp, kn),
            offlineDb.saveReportsCache(reps),
            weatherJson.weather ? offlineDb.saveWeather(weatherJson.weather) : Promise.resolve(),
          ]);
          if (active) setKnotsCacheMeta(knotsMeta);
        } catch {
          await hydrateOfflineOrStandalone(isOnline);
        }
      } catch {
        // Ultimate safety net: keep embedded seed data active so the app never crashes offline
        if (active) {
          setWaterBodies((prev) => (prev.length > 0 ? prev : SEED_WATER_BODIES));
          setSpeciesList((prev) => (prev.length > 0 ? prev : SEED_SPECIES));
          setKnotsList((prev) => (prev.length > 0 ? prev : SEED_KNOTS));
          setReports((prev) => (prev.length > 0 ? prev : SEED_REPORTS));
        }
      }
    }
    void bootstrap();
    return () => {
      active = false;
    };
  }, [isOnline]);

  const handleRefreshKnotsCache = useCallback(async () => {
    if (!isOnline) {
      const cached = await offlineDb.getKnotsCache();
      if (cached.length > 0) setKnotsList(cached);
      const meta = await offlineDb.getKnotsCacheMeta();
      if (meta) setKnotsCacheMeta(meta);
      return;
    }
    try {
      const res = await fetch(apiUrl('/api/v1/knots'));
      if (res.ok) {
        const json = (await res.json()) as { items?: KnotGuide[] };
        const items = Array.isArray(json.items) && json.items.length > 0 ? json.items : knotsList;
        setKnotsList(items);
        const meta = await offlineDb.saveKnotsCache(items);
        setKnotsCacheMeta(meta);
        showToast(`Справочник узлов (${meta.count}) обновлён и сохранён в IndexedDB для офлайн-режима.`);
        return;
      }
    } catch {
      // Fallback to caching current list
    }
    const meta = await offlineDb.saveKnotsCache(knotsList);
    setKnotsCacheMeta(meta);
    showToast(`Справочник узлов (${meta.count}) сохранён в IndexedDB.`);
  }, [isOnline, knotsList, showToast]);

  // Fetch nearby list when radius, origin, region, majorOnly or includeUnnamed changes (with standalone fallback)
  useEffect(() => {
    const computeLocalNearby = () => {
      const regionActive = selectedRegionId !== 'all' && Boolean(getRegionById(selectedRegionId));
      const base = filterWaterBodiesByRegionAndScale(waterBodies, {
        regionId: selectedRegionId,
        majorOnly,
      });
      const filtered = base
        .filter((wb) => (includeUnnamed ? true : wb.name !== null && wb.name.trim().length > 0))
        .map((wb) => {
          const straight_distance_m = Math.round(haversineMeters(userOrigin, wb.center));
          const accessPoints = SEED_ACCESS_POINTS.filter((ap) => ap.water_body_id === wb.id);
          const route = buildSplitRouteMetrics({
            origin: userOrigin,
            waterBody: wb,
            accessPoints,
            avoidUnpaved,
          });
          return {
            water_body: wb,
            straight_distance_m,
            driving_distance_m: route.driving_segment?.distance_m ?? null,
            driving_duration_s: route.driving_segment?.duration_s ?? null,
            walking_distance_m: route.walking_segment.distance_m,
            walking_duration_s: route.walking_segment.duration_s,
            driving_available: route.driving_available,
          } satisfies NearbyWaterBody;
        })
        .filter((item) => regionActive || item.straight_distance_m <= radiusKm * 1000)
        .sort((a, b) => a.straight_distance_m - b.straight_distance_m);
      setNearbyItems(filtered);
    };

    if (!isOnline || !hasRemoteBackendApi()) {
      computeLocalNearby();
      return;
    }

    const qs = new URLSearchParams({
      lat: String(userOrigin.lat),
      lng: String(userOrigin.lng),
      radius: String(radiusKm),
      include_unnamed: String(includeUnnamed),
      region_id: selectedRegionId,
      major_only: String(majorOnly),
    });

    fetch(apiUrl(`/api/v1/water-bodies/nearby?${qs.toString()}`))
      .then((r) => r.json())
      .then((json: { items?: NearbyWaterBody[] }) => {
        if (json.items) {
          setNearbyItems(json.items);
        } else {
          computeLocalNearby();
        }
      })
      .catch(() => {
        computeLocalNearby();
      });
  }, [
    isOnline,
    radiusKm,
    includeUnnamed,
    selectedRegionId,
    majorOnly,
    waterBodies,
    userOrigin.lat,
    userOrigin.lng,
    avoidUnpaved,
  ]);

  // Fetch filtered reports
  useEffect(() => {
    if (!isOnline || !hasRemoteBackendApi()) return;
    const params = new URLSearchParams();
    if (reportSpeciesFilter !== 'all') params.set('species', reportSpeciesFilter);
    if (reportSinceFilter !== 'all') params.set('since', reportSinceFilter);
    if (verifiedOnly) params.set('verified_only', 'true');

    fetch(apiUrl(`/api/v1/reports?${params.toString()}`))
      .then((r) => r.json())
      .then((json: { items?: CatchReport[] }) => {
        if (json.items) {
          setReports(json.items);
          void offlineDb.saveReportsCache(json.items).catch(() => undefined);
        }
      })
      .catch(() => {});
  }, [isOnline, reportSpeciesFilter, reportSinceFilter, verifiedOnly]);

  // Load selected water body details (bathymetry, analysis, forecast, weather)
  useEffect(() => {
    if (!selectedWaterBody) return;
    let active = true;
    const wb = selectedWaterBody;
    setPickedCoords(null);
    setRouteResult(null);

    async function mergeWaterBodyDepthPoints(basePts: BathymetryPoint[]): Promise<BathymetryPoint[]> {
      const localPts = await offlineDb.getLocalDepthPoints(wb.id).catch(() => [] as BathymetryPoint[]);
      if (localPts.length === 0) return basePts;
      const byId = new Map<string, BathymetryPoint>();
      for (const p of basePts) byId.set(p.id, p);
      for (const p of localPts) byId.set(p.id, p);
      return Array.from(byId.values());
    }

    async function computeAndApplyLocalDetails(allowOnlineWeather: boolean) {
      const basePts = SEED_BATHYMETRY_POINTS.filter((p) => p.water_body_id === wb.id);
      const pts = await mergeWaterBodyDepthPoints(basePts);
      const an = analyzeWaterBody({
        waterBody: wb,
        crowdReportCount: reports.filter((r) => r.water_body_id === wb.id && r.outcome !== 'no_bite').length,
      });
      const cachedWx = await offlineDb.getWeather().catch(() => null);
      const wx =
        (allowOnlineWeather ? await fetchOpenMeteoWeatherDirect(wb.center.lat, wb.center.lng).catch(() => null) : null) ??
        cachedWx ??
        buildFallbackWeather(wb.center.lat, wb.center.lng);
      const sp = speciesList.find((s) => s.id === selectedFishId) ?? SEED_SPECIES[0];
      const nowDate = new Date();
      const slots = computeFIndexForecast({
        species: sp,
        weather: wx,
        baseDate: nowDate,
        waterBody: wb,
        reports,
      });
      const meta = buildBiteForecastMetadata({
        weather: wx,
        species: sp,
        waterBody: wb,
        reports,
        baseDate: nowDate,
      });
      const fc: BiteForecastResponse = {
        lat: wb.center.lat,
        lng: wb.center.lng,
        fish_id: sp.id,
        fish_name: sp.name,
        water_body_id: wb.id,
        source: 'open-meteo-fallback',
        cached: !allowOnlineWeather,
        disclaimer: allowOnlineWeather
          ? 'Автономный вероятностный расчёт F-Индекса по почасовым данным Open-Meteo, параметрам водоёма и локальным отчётам.'
          : 'Офлайн-расчёт F-Индекса по локальному кэшу погоды, параметрам водоёма и сохранённым отчётам.',
        slots,
        ...meta,
      };
      if (!active) return;
      setDepthPoints(pts);
      setAnalysis(an);
      setWeather(wx);
      setForecast(fc);
      void offlineDb
        .saveLastOpenedWaterBody({
          water_body: wb,
          access_points: SEED_ACCESS_POINTS.filter((ap) => ap.water_body_id === wb.id),
          depth_points: pts,
          analysis: an,
          forecast: fc,
          cached_at: new Date().toISOString(),
        })
        .catch(() => undefined);
    }

    async function loadDetails() {
      if (!isOnline) {
        const cached = await offlineDb.getLastOpenedWaterBody(wb.id).catch(() => null);
        if (active && cached && cached.forecast && cached.forecast.fish_id === selectedFishId) {
          const mergedPts = await mergeWaterBodyDepthPoints(cached.depth_points);
          if (!active) return;
          setDepthPoints(mergedPts);
          setAnalysis(cached.analysis);
          setForecast(cached.forecast);
          return;
        }
        await computeAndApplyLocalDetails(false);
        return;
      }

      if (!hasRemoteBackendApi()) {
        setForecastLoading(true);
        try {
          await computeAndApplyLocalDetails(true);
        } finally {
          if (active) setForecastLoading(false);
        }
        return;
      }

      try {
        setForecastLoading(true);
        const [detailRes, forecastRes, weatherRes] = await Promise.all([
          fetch(apiUrl(`/api/v1/water-bodies/${wb.id}`)),
          fetch(
            apiUrl(
              `/api/v1/forecast?lat=${wb.center.lat}&lng=${wb.center.lng}&fish_id=${selectedFishId}&water_body_id=${encodeURIComponent(wb.id)}`
            )
          ),
          fetch(apiUrl(`/api/v1/weather?lat=${wb.center.lat}&lng=${wb.center.lng}`)),
        ]);
        const [detailJson, forecastJson, weatherJson] = await Promise.all([
          detailRes.json(),
          forecastRes.json(),
          weatherRes.json(),
        ]);
        if (!active) return;
        const pts = await mergeWaterBodyDepthPoints(detailJson.depth_points ?? []);
        if (!active) return;
        const an: WaterBodyAnalysis =
          detailJson.analysis ?? analyzeWaterBody({ waterBody: wb, crowdReportCount: 0 });
        setDepthPoints(pts);
        setAnalysis(an);
        setForecast(forecastJson);
        if (weatherJson.weather) setWeather(weatherJson.weather);

        await offlineDb
          .saveLastOpenedWaterBody({
            water_body: wb,
            access_points: detailJson.access_points ?? [],
            depth_points: pts,
            analysis: an,
            forecast: forecastJson,
            cached_at: new Date().toISOString(),
          })
          .catch(() => undefined);
      } catch {
        await computeAndApplyLocalDetails(isOnline);
      } finally {
        if (active) setForecastLoading(false);
      }
    }

    void loadDetails();
    return () => {
      active = false;
    };
  }, [selectedWaterBody?.id, selectedFishId, isOnline, reports.length]);

  // Derived prospective zones & lure recommendations
  const prospectiveZones = useMemo(() => detectProspectiveZones(depthPoints), [depthPoints]);

  const activeSpecies = useMemo(
    () => speciesList.find((s) => s.id === selectedFishId) ?? speciesList[0],
    [speciesList, selectedFishId]
  );

  const recommendations = useMemo(() => {
    if (!activeSpecies) return [];
    return recommendLures({
      species: activeSpecies,
      waterBody: selectedWaterBody,
      month: new Date().getMonth() + 1,
      isIceRegime: forecast?.regime === 'ice',
    });
  }, [activeSpecies, selectedWaterBody, forecast?.regime]);

  // Fallback weather snapshot when offline before first fetch
  const effectiveWeather = useMemo<WeatherSnapshot>(
    () =>
      weather ?? {
        lat: DEFAULT_ORIGIN.lat,
        lng: DEFAULT_ORIGIN.lng,
        captured_at: new Date().toISOString(),
        pressure_hpa: 1015,
        pressure_mmhg: 761,
        pressure_trend: 'steady',
        air_temp_c: 4.5,
        water_temp_c: 5.8,
        wind_speed_ms: 3.8,
        wind_direction_deg: 235,
        wind_direction_label: 'ЮЗ',
        precipitation_mm: 0,
        moon_phase: 'Растущая луна',
        moon_illumination: 50,
        source: 'offline-fallback',
      },
    [weather]
  );

  const visibleWaterBodies = useMemo(() => {
    const filtered = filterWaterBodiesByRegionAndScale(waterBodies, {
      regionId: selectedRegionId,
      majorOnly,
    });
    if (selectedWaterBody && !filtered.some((w) => w.id === selectedWaterBody.id)) {
      return [...filtered, selectedWaterBody];
    }
    return filtered;
  }, [waterBodies, selectedRegionId, majorOnly, selectedWaterBody]);

  const totalIn100Km = useMemo(() => {
    const filtered = filterWaterBodiesByRegionAndScale(waterBodies, {
      regionId: selectedRegionId,
      majorOnly,
    });
    if (selectedRegionId !== 'all') return filtered.length;
    return filtered.filter((wb) => haversineMeters(userOrigin, wb.center) <= 100 * 1000).length;
  }, [waterBodies, userOrigin, selectedRegionId, majorOnly]);

  // Cap mobile candidate set to nearest 40 water bodies (+ favorites) so startup scoring stays fast and low-memory
  const scoringWaterBodies = useMemo(() => {
    if (!isMobileDeviceContext() || waterBodies.length <= 40) return waterBodies;
    const favSet = new Set(favoriteIds);
    const prioritized = [...waterBodies]
      .map((wb) => ({
        wb,
        dist: haversineMeters(userOrigin, wb.center),
        isFav: favSet.has(wb.id),
      }))
      .sort((a, b) => (a.isFav === b.isFav ? a.dist - b.dist : a.isFav ? -1 : 1));
    return prioritized.slice(0, 40).map((item) => item.wb);
  }, [waterBodies, userOrigin, favoriteIds]);

  const goodBiteItems = useMemo(
    () =>
      alertsReady
        ? evaluateGoodBiteWaterBodies({
            origin: userOrigin,
            waterBodies: scoringWaterBodies,
            speciesList,
            weather: effectiveWeather,
            reports,
            baseDate: new Date(),
            radiusKm: 100,
            fishId: goodBiteSpeciesId,
            dayLabel: goodBiteDay,
            minFIndex: 66,
            regionId: selectedRegionId,
            majorOnly,
          })
        : [],
    [
      alertsReady,
      userOrigin,
      scoringWaterBodies,
      speciesList,
      effectiveWeather,
      reports,
      goodBiteSpeciesId,
      goodBiteDay,
      selectedRegionId,
      majorOnly,
    ]
  );

  const allScoredForAlerts = useMemo(
    () =>
      alertsReady
        ? evaluateGoodBiteWaterBodies({
            origin: userOrigin,
            waterBodies: scoringWaterBodies,
            speciesList,
            weather: effectiveWeather,
            reports,
            baseDate: new Date(),
            radiusKm: 1000,
            fishId: 'all',
            dayLabel: 'Сегодня',
            minFIndex: 0,
          })
        : [],
    [alertsReady, userOrigin, scoringWaterBodies, speciesList, effectiveWeather, reports]
  );

  const goodBiteById = useMemo(() => {
    const map: Record<string, GoodBiteWaterBodyItem> = {};
    for (const item of allScoredForAlerts) {
      if (item.distance_km <= 100) {
        map[item.water_body.id] = item;
      }
    }
    return map;
  }, [allScoredForAlerts]);

  const dispatchBiteAlerts = useCallback(
    async (events: BiteAlertEvent[], announceToast = true) => {
      if (events.length === 0) return;
      const nowIso = new Date().toISOString();
      const newLogs: BiteAlertLogEntry[] = [];
      const updatedNotified: Record<string, { f_index: number; notified_at: string }> = {};

      for (const ev of events) {
        updatedNotified[ev.water_body_id] = { f_index: ev.f_index, notified_at: nowIso };
      }

      for (const ev of events.slice(0, 2)) {
        const via = await sendPWABiteNotification({
          title: ev.title,
          body: ev.body,
          tag: `fishcast-bite-${ev.water_body_id}`,
          waterBodyId: ev.water_body_id,
        });
        newLogs.push({
          id: `alert-${Date.now()}-${ev.water_body_id}`,
          water_body_id: ev.water_body_id,
          water_body_name: ev.water_body_name,
          f_index: ev.f_index,
          species_name: ev.best_species_name,
          peak_hour: ev.peak_hour,
          is_favorite: ev.is_favorite,
          delivered_via: via,
          created_at: nowIso,
        });
      }

      setAlertSettings((prev) => {
        const next: BiteAlertSettings = {
          ...prev,
          last_notified: { ...prev.last_notified, ...updatedNotified },
        };
        void offlineDb.saveAlertSettings(next);
        return next;
      });

      setAlertHistory((prev) => {
        const next = [...newLogs, ...prev].slice(0, 30);
        void offlineDb.saveAlertHistory(next);
        return next;
      });

      if (announceToast && newLogs[0]) {
        showToast(`${newLogs[0].water_body_name}: прогноз вырос до F-${newLogs[0].f_index} (${newLogs[0].species_name})`);
      }
    },
    [showToast]
  );

  // Automatic F-Index threshold trigger for favorites & nearby water bodies
  useEffect(() => {
    if (!prefsLoaded || !alertSettings.enabled || allScoredForAlerts.length === 0) return;
    const triggered = evaluateFIndexAlerts({
      items: allScoredForAlerts,
      favoriteIds,
      settings: alertSettings,
    }).filter((ev) => !alertDispatchLockRef.current.has(`${ev.water_body_id}:${ev.f_index}`));

    if (triggered.length === 0) return;
    for (const ev of triggered.slice(0, 2)) {
      alertDispatchLockRef.current.add(`${ev.water_body_id}:${ev.f_index}`);
    }
    void dispatchBiteAlerts(triggered, false);
  }, [prefsLoaded, alertSettings, favoriteIds, allScoredForAlerts, dispatchBiteAlerts]);

  const handleToggleFavorite = useCallback(
    (waterBodyId: string) => {
      setFavoriteIds((prev) => {
        const exists = prev.includes(waterBodyId);
        const next = exists ? prev.filter((id) => id !== waterBodyId) : [...prev, waterBodyId];
        void offlineDb.saveFavoriteIds(next);
        showToast(
          exists
            ? 'Водоём удалён из избранного.'
            : 'Водоём добавлен в избранное — уведомления F-Индекса включены.'
        );
        return next;
      });
    },
    [showToast]
  );

  const handleUpdateAlertSettings = useCallback((next: BiteAlertSettings) => {
    setAlertSettings(next);
    void offlineDb.saveAlertSettings(next);
  }, []);

  const handleRequestNotificationPermission = useCallback(async () => {
    const nextPerm = await requestPWANotificationPermission();
    setNotificationPermission(nextPerm);
    if (nextPerm === 'granted') {
      showToast('Push-уведомления браузера (PWA) активированы.');
    } else if (nextPerm === 'denied') {
      showToast('Доступ к push отклонён — оповещения будут отображаться в журнале.');
    }
  }, [showToast]);

  const handleCheckAlertsNow = useCallback(async () => {
    const events = evaluateFIndexAlerts({
      items: allScoredForAlerts,
      favoriteIds,
      settings: alertSettings,
      force: true,
    });
    if (events.length === 0) {
      showToast(`Нет водоёмов с прогнозом F ≥ ${alertSettings.threshold} по выбранному фильтру.`);
      return;
    }
    await dispatchBiteAlerts(events.slice(0, 1), true);
  }, [allScoredForAlerts, favoriteIds, alertSettings, dispatchBiteAlerts, showToast]);

  const handleDownloadOfflineRegion = useCallback(
    async (params: {
      id: string;
      name: string;
      bbox: MapBbox;
      minZoom: number;
      maxZoom: number;
      signal: AbortSignal;
      onProgress: (done: number, total: number, detail?: OfflineDownloadProgress) => void;
    }) => {
      const region = await downloadOfflineMapRegion({
        ...params,
        waterBodies,
      });

      // Cache water bodies inside this region (access points, bathymetry, analysis & forecast) for full offline navigation
      const covered = waterBodies.filter((wb) => isPointInBbox(wb.center, params.bbox));
      const sp = speciesList.find((s) => s.id === selectedFishId) ?? speciesList[0] ?? SEED_SPECIES[0];
      await Promise.all(
        covered.map(async (wb) => {
          const pts = SEED_BATHYMETRY_POINTS.filter((p) => p.water_body_id === wb.id);
          const aps = SEED_ACCESS_POINTS.filter((ap) => ap.water_body_id === wb.id);
          const an = analyzeWaterBody({
            waterBody: wb,
            crowdReportCount: reports.filter((r) => r.water_body_id === wb.id).length,
          });
          const fc: BiteForecastResponse = {
            lat: wb.center.lat,
            lng: wb.center.lng,
            fish_id: sp.id,
            fish_name: sp.name,
            source: 'open-meteo-fallback',
            cached: true,
            disclaimer: 'Автономный вероятностный расчёт F-Индекса по сохранённому региону.',
            slots: computeFIndexForecast({ species: sp, weather: effectiveWeather, baseDate: new Date() }),
          };
          await offlineDb.saveLastOpenedWaterBody({
            water_body: wb,
            access_points: aps,
            depth_points: pts,
            analysis: an,
            forecast: fc,
            cached_at: region.downloaded_at,
          });
        })
      );

      setOfflineRegions((prev) => {
        const next = [region, ...prev.filter((r) => r.id !== region.id)];
        void offlineDb.saveOfflineRegions(next);
        return next;
      });
      showToast(
        `Область «${region.name}» сохранена в IndexedDB (${region.cached_tiles} плиток, ${region.water_body_ids.length} водоёмов).`
      );
    },
    [waterBodies, speciesList, selectedFishId, reports, effectiveWeather, showToast]
  );

  const handleDeleteOfflineRegion = useCallback(
    async (region: OfflineMapRegion) => {
      const remaining = offlineRegions.filter((r) => r.id !== region.id);
      setOfflineRegions(remaining);
      await offlineDb.saveOfflineRegions(remaining);
      await removeOfflineRegionTiles(region, remaining);
      showToast(`Офлайн-область «${region.name}» удалена из IndexedDB.`);
    },
    [offlineRegions, showToast]
  );

  const handleImportGpxTrack = useCallback(
    async (track: GpxRouteTrack) => {
      setGpxTracks((prev) => {
        const next = [track, ...prev];
        void offlineDb.saveGpxTracks(next);
        return next;
      });
      setLayers((prev) => (prev.gpxTracks ? prev : { ...prev, gpxTracks: true }));
      showToast(`GPX-маршрут «${track.name}» добавлен слоем на карту.`);
    },
    [showToast]
  );

  const handleToggleGpxTrackVisibility = useCallback((trackId: string) => {
    setGpxTracks((prev) => {
      const next = prev.map((t) => (t.id === trackId ? { ...t, visible: !t.visible } : t));
      void offlineDb.saveGpxTracks(next);
      return next;
    });
  }, []);

  const handleDeleteGpxTrack = useCallback(
    async (trackId: string) => {
      setGpxTracks((prev) => {
        const next = prev.filter((t) => t.id !== trackId);
        void offlineDb.saveGpxTracks(next);
        return next;
      });
      showToast('GPX-маршрут удалён.');
    },
    [showToast]
  );

  const handleFocusGpxTrack = useCallback((track: GpxRouteTrack) => {
    setGpxTracks((prev) => {
      if (prev.some((t) => t.id === track.id && !t.visible)) {
        const next = prev.map((t) => (t.id === track.id ? { ...t, visible: true } : t));
        void offlineDb.saveGpxTracks(next);
        return next;
      }
      return prev;
    });
    setLayers((prev) => (prev.gpxTracks ? prev : { ...prev, gpxTracks: true }));
    const centerLat = (track.bbox.north + track.bbox.south) / 2;
    const centerLng = (track.bbox.east + track.bbox.west) / 2;
    const zoom = estimateZoomForBbox(track.bbox);
    setMapFocusPoint({ lat: centerLat, lng: centerLng, zoom, ts: Date.now() });
    setActiveTab('map');
  }, []);

  // Handlers
  const contourUpgradedIdsRef = useRef<Set<string>>(new Set());

  const handleSelectWaterBody = (wb: WaterBody) => {
    setSelectedWaterBody(wb);
    setActiveTab('map');
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileSheetOpen(true);
    }
    if (
      isOnline &&
      wb.geometry_quality === 'approximate' &&
      !contourUpgradedIdsRef.current.has(wb.id)
    ) {
      contourUpgradedIdsRef.current.add(wb.id);
      const baseName = (wb.name || wb.display_label).replace(/\s*\([^)]*\)\s*/g, ' ').trim();
      if (baseName.length >= 2) {
        void handleDiscoverOsmWaterBodies({
          lat: wb.center.lat,
          lng: wb.center.lng,
          radius_km: 12,
          query: baseName,
          select_title: wb.display_label,
          select_type: wb.type,
          autoSelectNearest: false,
        });
      }
    }
  };

  const handleSearchChange = async (text: string) => {
    setSearchQuery(text);
    const trimmed = text.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      return;
    }
    const normalized = trimmed.replace(/платин/gi, 'плотин').toLowerCase();
    const stopWords = new Set(['в', 'на', 'у', 'под', 'г', 'город', 'городе', 'с', 'село', 'селе', 'р', 'река', 'озеро']);
    const tokens = normalized
      .replace(/[.,()«»"']/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !stopWords.has(t));

    const localMatches = waterBodies
      .filter((w) => {
        const hay = `${w.name ?? ''} ${w.display_label} ${w.region ?? ''}`.toLowerCase();
        if (hay.includes(normalized)) return true;
        if (tokens.length > 0) {
          return tokens.every((t) => {
            const stem = t.length >= 5 ? t.slice(0, t.length - 1) : t;
            return hay.includes(t) || hay.includes(stem);
          });
        }
        return false;
      })
      .slice(0, 6)
      .map((w) => ({
        id: w.id,
        title: w.display_label,
        subtitle: `${w.region} · ${w.area_ha} га`,
        water_body_id: w.id,
        lat: w.center.lat,
        lng: w.center.lng,
        is_water_body: true,
        water_type: w.type,
      }));

    if (!isOnline) {
      setSearchResults(localMatches);
      return;
    }

    // In standalone Capacitor APK without external backend URL, search directly via Nominatim + Photon
    if (isCapacitorNative() && !getApiBaseUrl()) {
      try {
        const directItems = await searchWaterBodiesDirect(trimmed, waterBodies, userOrigin);
        setSearchResults(directItems.length > 0 ? directItems : localMatches);
      } catch {
        setSearchResults(localMatches);
      }
      return;
    }

    try {
      // Do not restrict explicit name search to selectedRegionId / majorOnly so rivers like "река Сейм" are always found
      const qs = new URLSearchParams({
        text: trimmed,
        kind: 'hydro',
        region_id: 'all',
        major_only: 'false',
        lat: String(userOrigin.lat),
        lng: String(userOrigin.lng),
      });
      const res = await fetch(apiUrl(`/api/v1/geocode/search?${qs.toString()}`));
      if (res.status === 429) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      if (res.ok) {
        const json = (await res.json()) as {
          items?: typeof searchResults;
          google_places_quota_exceeded?: boolean;
        };
        if (json.google_places_quota_exceeded) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        if (Array.isArray(json.items) && json.items.length > 0) {
          setSearchResults(json.items);
          return;
        }
      }
      // Fallback to direct Nominatim + Photon if backend returned empty or error
      const directItems = await searchWaterBodiesDirect(trimmed, waterBodies, userOrigin);
      setSearchResults(directItems.length > 0 ? directItems : localMatches);
    } catch {
      try {
        const directItems = await searchWaterBodiesDirect(trimmed, waterBodies, userOrigin);
        setSearchResults(directItems.length > 0 ? directItems : localMatches);
      } catch {
        setSearchResults(localMatches);
      }
    }
  };

  const handleRunRecon = async () => {
    if (!selectedWaterBody || !isOnline) {
      showToast('Для запуска спутниковой разведки требуется подключение к сети.');
      return;
    }
    setReconRunning(true);
    try {
      const res = await fetch(`/api/v1/water-bodies/${selectedWaterBody.id}/analyze`, {
        method: 'POST',
      });
      const json = (await res.json()) as { job_id?: string };
      if (!json.job_id) return;

      // Poll async job until completed
      for (let i = 0; i < 12; i++) {
        await new Promise((r) => setTimeout(r, 400));
        const jobRes = await fetch(`/api/v1/jobs/${json.job_id}`);
        const jobJson = (await jobRes.json()) as {
          status: string;
          result?: WaterBodyAnalysis;
        };
        if (jobJson.status === 'completed' && jobJson.result) {
          setAnalysis(jobJson.result);
          showToast('Разведка водоёма завершена.');
          break;
        }
      }
    } finally {
      setReconRunning(false);
    }
  };

  const handleAddDepthPoint = async (payload: {
    lat: number;
    lng: number;
    depth_m: number;
    source: 'manual' | 'sonar';
  }): Promise<string | null> => {
    if (!selectedWaterBody) return 'Сначала выберите водоём.';
    const err = validateDepthPointInput(payload);
    if (err) return err;

    const pt: BathymetryPoint = {
      id: `bp-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      water_body_id: selectedWaterBody.id,
      lat: payload.lat,
      lng: payload.lng,
      depth_m: Number(payload.depth_m.toFixed(1)),
      source: payload.source,
      user_id: user.id,
      created_at: new Date().toISOString(),
      confidence: 0.9,
    };

    await offlineDb.appendLocalDepthPoint(selectedWaterBody.id, pt);
    handleIncomingDepthPoint(pt);
    const nextDepths = [...depthPoints, pt];
    const maxD = Number(Math.max(...nextDepths.map((x) => x.depth_m)).toFixed(1));
    const avgD = Number((nextDepths.reduce((acc, x) => acc + x.depth_m, 0) / nextDepths.length).toFixed(1));
    const wbPatch: Partial<WaterBody> = {
      has_bathymetry: true,
      max_depth_m: maxD,
      avg_depth_m: avgD,
      depth_source: 'sonar',
    };

    setSelectedWaterBody((prev) => (prev?.id === selectedWaterBody.id ? { ...prev, ...wbPatch } : prev));
    setWaterBodies((prev) => {
      const next = prev.map((w) => (w.id === selectedWaterBody.id ? { ...w, ...wbPatch } : w));
      void offlineDb.saveWaterBodies(next);
      return next;
    });
    setPickDepthMode(false);
    showToast(`Промер ${pt.depth_m} м сохранён на устройстве.`);
    return null;
  };

  const handleImportDepthPoints = async (
    points: SonarImportPoint[]
  ): Promise<{ importedCount: number; error?: string }> => {
    if (!selectedWaterBody) return { importedCount: 0, error: 'Сначала выберите водоём.' };
    if (points.length === 0) return { importedCount: 0, error: 'Нет точек для импорта.' };

    const nowIso = new Date().toISOString();
    const localPts: BathymetryPoint[] = points.map((p, idx) => ({
      id: `bp-local-${Date.now()}-${idx}`,
      water_body_id: selectedWaterBody.id,
      lat: p.lat,
      lng: p.lng,
      depth_m: Number(p.depth_m.toFixed(1)),
      source: 'sonar',
      user_id: user.id,
      created_at: nowIso,
      confidence: 0.85,
    }));

    const existingLocal = await offlineDb.getLocalDepthPoints(selectedWaterBody.id).catch(() => [] as BathymetryPoint[]);
    const nextLocalAll = [...existingLocal, ...localPts];
    await offlineDb.saveLocalDepthPoints(selectedWaterBody.id, nextLocalAll);

    const nextAll = [...depthPoints, ...localPts];
    setDepthPoints(nextAll);
    const maxD = Number(Math.max(...nextAll.map((x) => x.depth_m)).toFixed(1));
    const avgD = Number((nextAll.reduce((acc, x) => acc + x.depth_m, 0) / nextAll.length).toFixed(1));
    const wbPatch: Partial<WaterBody> = {
      has_bathymetry: true,
      max_depth_m: maxD,
      avg_depth_m: avgD,
      depth_source: 'sonar',
    };
    setSelectedWaterBody((wb) => (wb && wb.id === selectedWaterBody.id ? { ...wb, ...wbPatch } : wb));
    setWaterBodies((prev) => {
      const next = prev.map((w) => (w.id === selectedWaterBody.id ? { ...w, ...wbPatch } : w));
      void offlineDb.saveWaterBodies(next);
      return next;
    });
    setLayers((prev) => ({ ...prev, contours: true }));
    showToast(`На устройство импортировано ${localPts.length} промеров эхолота — изобаты обновлены.`);
    return { importedCount: localPts.length };
  };

  const handleUploadHistoricMap = async (file: File): Promise<string | null> => {
    if (!selectedWaterBody) return 'Сначала выберите водоём.';
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      return 'Допустимые форматы: PNG, JPG, WebP.';
    }
    if (file.size > 5 * 1024 * 1024) {
      return 'Размер изображения превышает лимит 5 МБ.';
    }

    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        if (!result.startsWith('data:image/')) {
          resolve('Не удалось прочитать изображение карты.');
          return;
        }
        setHistoricOverlay({
          waterBodyId: selectedWaterBody.id,
          fileName: file.name.slice(0, 60),
          imageUrl: result,
          bounds: getWaterBodyImageBounds(selectedWaterBody),
        });
        showToast(`Подложка «${file.name}» наложена на акваторию «${selectedWaterBody.display_label}».`);
        resolve(null);
      };
      reader.onerror = () => resolve('Ошибка чтения файла изображения.');
      reader.readAsDataURL(file);
    });
  };

  const handleBuildRoute = async (simulateQuota = false) => {
    if (!selectedWaterBody) return;
    setRouteLoading(true);
    try {
      if (isOnline) {
        const res = await fetch(apiUrl('/api/v1/route-multi'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: userOrigin,
            water_body_id: selectedWaterBody.id,
            avoid_unpaved: avoidUnpaved,
            simulate_quota_exceeded: simulateQuota,
          }),
        });
        const json = (await res.json()) as { route?: RouteMultiResult };
        if (json.route) {
          setRouteResult(json.route);
          return;
        }
      }
    } catch {
      // Standalone APK or unreachable backend fallback
    } finally {
      setRouteLoading(false);
    }

    const cachedBundle = await offlineDb.getLastOpenedWaterBody(selectedWaterBody.id);
    const accessPoints =
      cachedBundle && cachedBundle.access_points.length > 0
        ? cachedBundle.access_points
        : SEED_ACCESS_POINTS.filter((ap) => ap.water_body_id === selectedWaterBody.id);
    setRouteResult(
      buildSplitRouteMetrics({
        origin: userOrigin,
        waterBody: selectedWaterBody,
        accessPoints,
        avoidUnpaved,
        quotaExceeded: simulateQuota,
      })
    );
  };

  // Recompute route when avoidUnpaved toggles while route already open
  useEffect(() => {
    if (routeResult && selectedWaterBody) {
      void handleBuildRoute(false);
    }
  }, [avoidUnpaved]);

  const submitReportOrQueue = async (payload: {
    lat: number | null;
    lng: number | null;
    fish_species_id: string;
    water_body_id: string | null;
    outcome?: ReportOutcome;
    weight_kg?: number | null;
    length_cm?: number | null;
    depth_m?: number | null;
    gps_accuracy_m?: number | null;
    bait: string;
    retrieve?: string;
    notes: string;
    visibility: ReportVisibility;
    photo_url: string | null;
    photo_size_bytes?: number;
    photo_mime?: string;
    source: 'quick_mark' | 'diary';
  }): Promise<string | null> => {
    const err = validateCatchReportInput(payload);
    if (err) return err;

    const clientEventId = crypto.randomUUID();
    const species = speciesList.find((s) => s.id === payload.fish_species_id) ?? speciesList[0];
    const wb = payload.water_body_id
      ? waterBodies.find((w) => w.id === payload.water_body_id) ?? null
      : null;
    const outcome: ReportOutcome = payload.outcome === 'no_bite' ? 'no_bite' : 'catch';

    const weatherVector: ReportWeatherVector | undefined = weather
      ? {
          pressure_hpa: weather.pressure_hpa,
          pressure_trend: weather.pressure_trend,
          pressure_delta_6h: weather.pressure_delta_6h,
          water_temp_c: forecast?.estimated_water_temp_c ?? weather.water_temp_c,
          air_temp_c: weather.air_temp_c,
          wind_speed_ms: weather.wind_speed_ms,
          wind_direction_label: weather.wind_direction_label,
          cloud_cover_pct: weather.cloud_cover_pct,
          precipitation_mm: weather.precipitation_mm,
          hour_local: new Date().getHours(),
        }
      : undefined;

    const nowDate = new Date();
    const currentBlockHour = Math.floor(nowDate.getHours() / 3) * 3;
    const currentHourLabel = `${currentBlockHour.toString().padStart(2, '0')}:00`;
    let predictedFIndex: number | null = null;
    if (
      forecast &&
      forecast.fish_id === (species?.id ?? payload.fish_species_id) &&
      (forecast.water_body_id ?? null) === (wb?.id ?? null)
    ) {
      const slot =
        forecast.slots.find((s) => s.day_label === 'Сегодня' && s.hour_interval === currentHourLabel) ??
        forecast.slots[0];
      predictedFIndex = slot ? slot.f_index : null;
    } else if (species) {
      const computedSlots = computeFIndexForecast({
        species,
        weather: effectiveWeather,
        baseDate: nowDate,
        waterBody: wb,
        reports,
      });
      const slot =
        computedSlots.find((s) => s.day_label === 'Сегодня' && s.hour_interval === currentHourLabel) ??
        computedSlots[0];
      predictedFIndex = slot ? slot.f_index : null;
    }

    const fullPayload = {
      ...payload,
      outcome,
      weight_kg: outcome === 'no_bite' ? null : payload.weight_kg ?? null,
      length_cm: outcome === 'no_bite' ? null : payload.length_cm ?? null,
      client_event_id: clientEventId,
      weather_summary: weather
        ? `${weather.pressure_mmhg} мм рт. ст. · ${weather.air_temp_c}°C · ${weather.wind_direction_label} ${weather.wind_speed_ms} м/с`
        : '',
      weather_snapshot: weatherVector,
      predicted_f_index: predictedFIndex,
      created_at: nowDate.toISOString(),
    };

    const localReport: CatchReport = {
      id: `local-${clientEventId.slice(0, 8)}`,
      client_event_id: clientEventId,
      user_id: user.id,
      author_nickname: user.nickname,
      author_verified: true,
      water_body_id: wb?.id ?? null,
      water_body_name: wb?.display_label ?? 'Точка на карте',
      lat: Number(payload.lat),
      lng: Number(payload.lng),
      created_at: fullPayload.created_at,
      updated_at: fullPayload.created_at,
      fish_species_id: species?.id ?? payload.fish_species_id,
      fish_species_name: species?.name ?? payload.fish_species_id,
      outcome,
      weight_kg: fullPayload.weight_kg,
      length_cm: fullPayload.length_cm,
      depth_m: payload.depth_m ?? null,
      gps_accuracy_m: payload.gps_accuracy_m ?? null,
      bait: payload.bait,
      retrieve: payload.retrieve ?? '',
      weather_summary: fullPayload.weather_summary,
      weather_snapshot: weatherVector,
      predicted_f_index: predictedFIndex,
      photo_url: payload.photo_url,
      notes: payload.notes,
      visibility: payload.visibility,
      source: payload.source,
    };

    const nextReports = [localReport, ...reports.filter((r) => r.id !== localReport.id)];
    setReports(nextReports);
    await offlineDb.saveReportsCache(nextReports);

    showToast(
      outcome === 'no_bite'
        ? 'Отметка «Клёва не было» сохранена локально и учтена в калибровке F.'
        : payload.source === 'quick_mark'
          ? 'Метка «Клюёт сейчас» сохранена на устройстве и учтена в прогнозе.'
          : 'Запись добавлена в локальный дневник (IndexedDB).'
    );
    return null;
  };

  const handleAddWaterBody = async (payload: {
    name: string | null;
    type: WaterBodyType;
    lat: number;
    lng: number;
    area_ha: number;
  }): Promise<string | null> => {
    const cleanName = payload.name?.trim() || null;
    const dLat = 0.004;
    const dLng = 0.007;
    const localWb: WaterBody = {
      id: `wb-local-${Date.now()}`,
      name: cleanName,
      display_label: cleanName ?? `Пользовательский водоём (${payload.lat.toFixed(3)}, ${payload.lng.toFixed(3)})`,
      type: payload.type,
      center: { lat: payload.lat, lng: payload.lng },
      polygon: [
        [payload.lng - dLng, payload.lat - dLat],
        [payload.lng + dLng, payload.lat - dLat],
        [payload.lng + dLng, payload.lat + dLat],
        [payload.lng - dLng, payload.lat + dLat],
        [payload.lng - dLng, payload.lat - dLat],
      ],
      area_ha: payload.area_ha,
      source: 'user',
      confidence: 1,
      moderation_status: 'verified',
      connected_to: null,
      has_bathymetry: false,
      max_depth_m: null,
      avg_depth_m: null,
      region: 'Добавлено вручную',
      ndwi_stability: 'year_round',
      vegetation_index: 'moderate',
      water_clarity: 'moderate',
    };
    setWaterBodies((prev) => {
      const next = [localWb, ...prev];
      void offlineDb.saveWaterBodies(next);
      return next;
    });
    setSelectedWaterBody(localWb);
    showToast(`Водоём «${localWb.display_label}» сохранён локально на устройстве.`);
    return null;
  };

  const handleDiscoverOsmWaterBodies = useCallback(
    async (params: {
      lat: number;
      lng: number;
      radius_km?: number;
      query?: string;
      region_id?: string;
      major_only?: boolean;
      select_title?: string;
      select_type?: WaterBodyType;
      select_region?: string;
      silent?: boolean;
      autoSelectNearest?: boolean;
    }) => {
      if (!isOnline) {
        if (!params.silent) {
          showToast('Для загрузки новых водоёмов из OpenStreetMap требуется подключение к сети.');
        }
        return;
      }
      setDiscoveringOsm(true);

      const mergeDiscovered = (incoming: WaterBody[], selectedHit: WaterBody | null, addedCount?: number) => {
        if (incoming.length > 0) {
          setWaterBodies((prev) => {
            const map = new Map<string, WaterBody>(prev.map((w) => [w.id, w]));
            for (const wb of incoming) {
              map.set(wb.id, wb);
            }
            const merged = Array.from(map.values());
            void offlineDb.saveWaterBodies(merged);
            return merged;
          });
          // Ensure newly discovered local/regional water bodies are immediately visible on the map
          if (params.region_id === 'all') {
            setSelectedRegionId((prev) => (prev !== 'all' ? 'all' : prev));
          }
          if (params.major_only === false) {
            setMajorOnly((prev) => (prev ? false : prev));
          }
        }

        if (selectedHit) {
          handleSelectWaterBody(selectedHit);
          const cf = assessCrayfishPresence(selectedHit);
          if (!params.silent) showToast(`Открыт водоём из OSM: ${selectedHit.display_label} · ${cf.shortLabel}`);
        } else if (params.autoSelectNearest && incoming.length > 0) {
          const sorted = [...incoming].sort(
            (a, b) =>
              haversineMeters({ lat: params.lat, lng: params.lng }, a.center) -
              haversineMeters({ lat: params.lat, lng: params.lng }, b.center)
          );
          setSelectedWaterBody(sorted[0]);
          const cf = assessCrayfishPresence(sorted[0]);
          if (!params.silent) {
            showToast(
              `Найдено рядом (OSM): ${incoming.length} водоём(ов). Открыт: ${sorted[0].display_label} · ${cf.compactBadge}`
            );
          }
        } else if (!params.silent) {
          if (incoming.length > 0) {
            showToast(
              addedCount && addedCount > 0
                ? `Добавлено из OpenStreetMap: ${addedCount} водоём(ов).`
                : `В каталоге найдено ${incoming.length} водоём(ов) OSM в этом районе.`
            );
          } else {
            showToast('В указанной точке водоёмы OpenStreetMap не найдены.');
          }
        }
      };

      const runDirectFallback = async () => {
        const directList = await discoverOsmWaterBodiesDirect({
          lat: params.lat,
          lng: params.lng,
          radiusKm: params.radius_km ?? 20,
          query: params.query ?? params.select_title,
          majorOnly: params.major_only,
        });
        let selectedHit: WaterBody | null = null;
        const targetTitle = (params.select_title ?? params.query ?? '').trim().toLowerCase();
        if (targetTitle.length >= 2 && directList.length > 0) {
          const strippedTarget = targetTitle
            .replace(/^(?:река|речка|р\.|озеро|оз\.|водохранилище|вдхр\.?|пруд|карьер|канал)\s+/i, '')
            .trim();
          selectedHit =
            directList.find((w) => {
              const lbl = w.display_label.toLowerCase();
              return lbl.includes(targetTitle) || (strippedTarget.length >= 2 && lbl.includes(strippedTarget));
            }) ?? directList[0];
        }
        mergeDiscovered(directList, selectedHit, directList.length);
      };

      try {
        if (isCapacitorNative() && !getApiBaseUrl()) {
          await runDirectFallback();
          return;
        }
        const res = await fetch(apiUrl('/api/v1/water-bodies/discover'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lat: params.lat,
            lng: params.lng,
            radius_km: params.radius_km,
            query: params.query,
            region_id: params.region_id,
            major_only: params.major_only,
            select_title: params.select_title,
            select_type: params.select_type,
            select_region: params.select_region,
          }),
        });
        if (res.status === 429) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        if (!res.ok) {
          await runDirectFallback();
          return;
        }
        const json = (await res.json()) as {
          discovered?: WaterBody[];
          items?: WaterBody[];
          added_count?: number;
          selected?: WaterBody | null;
          google_places_quota_exceeded?: boolean;
          error?: string;
        };
        if (json.google_places_quota_exceeded) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }

        const incoming = [...(json.discovered ?? json.items ?? []), ...(json.selected ? [json.selected] : [])];
        if (incoming.length === 0 && (params.query || params.select_title)) {
          await runDirectFallback();
          return;
        }
        mergeDiscovered(incoming, json.selected ?? null, json.added_count);
      } catch {
        // Standalone Capacitor APK or offline backend fallback: direct Nominatim + Overpass + Photon discovery
        try {
          await runDirectFallback();
        } catch {
          if (!params.silent) showToast('Ошибка сети при обращении к OpenStreetMap.');
        }
      } finally {
        setDiscoveringOsm(false);
      }
    },
    [isOnline, showToast]
  );

  const applyLocatedOrigin = useCallback(
    async (coords: LatLng, options: { silentToast?: boolean; forceDiscover?: boolean } = {}) => {
      saveGpsOrigin(coords);
      setUserOrigin(coords);
      setUsingRealGps(true);
      setMapFocusPoint({ lat: coords.lat, lng: coords.lng, zoom: 11, ts: Date.now() });

      // Refresh live weather for the user's real GPS point
      if (isOnline) {
        if (hasRemoteBackendApi()) {
          fetch(apiUrl(`/api/v1/weather?lat=${coords.lat}&lng=${coords.lng}`))
            .then((r) => (r.ok ? r.json() : null))
            .then((wxJson: { weather?: WeatherSnapshot } | null) => {
              if (wxJson?.weather) {
                setWeather(wxJson.weather);
                void offlineDb.saveWeather(wxJson.weather).catch(() => undefined);
              }
            })
            .catch(async () => {
              const directWx = await fetchOpenMeteoWeatherDirect(coords.lat, coords.lng).catch(() => null);
              if (directWx) {
                setWeather(directWx);
                void offlineDb.saveWeather(directWx).catch(() => undefined);
              }
            });
        } else {
          void fetchOpenMeteoWeatherDirect(coords.lat, coords.lng)
            .then((directWx) => {
              if (directWx) {
                setWeather(directWx);
                void offlineDb.saveWeather(directWx).catch(() => undefined);
              }
            })
            .catch(() => undefined);
        }
      }

      const nearbyLocal = waterBodiesRef.current
        .map((wb) => ({ wb, distM: haversineMeters(coords, wb.center) }))
        .sort((a, b) => a.distM - b.distM);

      const closeCount = nearbyLocal.filter((x) => x.distM <= 25_000).length;
      if (isOnline && (options.forceDiscover || closeCount < 3)) {
        if (!options.silentToast) {
          showToast('Геопозиция определена — ищем водоёмы вокруг вашей точки в OSM...');
        }
        await handleDiscoverOsmWaterBodies({
          lat: coords.lat,
          lng: coords.lng,
          radius_km: 18,
          major_only: majorOnly,
          autoSelectNearest: closeCount === 0,
          silent: options.silentToast,
        });
      } else {
        if (nearbyLocal[0] && nearbyLocal[0].distM <= 60_000) {
          setSelectedWaterBody(nearbyLocal[0].wb);
        }
        if (!options.silentToast) {
          showToast('Карта и поиск водоёмов обновлены по вашей текущей GPS-точке.');
        }
      }
    },
    [isOnline, majorOnly, handleDiscoverOsmWaterBodies, showToast]
  );

  const gpsFilterRef = useRef(new GPSFilter());

  const handleLocateUser = useCallback(() => {
    void (async () => {
      setLocatingGps(true);
      try {
        // Explicitly check location permission before initializing triangulation
        const initialPerm = await checkLocationPermission();
        if (initialPerm === 'unsupported') {
          const desc = describeGeolocationError('unsupported');
          setLocationError({ code: 'unsupported', title: desc.title, detail: desc.detail });
          showToast(desc.title);
          return;
        }

        const resolvedPerm =
          initialPerm === 'granted' ? 'granted' : await ensureLocationPermission();
        if (resolvedPerm === 'denied') {
          const desc = describeGeolocationError('permission_denied');
          setLocationError({ code: 'permission_denied', title: desc.title, detail: desc.detail });
          showToast(desc.title);
          return;
        }

        const attempt = await detectUserLocationDetailed({
          highAccuracy: true,
          timeoutMs: 22_000,
          forceFresh: true,
          requestPermission: false,
          allowStaleOfflineFallback: !isOnline,
        });

        if (!attempt.fix) {
          const code = attempt.errorCode ?? 'position_unavailable';
          const fallbackDesc = describeGeolocationError(code);
          const title = attempt.errorTitle ?? fallbackDesc.title;
          const detail = attempt.errorDetail ?? fallbackDesc.detail;
          setLocationError({ code, title, detail });
          showToast(title);
          return;
        }

        setLocationError(null);
        const fix = attempt.fix;
        const filtered = gpsFilterRef.current.addPoint({
          lat: fix.coords.lat,
          lng: fix.coords.lng,
          accuracy_m: fix.accuracy_m,
          timestamp: fix.timestamp,
        });
        await applyLocatedOrigin(filtered.coords, {
          forceDiscover: isOnline,
          silentToast: true,
        });
        if (attempt.usedOfflineCache || fix.isLastKnown) {
          showToast(
            `Использована последняя точка GPS${fix.accuracy_m !== null ? ` (±${fix.accuracy_m} м)` : ''}. Для обновления выйдите на открытое небо.`
          );
        } else if (fix.accuracy_m !== null) {
          showToast(
            `GPS обновлён (±${fix.accuracy_m} м)${filtered.smoothed ? ' · сглажен дрейф' : ''}.`
          );
        } else {
          showToast('Координаты GPS обновлены.');
        }
      } finally {
        setLocatingGps(false);
      }
    })();
  }, [applyLocatedOrigin, isOnline, showToast]);

  // Mobile / Capacitor startup: defer slightly so UI + MapLibre mount cleanly, then locate user GPS point
  useEffect(() => {
    if (mobileGpsBootstrappedRef.current) return;
    if (!isMobileDeviceContext()) return;
    mobileGpsBootstrappedRef.current = true;

    let active = true;
    const startupTimer = setTimeout(() => {
      void (async () => {
        try {
          const perm = await checkLocationPermission();
          if (!active) return;
          if (perm === 'unsupported') return;
          if (perm === 'denied') {
            const desc = describeGeolocationError('permission_denied');
            setLocationError({ code: 'permission_denied', title: desc.title, detail: desc.detail });
            return;
          }

          const resolvedPerm = perm === 'granted' ? 'granted' : await ensureLocationPermission();
          if (!active) return;
          if (resolvedPerm === 'denied') {
            const desc = describeGeolocationError('permission_denied');
            setLocationError({ code: 'permission_denied', title: desc.title, detail: desc.detail });
            return;
          }

          const attempt = await detectUserLocationDetailed({
            highAccuracy: true,
            timeoutMs: 22_000,
            useCache: true,
            cacheTtlMs: 300_000,
            requestPermission: false,
            allowStaleOfflineFallback: true,
          });
          if (!active) return;
          if (!attempt.fix) {
            // Only show error banner on startup for actionable states (denied/disabled);
            // when offline cold-start satellite lock times out silently, don't alarm the user on launch
            if (
              attempt.errorCode &&
              (attempt.errorCode === 'permission_denied' ||
                attempt.errorCode === 'location_disabled' ||
                navigator.onLine)
            ) {
              const desc = describeGeolocationError(attempt.errorCode);
              setLocationError({
                code: attempt.errorCode,
                title: attempt.errorTitle ?? desc.title,
                detail: attempt.errorDetail ?? desc.detail,
              });
            }
            return;
          }
          setLocationError(null);
          const fix = attempt.fix;
          const filtered = gpsFilterRef.current.addPoint({
            lat: fix.coords.lat,
            lng: fix.coords.lng,
            accuracy_m: fix.accuracy_m,
            timestamp: fix.timestamp,
          });
          await applyLocatedOrigin(filtered.coords, {
            silentToast: Boolean(attempt.usedOfflineCache || fix.isLastKnown),
            forceDiscover: false,
          });
        } catch {
          // Never allow startup GPS probe to throw unhandled rejection on mobile WebView
        }
      })();
    }, 900);

    return () => {
      active = false;
      clearTimeout(startupTimer);
    };
  }, [applyLocatedOrigin]);

  const handleChangeRegionId = useCallback(
    (nextRegionId: string) => {
      setSelectedRegionId(nextRegionId);
      if (nextRegionId === 'all') return;
      const reg = getRegionById(nextRegionId);
      if (!reg) return;

      setMapFocusPoint({ lat: reg.center.lat, lng: reg.center.lng, zoom: 8.8, ts: Date.now() });

      const inRegionMajor = waterBodiesRef.current.filter(
        (wb) =>
          isMajorWaterBody(wb) &&
          filterWaterBodiesByRegionAndScale([wb], { regionId: reg.id, majorOnly: true }).length > 0
      );

      if (inRegionMajor.length > 0) {
        setSelectedWaterBody(inRegionMajor[0]);
      }

      if (isOnline && inRegionMajor.length < 4) {
        showToast(`Загружаем крупные водоёмы региона «${reg.name}» из OpenStreetMap...`);
        void handleDiscoverOsmWaterBodies({
          lat: reg.center.lat,
          lng: reg.center.lng,
          radius_km: reg.defaultRadiusKm,
          region_id: reg.id,
          major_only: true,
        });
      }
    },
    [isOnline, handleDiscoverOsmWaterBodies, showToast]
  );

  const handleVerifySpecies = useCallback(
    async (payload: {
      waterBodyId: string;
      speciesId: string;
      action: 'confirm' | 'absent';
      abundance?: FishAbundance;
      note?: string;
    }): Promise<string | null> => {
      const applyLocalVerification = () => {
        const actorId = user ? `user:${user.id}` : 'local-angler';
        const actorName = user?.nickname ?? 'Вы (локально)';
        let updatedTarget: WaterBody | null = null;
        setWaterBodies((prev) => {
          const next = prev.map((wb) => {
            if (wb.id !== payload.waterBodyId) return wb;
            updatedTarget = {
              ...wb,
              verified_species: applySpeciesVerificationVote({
                existing: wb.verified_species,
                speciesId: payload.speciesId,
                action: payload.action,
                actorId,
                authorNickname: actorName,
                abundance: payload.abundance,
                note: payload.note,
              }),
            };
            return updatedTarget;
          });
          void offlineDb.saveWaterBodies(next);
          return next;
        });
        if (updatedTarget) {
          setSelectedWaterBody((prev) => (prev?.id === payload.waterBodyId ? updatedTarget : prev));
        }
      };

      applyLocalVerification();
      showToast(
        payload.action === 'confirm'
          ? 'Подтверждение вида сохранено в локальной базе водоёма.'
          : 'Отметка об отсутствии вида сохранена локально.'
      );
      return null;
    },
    [user, showToast]
  );

  const handleDeleteReport = async (id: string) => {
    setReports((prev) => {
      const next = prev.filter((r) => r.id !== id);
      void offlineDb.saveReportsCache(next);
      return next;
    });
  };

  const handleUpdateLocalProfile = async (patch: {
    nickname?: string;
    privacy_default?: ReportVisibility;
  }) => {
    const updated: UserProfile = {
      ...user,
      ...(patch.nickname !== undefined ? { nickname: patch.nickname } : {}),
      ...(patch.privacy_default !== undefined ? { privacy_default: patch.privacy_default } : {}),
    };
    setUser(updated);
    await offlineDb.saveLocalProfile(updated);
  };

  const handleImportBackupData = async (payload: {
    profile?: UserProfile | null;
    theme_mode?: ThemeMode | null;
    reports?: CatchReport[];
    gpx_tracks?: GpxRouteTrack[];
    water_bodies?: WaterBody[];
    favorite_ids?: string[];
    depth_points_by_wb?: Record<string, BathymetryPoint[]>;
  }) => {
    const res = await offlineDb.importAllLocalData(payload);
    if (payload.profile) setUser(payload.profile);
    if (payload.theme_mode) setThemeMode(payload.theme_mode);
    const [nextReports, nextTracks, nextWbs, nextFavs] = await Promise.all([
      offlineDb.getReportsCache(),
      offlineDb.getGpxTracks(),
      offlineDb.getWaterBodies(),
      offlineDb.getFavoriteIds(),
    ]);
    if (nextReports.length > 0) setReports(nextReports);
    setGpxTracks(nextTracks);
    if (nextWbs.length > 0) setWaterBodies(nextWbs);
    setFavoriteIds(nextFavs);
    showToast('Резервная копия успешно восстановлена на устройстве.');
    return res;
  };

  // --- Live In-App GPS Route Recording & Waypoints ---
  const attachLiveGpsWatch = useCallback(() => {
    liveWatchRef.current?.stop();
    liveWatchRef.current = startLiveLocationWatch({
      intervalMs: 3000,
      onSample: (sample) => {
        setUserOrigin({ lat: sample.lat, lng: sample.lng });
        setUsingRealGps(true);
        saveGpsOrigin({ lat: sample.lat, lng: sample.lng }, sample.accuracy_m);
        setRecordingSession((prev) => {
          if (!prev || prev.status !== 'recording') return prev;
          const res = appendRecordingSample(prev, sample, liveGpsFilterRef.current);
          if (res.accepted || res.session.last_accuracy_m !== prev.last_accuracy_m) {
            void offlineDb.saveActiveRecording(res.session);
          }
          return res.session;
        });
      },
      onError: (_code, msg) => {
        showToast(msg);
      },
    });
  }, [showToast]);

  useEffect(() => {
    if (prefsLoaded && recordingSession?.status === 'recording' && !liveWatchRef.current) {
      attachLiveGpsWatch();
    }
    if (!recordingSession || recordingSession.status !== 'recording') {
      if (liveWatchRef.current && (!recordingSession || recordingSession.status === 'paused')) {
        liveWatchRef.current.stop();
        liveWatchRef.current = null;
      }
    }
  }, [prefsLoaded, recordingSession?.status, attachLiveGpsWatch]);

  useEffect(() => {
    return () => {
      liveWatchRef.current?.stop();
      liveWatchRef.current = null;
    };
  }, []);

  const handleStartRecording = async () => {
    liveGpsFilterRef.current = new GPSFilter();
    const initialSample = usingRealGps
      ? { lat: userOrigin.lat, lng: userOrigin.lng, accuracy: 18, ele_m: null }
      : { lat: userOrigin.lat, lng: userOrigin.lng, accuracy: 25, ele_m: null };
    const session = createRecordingSession({ startPoint: initialSample });
    setRecordingSession(session);
    await offlineDb.saveActiveRecording(session);
    attachLiveGpsWatch();
    showToast('Запись GPS-трека запущена — ставьте путевые точки одним нажатием.');
  };

  const handlePauseRecording = () => {
    liveWatchRef.current?.stop();
    liveWatchRef.current = null;
    setRecordingSession((prev) => {
      if (!prev) return null;
      const next = pauseRecordingSession(prev);
      void offlineDb.saveActiveRecording(next);
      return next;
    });
  };

  const handleResumeRecording = () => {
    setRecordingSession((prev) => {
      if (!prev) return null;
      const next = resumeRecordingSession(prev);
      void offlineDb.saveActiveRecording(next);
      return next;
    });
    attachLiveGpsWatch();
  };

  const handleAddLiveWaypoint = (kind: WaypointKind, depthM: number | null, note: string) => {
    if (!recordingSession) return;
    const lastPt = recordingSession.points[recordingSession.points.length - 1];
    const coords = lastPt ? { lat: lastPt.lat, lng: lastPt.lng } : userOrigin;
    const next = addRecordingWaypoint(recordingSession, {
      kind,
      lat: coords.lat,
      lng: coords.lng,
      depth_m: depthM,
      note,
    });
    setRecordingSession(next);
    void offlineDb.saveActiveRecording(next);

    // If depth provided near selected water body, also persist as local bathymetry point
    if (
      depthM !== null &&
      depthM > 0 &&
      selectedWaterBody &&
      haversineMeters(coords, selectedWaterBody.center) < 15_000
    ) {
      const bp: BathymetryPoint = {
        id: `bp-wpt-${Date.now()}`,
        water_body_id: selectedWaterBody.id,
        lat: coords.lat,
        lng: coords.lng,
        depth_m: Number(depthM.toFixed(1)),
        source: 'manual',
        user_id: user.id,
        created_at: new Date().toISOString(),
        confidence: 0.92,
      };
      void offlineDb.appendLocalDepthPoint(selectedWaterBody.id, bp);
      handleIncomingDepthPoint(bp);
    }

    showToast(`Точка «${WAYPOINT_KIND_META[kind].shortLabel}» добавлена на маршрут.`);
  };

  const handleStopAndSaveRecording = async (customName?: string) => {
    liveWatchRef.current?.stop();
    liveWatchRef.current = null;
    if (!recordingSession) return;
    const palette = ['#7C3AED', '#0284C7', '#0D9488', '#D97706', '#DC2626', '#2563EB'];
    const track = finalizeRecordingSession(recordingSession, {
      name: customName,
      color: palette[gpxTracks.length % palette.length],
    });
    const nextTracks = [track, ...gpxTracks];
    setGpxTracks(nextTracks);
    await offlineDb.saveGpxTracks(nextTracks);
    await offlineDb.clearActiveRecording();
    setRecordingSession(null);
    setLayers((prev) => ({ ...prev, gpxTracks: true }));
    showToast(`Маршрут «${track.name}» сохранён в дневник и добавлен на карту.`);
  };

  const handleDiscardRecording = async () => {
    liveWatchRef.current?.stop();
    liveWatchRef.current = null;
    setRecordingSession(null);
    await offlineDb.clearActiveRecording();
    showToast('Текущая запись трека сброшена.');
  };

  return (
    <div
      className={`min-h-dvh w-full max-w-full overflow-x-hidden flex flex-col ${
        themeMode === 'glare'
          ? 'bg-white text-slate-950'
          : 'bg-[#F4F7F9] text-slate-900 dark:bg-slate-950 dark:text-slate-100'
      }`}
    >
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenQuickMark={() => setQuickMarkOpen(true)}
        isOnline={isOnline}
        themeMode={themeMode}
        onCycleTheme={handleCycleTheme}
        isRecordingTrack={Boolean(recordingSession)}
      />

      {/* Offline Banner */}
      {!isOnline && (
        <div className="bg-amber-600 glare:bg-amber-400 glare:text-slate-950 glare:border-b-2 glare:border-slate-950 px-4 py-1.5 text-center text-xs font-semibold text-white flex items-center justify-center gap-2">
          <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Автономный режим: доступны карта, локальный гидро-ИИ, GPS-трекинг и дневник</span>
        </div>
      )}

      {/* Google Maps Platform Demo-Key Quota Exceeded Banner */}
      {gmpQuotaExceeded && (
        <div
          role="alert"
          data-testid="gmp-quota-banner"
          className="sticky top-0 z-50 border-b border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/90 dark:text-amber-100"
        >
          <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <p className="leading-snug">
                Превышен демо-лимит запросов Google Maps Platform — поиск временно работает на базе OpenStreetMap.{' '}
                <a
                  href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold underline hover:text-amber-800 dark:hover:text-amber-200"
                >
                  Как подключить собственный ключ API
                </a>
              </p>
            </div>
            <button
              type="button"
              aria-label="Скрыть уведомление о лимите Google Maps"
              onClick={() => setGmpQuotaExceeded(false)}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-amber-800 hover:bg-amber-200/60 dark:text-amber-200 dark:hover:bg-amber-900/60"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Descriptive Location Error Banner */}
      {locationError && (
        <div
          role="alert"
          data-testid="location-error-banner"
          className="border-b border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-100"
        >
          <div className="mx-auto flex max-w-[1600px] items-start justify-between gap-2.5">
            <div className="flex min-w-0 items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
              <div className="min-w-0">
                <div className="font-bold">{locationError.title}</div>
                <p className="mt-0.5 text-[11px] leading-snug text-rose-800 dark:text-rose-200">
                  {locationError.detail}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={locatingGps}
                onClick={handleLocateUser}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-rose-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
              >
                <RefreshCw className={`h-3 w-3 ${locatingGps ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{locatingGps ? 'Поиск...' : 'Повторить'}</span>
              </button>
              <button
                type="button"
                aria-label="Скрыть предупреждение о геолокации"
                onClick={() => setLocationError(null)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-rose-700 hover:bg-rose-100 dark:text-rose-300 dark:hover:bg-rose-900/50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0">
        {activeTab === 'map' && (
          <div className="relative flex flex-col lg:flex-row h-[calc(100dvh-114px-env(safe-area-inset-bottom,0px))] lg:h-[calc(100dvh-57px)] overflow-hidden">
            {/* Map Canvas Column */}
            <div className="relative flex-1 h-full">
              {/* Top-Center / Right Map Search & Live Filter Overlay (single clean top row on mobile next to Offline button) */}
              <div className="absolute left-3 right-14 top-3 z-10 flex flex-col gap-2 sm:left-auto sm:right-14 sm:top-3 sm:w-96">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <label htmlFor="map-hydro-search" className="sr-only">
                      Поиск водоёма на карте
                    </label>
                    <input
                      id="map-hydro-search"
                      type="search"
                      placeholder="Найти водоём (Истра, Сычёво, Тростенское...)"
                      value={searchQuery}
                      onChange={(e) => void handleSearchChange(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white/95 py-2.5 pl-9 pr-3 text-xs font-medium text-slate-900 shadow-sm backdrop-blur glare:border-2 glare:border-slate-950 glare:bg-white dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100"
                    />
                  </div>
                  <button
                    type="button"
                    aria-label="Фильтры меток на карте"
                    onClick={() => setShowFilters((v) => !v)}
                    className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border px-3 py-2 text-xs font-semibold shadow-sm backdrop-blur ${
                      showFilters
                        ? 'border-sky-600 bg-sky-700 text-white'
                        : 'border-slate-200 bg-white/95 text-slate-700 glare:border-2 glare:border-slate-950 glare:bg-white dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200'
                    }`}
                  >
                    <Filter className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                {/* Search dropdown results */}
                {searchResults.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                    {searchResults.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          const found = item.water_body_id
                            ? waterBodies.find((w) => w.id === item.water_body_id)
                            : undefined;
                          if (found) {
                            handleSelectWaterBody(found);
                            setMapFocusPoint({ lat: found.center.lat, lng: found.center.lng, zoom: 11.5, ts: Date.now() });
                          } else if (typeof item.lat === 'number' && typeof item.lng === 'number') {
                            setMapFocusPoint({ lat: item.lat, lng: item.lng, zoom: 11.5, ts: Date.now() });
                            showToast(`Загружаем водоёмы OSM в районе «${item.title}»...`);
                            void handleDiscoverOsmWaterBodies({
                              lat: item.lat,
                              lng: item.lng,
                              radius_km: 12,
                              query: item.is_water_body ? item.title : undefined,
                              select_title: item.is_water_body ? item.title : undefined,
                              select_type: item.water_type,
                              select_region: item.subtitle,
                            });
                          }
                          setSearchResults([]);
                          setSearchQuery('');
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{item.title}</span>
                        <span className="truncate text-slate-500">{item.subtitle}</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Report Filters Drawer */}
                {showFilters && (
                  <div className="rounded-2xl border border-slate-200 bg-white/95 p-3.5 shadow-lg backdrop-blur space-y-2.5 dark:border-slate-700 dark:bg-slate-900/95">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label htmlFor="flt-species" className="block text-[11px] font-medium text-slate-500">
                          Вид рыбы
                        </label>
                        <select
                          id="flt-species"
                          value={reportSpeciesFilter}
                          onChange={(e) => setReportSpeciesFilter(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                        >
                          <option value="all">Все виды</option>
                          {speciesList.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="flt-since" className="block text-[11px] font-medium text-slate-500">
                          Давность меток
                        </label>
                        <select
                          id="flt-since"
                          value={reportSinceFilter}
                          onChange={(e) => setReportSinceFilter(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                        >
                          <option value="all">За всё время</option>
                          <option value="hour">За час</option>
                          <option value="today">Сегодня</option>
                          <option value="week">За неделю</option>
                        </select>
                      </div>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={verifiedOnly}
                        onChange={(e) => setVerifiedOnly(e.target.checked)}
                        className="h-4 w-4 accent-sky-700"
                      />
                      Только проверенные пользователи
                    </label>
                  </div>
                )}
              </div>

              <FishMap
                waterBodies={visibleWaterBodies}
                selectedWaterBody={selectedWaterBody}
                onSelectWaterBody={handleSelectWaterBody}
                reports={reports}
                depthPoints={depthPoints}
                prospectiveZones={prospectiveZones}
                activeRoute={routeResult}
                layers={layers}
                onToggleLayers={setLayers}
                gpxTracks={gpxTracks}
                onToggleGpxTrackVisibility={handleToggleGpxTrackVisibility}
                historicOverlay={historicOverlay}
                userOrigin={userOrigin}
                onLocateUser={handleLocateUser}
                pickDepthMode={pickDepthMode}
                onPickCoordinate={(coords) => {
                  setPickedCoords(coords);
                  showToast(`Координаты выбраны: ${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`);
                }}
                isOnline={isOnline}
                offlineRegions={offlineRegions}
                onDownloadOfflineRegion={handleDownloadOfflineRegion}
                onDeleteOfflineRegion={handleDeleteOfflineRegion}
                onOpenAlerts={() => setAlertsModalOpen(true)}
                alertsEnabled={alertSettings.enabled}
                focusPoint={mapFocusPoint}
                onDiscoverNearby={(center) =>
                  handleDiscoverOsmWaterBodies({
                    lat: center.lat,
                    lng: center.lng,
                    radius_km: 16,
                    region_id: 'all',
                    major_only: false,
                  })
                }
                discoveringOsm={discoveringOsm}
                liveRecording={recordingSession}
                layerMenuToggleSignal={layerMenuToggleSignal}
              />

              <GoodBiteWidget
                items={goodBiteItems}
                totalInRadius={totalIn100Km}
                speciesList={speciesList}
                selectedSpeciesId={goodBiteSpeciesId}
                onSelectSpeciesId={setGoodBiteSpeciesId}
                selectedDay={goodBiteDay}
                onSelectDay={setGoodBiteDay}
                selectedWaterBodyId={selectedWaterBody?.id ?? null}
                onSelectWaterBody={(wb, spId) => {
                  setSelectedFishId(spId);
                  handleSelectWaterBody(wb);
                }}
                onOpenDirectory100Km={() => {
                  setRadiusKm(100);
                  setActiveTab('waterbodies');
                }}
                usingRealGps={usingRealGps}
                onLocateUser={handleLocateUser}
                expandedDesktop={goodBiteExpandedDesktop}
                onToggleDesktop={() => setGoodBiteExpandedDesktop((v) => !v)}
                mobileOpen={goodBiteMobileOpen}
                onOpenMobile={() => setGoodBiteMobileOpen(true)}
                onCloseMobile={() => setGoodBiteMobileOpen(false)}
                favoriteIds={favoriteIds}
                onOpenAlerts={() => setAlertsModalOpen(true)}
                alertsEnabled={alertSettings.enabled}
                selectedRegionId={selectedRegionId}
                onChangeRegionId={handleChangeRegionId}
                majorOnly={majorOnly}
                onToggleMajorOnly={setMajorOnly}
                weather={effectiveWeather}
              />

              <LiveTrackDock
                session={recordingSession}
                themeMode={themeMode}
                mobileSheetOpen={mobileSheetOpen}
                hasSelectedWaterBody={Boolean(selectedWaterBody)}
                goodBiteCount={goodBiteItems.length}
                layersActiveCount={
                  Number(layers.contours) +
                  Number(layers.prospective) +
                  Number(layers.fishActivityHeatmap) +
                  Number(layers.gpxTracks)
                }
                onStartRecording={() => void handleStartRecording()}
                onPauseRecording={handlePauseRecording}
                onResumeRecording={handleResumeRecording}
                onAddWaypoint={handleAddLiveWaypoint}
                onStopAndSave={(customName) => void handleStopAndSaveRecording(customName)}
                onDiscardRecording={() => void handleDiscardRecording()}
                onLocateUser={handleLocateUser}
                onToggleLayersMenu={() => setLayerMenuToggleSignal((s) => s + 1)}
                onOpenGoodBiteMobile={() => setGoodBiteMobileOpen(true)}
              />

              {/* Mobile Compact Selected Water Body Bottom Bar (positioned right under thumb dock with zero overlap) */}
              {selectedWaterBody && !mobileSheetOpen && (() => {
                const mobileCrayfish = assessCrayfishPresence(selectedWaterBody);
                return (
                  <div className="lg:hidden fixed bottom-[62px] left-3 right-3 z-20 pointer-events-none">
                    <button
                      type="button"
                      onClick={() => setMobileSheetOpen(true)}
                      className="pointer-events-auto flex w-full items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white/95 px-3.5 py-2 text-left shadow-lg backdrop-blur glare:border-2 glare:border-slate-950 glare:bg-white dark:border-slate-700 dark:bg-slate-900/95"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-slate-900 dark:text-white">
                          {selectedWaterBody.display_label}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>Прогноз, ИИ-рельеф и маршрут</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              mobileCrayfish.level === 'high'
                                ? 'font-semibold text-teal-700 dark:text-teal-400'
                                : mobileCrayfish.level === 'medium'
                                  ? 'font-semibold text-amber-700 dark:text-amber-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }
                          >
                            {mobileCrayfish.compactBadge}
                          </span>
                        </div>
                      </div>
                      <ChevronUp className="h-5 w-5 shrink-0 text-sky-700 dark:text-sky-400" aria-hidden="true" />
                    </button>
                  </div>
                );
              })()}
            </div>

            {/* Desktop Right Detail Inspector */}
            {selectedWaterBody && (
              <aside className="hidden lg:block lg:w-[400px] xl:w-[440px] 2xl:w-[460px] shrink-0 border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
                <WaterBodySheet
                  waterBody={selectedWaterBody}
                  weather={weather}
                  forecast={forecast}
                  forecastLoading={forecastLoading}
                  speciesList={speciesList}
                  reports={reports}
                  selectedFishId={selectedFishId}
                  onSelectFishId={setSelectedFishId}
                  recommendations={recommendations}
                  depthPoints={depthPoints}
                  prospectiveZones={prospectiveZones}
                  analysis={analysis}
                  reconRunning={reconRunning}
                  onRunRecon={() => void handleRunRecon()}
                  onAddDepthPoint={handleAddDepthPoint}
                  onImportDepthPoints={handleImportDepthPoints}
                  historicOverlay={
                    historicOverlay ? { waterBodyId: historicOverlay.waterBodyId, fileName: historicOverlay.fileName } : null
                  }
                  historicOpacity={layers.historicOpacity}
                  onChangeHistoricOpacity={(val) => setLayers((prev) => ({ ...prev, historicOpacity: val }))}
                  onUploadHistoricMap={handleUploadHistoricMap}
                  onClearHistoricMap={() => setHistoricOverlay(null)}
                  openSeaMapEnabled={layers.openSeaMap}
                  onToggleOpenSeaMap={(enabled) => setLayers((prev) => ({ ...prev, openSeaMap: enabled }))}
                  pickDepthMode={pickDepthMode}
                  onTogglePickDepthMode={() => setPickDepthMode((p) => !p)}
                  pickedCoords={pickedCoords}
                  routeResult={routeResult}
                  routeLoading={routeLoading}
                  avoidUnpaved={avoidUnpaved}
                  onToggleAvoidUnpaved={setAvoidUnpaved}
                  onBuildRoute={(simQuota) => void handleBuildRoute(simQuota)}
                  isFavorite={favoriteIds.includes(selectedWaterBody.id)}
                  onToggleFavorite={() => handleToggleFavorite(selectedWaterBody.id)}
                  onOpenAlerts={() => setAlertsModalOpen(true)}
                  isOnline={isOnline}
                  onVerifySpecies={handleVerifySpecies}
                  onOpenCrayfishGuide={() => {
                    setReferenceSection('crayfish');
                    setActiveTab('reference');
                  }}
                />
              </aside>
            )}

            {/* Mobile Expanded Bottom Sheet */}
            {selectedWaterBody && mobileSheetOpen && (
              <div className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end bg-slate-950/50 backdrop-blur-xs">
                <div className="h-[85dvh] overflow-hidden rounded-t-3xl bg-white shadow-2xl dark:bg-slate-900 pb-safe">
                  <WaterBodySheet
                    waterBody={selectedWaterBody}
                    weather={weather}
                    forecast={forecast}
                    forecastLoading={forecastLoading}
                    speciesList={speciesList}
                    reports={reports}
                    selectedFishId={selectedFishId}
                    onSelectFishId={setSelectedFishId}
                    recommendations={recommendations}
                    depthPoints={depthPoints}
                    prospectiveZones={prospectiveZones}
                    analysis={analysis}
                    reconRunning={reconRunning}
                    onRunRecon={() => void handleRunRecon()}
                    onAddDepthPoint={handleAddDepthPoint}
                    onImportDepthPoints={handleImportDepthPoints}
                    historicOverlay={
                      historicOverlay ? { waterBodyId: historicOverlay.waterBodyId, fileName: historicOverlay.fileName } : null
                    }
                    historicOpacity={layers.historicOpacity}
                    onChangeHistoricOpacity={(val) => setLayers((prev) => ({ ...prev, historicOpacity: val }))}
                    onUploadHistoricMap={handleUploadHistoricMap}
                    onClearHistoricMap={() => setHistoricOverlay(null)}
                    openSeaMapEnabled={layers.openSeaMap}
                    onToggleOpenSeaMap={(enabled) => setLayers((prev) => ({ ...prev, openSeaMap: enabled }))}
                    pickDepthMode={pickDepthMode}
                    onTogglePickDepthMode={() => {
                      setPickDepthMode((p) => !p);
                      setMobileSheetOpen(false);
                    }}
                    pickedCoords={pickedCoords}
                    routeResult={routeResult}
                    routeLoading={routeLoading}
                    avoidUnpaved={avoidUnpaved}
                    onToggleAvoidUnpaved={setAvoidUnpaved}
                    onBuildRoute={(simQuota) => void handleBuildRoute(simQuota)}
                    onCloseMobile={() => setMobileSheetOpen(false)}
                    isFavorite={favoriteIds.includes(selectedWaterBody.id)}
                    onToggleFavorite={() => handleToggleFavorite(selectedWaterBody.id)}
                    onOpenAlerts={() => {
                      setMobileSheetOpen(false);
                      setAlertsModalOpen(true);
                    }}
                    isOnline={isOnline}
                    onVerifySpecies={handleVerifySpecies}
                    onOpenCrayfishGuide={() => {
                      setMobileSheetOpen(false);
                      setReferenceSection('crayfish');
                      setActiveTab('reference');
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'waterbodies' && (
          <WaterBodiesDirectory
            nearbyItems={nearbyItems}
            goodBiteById={goodBiteById}
            goodBiteItems={goodBiteItems}
            speciesList={speciesList}
            reports={reports}
            radiusKm={radiusKm}
            onChangeRadiusKm={setRadiusKm}
            includeUnnamed={includeUnnamed}
            onToggleIncludeUnnamed={setIncludeUnnamed}
            onSelectWaterBody={handleSelectWaterBody}
            onAddWaterBody={handleAddWaterBody}
            onDiscoverOsmNearby={(q) => {
              const reg = selectedRegionId !== 'all' ? getRegionById(selectedRegionId) : null;
              return handleDiscoverOsmWaterBodies({
                lat: reg ? reg.center.lat : userOrigin.lat,
                lng: reg ? reg.center.lng : userOrigin.lng,
                radius_km: reg ? reg.defaultRadiusKm : Math.min(25, Math.max(12, radiusKm)),
                query: q,
                region_id: selectedRegionId,
                major_only: majorOnly,
              });
            }}
            discoveringOsm={discoveringOsm}
            userOrigin={userOrigin}
            favoriteIds={favoriteIds}
            onToggleFavorite={handleToggleFavorite}
            selectedRegionId={selectedRegionId}
            onChangeRegionId={handleChangeRegionId}
            majorOnly={majorOnly}
            onToggleMajorOnly={setMajorOnly}
          />
        )}

        {activeTab === 'reference' && (
          <SpeciesReference
            speciesList={speciesList}
            knotsList={knotsList}
            waterBodies={waterBodies}
            reports={reports}
            selectedWaterBody={selectedWaterBody}
            onSelectWaterBody={handleSelectWaterBody}
            knotsCacheMeta={knotsCacheMeta}
            isOnline={isOnline}
            onRefreshKnotsCache={handleRefreshKnotsCache}
            initialSection={referenceSection}
            onLocateCrayfishSpot={(spot) => {
              setActiveTab('map');
              setMapFocusPoint({ lat: spot.coords.lat, lng: spot.coords.lng, zoom: 11, ts: Date.now() });
              if (isOnline) {
                showToast(`Открываем на карте: ${spot.name} (${spot.region})...`);
                void handleDiscoverOsmWaterBodies({
                  lat: spot.coords.lat,
                  lng: spot.coords.lng,
                  radius_km: 15,
                  query: spot.name,
                  select_title: spot.name,
                  autoSelectNearest: true,
                });
              } else {
                showToast(`Переход к точке «${spot.name}» на карте.`);
              }
            }}
          />
        )}

        {activeTab === 'diary' && (
          <DiaryAndProfile
            reports={reports}
            speciesList={speciesList}
            waterBodies={waterBodies}
            weather={weather}
            user={user}
            isOnline={isOnline}
            manualOffline={manualOffline}
            onToggleManualOffline={setManualOffline}
            offlineRegions={offlineRegions}
            selectedRegionId={selectedRegionId}
            onDownloadOfflineRegion={handleDownloadOfflineRegion}
            onDeleteOfflineRegion={handleDeleteOfflineRegion}
            onFocusOfflineRegion={(reg) => {
              const centerLat = (reg.bbox.north + reg.bbox.south) / 2;
              const centerLng = (reg.bbox.east + reg.bbox.west) / 2;
              setMapFocusPoint({ lat: centerLat, lng: centerLng, zoom: 11, ts: Date.now() });
              setActiveTab('map');
            }}
            gpxTracks={gpxTracks}
            onImportGpxTrack={handleImportGpxTrack}
            onToggleGpxTrackVisibility={handleToggleGpxTrackVisibility}
            onDeleteGpxTrack={handleDeleteGpxTrack}
            onFocusGpxTrack={handleFocusGpxTrack}
            onCreateDiaryEntry={(p) => submitReportOrQueue({ ...p, source: 'diary' })}
            onDeleteReport={handleDeleteReport}
            onUpdateLocalProfile={handleUpdateLocalProfile}
            onImportBackupData={handleImportBackupData}
          />
        )}
      </main>

      {/* Quick Mark Modal */}
      <QuickMarkModal
        isOpen={quickMarkOpen}
        onClose={() => setQuickMarkOpen(false)}
        speciesList={speciesList}
        waterBodies={waterBodies}
        selectedWaterBody={selectedWaterBody}
        currentCoords={selectedWaterBody?.center ?? DEFAULT_ORIGIN}
        onSubmit={(p) => submitReportOrQueue({ ...p, source: 'quick_mark' })}
      />

      {/* PWA Bite Alerts Modal */}
      <BiteAlertsModal
        open={alertsModalOpen}
        onClose={() => setAlertsModalOpen(false)}
        settings={alertSettings}
        onUpdateSettings={handleUpdateAlertSettings}
        permission={notificationPermission}
        onRequestPermission={handleRequestNotificationPermission}
        onCheckNow={handleCheckAlertsNow}
        favoriteIds={favoriteIds}
        onToggleFavorite={handleToggleFavorite}
        waterBodies={waterBodies}
        goodBiteItems={allScoredForAlerts}
        alertHistory={alertHistory}
        onClearHistory={() => {
          setAlertHistory([]);
          void offlineDb.saveAlertHistory([]);
        }}
        onSelectWaterBody={handleSelectWaterBody}
      />

      {/* Non-intrusive Toast Notification */}
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] left-3 z-50 max-w-sm rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lg dark:bg-sky-700 lg:bottom-20 lg:left-3"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
