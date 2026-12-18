import React, { useEffect, useState } from 'react';
import {
  Check,
  Layers,
  LocateFixed,
  MapPin,
  Pause,
  Play,
  Route,
  Square,
  TrendingUp,
  X,
} from 'lucide-react';
import { formatTrackDistance } from '../lib/gpxParser';
import {
  WAYPOINT_KIND_META,
  formatTrackElapsedClock,
  getActiveRecordingDurationSeconds,
} from '../lib/trackRecorder';
import type { LiveRecordingSession, ThemeMode, WaypointKind } from '../lib/types';

interface LiveTrackDockProps {
  session: LiveRecordingSession | null;
  themeMode: ThemeMode;
  mobileSheetOpen: boolean;
  hasSelectedWaterBody: boolean;
  goodBiteCount: number;
  layersActiveCount: number;
  onStartRecording: () => void;
  onPauseRecording: () => void;
  onResumeRecording: () => void;
  onAddWaypoint: (kind: WaypointKind, depthM: number | null, note: string) => void;
  onStopAndSave: (customName?: string) => void;
  onDiscardRecording: () => void;
  onLocateUser: () => void;
  onToggleLayersMenu: () => void;
  onOpenGoodBiteMobile: () => void;
}

const WAYPOINT_QUICK_KINDS: WaypointKind[] = ['hole', 'dropoff', 'snag', 'catch', 'parking'];

export const LiveTrackDock: React.FC<LiveTrackDockProps> = ({
  session,
  themeMode,
  mobileSheetOpen,
  hasSelectedWaterBody,
  goodBiteCount,
  layersActiveCount,
  onStartRecording,
  onPauseRecording,
  onResumeRecording,
  onAddWaypoint,
  onStopAndSave,
  onDiscardRecording,
  onLocateUser,
  onToggleLayersMenu,
  onOpenGoodBiteMobile,
}) => {
  const [elapsedSec, setElapsedSec] = useState(0);
  const [waypointPickerOpen, setWaypointPickerOpen] = useState(false);
  const [waypointDepth, setWaypointDepth] = useState('');
  const [waypointNote, setWaypointNote] = useState('');
  const [savePromptOpen, setSavePromptOpen] = useState(false);
  const [saveName, setSaveName] = useState('');

  useEffect(() => {
    if (!session) {
      setElapsedSec(0);
      setWaypointPickerOpen(false);
      setSavePromptOpen(false);
      return;
    }
    const updateClock = () => {
      setElapsedSec(getActiveRecordingDurationSeconds(session));
    };
    updateClock();
    if (session.status !== 'recording') return;
    const id = setInterval(updateClock, 1000);
    return () => clearInterval(id);
  }, [session]);

  if (mobileSheetOpen) return null;

  const glareBorder = themeMode === 'glare' ? 'border-2 border-slate-950 shadow-none' : 'border border-slate-200 shadow-lg dark:border-slate-700';

  const handleQuickWaypoint = (kind: WaypointKind) => {
    const parsedDepth = Number(waypointDepth.replace(',', '.'));
    const depth = Number.isFinite(parsedDepth) && parsedDepth > 0 && parsedDepth <= 150 ? parsedDepth : null;
    onAddWaypoint(kind, depth, waypointNote.trim());
    setWaypointDepth('');
    setWaypointNote('');
    setWaypointPickerOpen(false);
  };

  const openSaveDialog = () => {
    setSaveName(session?.name ?? '');
    setWaypointPickerOpen(false);
    setSavePromptOpen(true);
  };

  const confirmSave = (e: React.FormEvent) => {
    e.preventDefault();
    onStopAndSave(saveName.trim() || undefined);
    setSavePromptOpen(false);
  };

  return (
    <>
      {/* Waypoint Quick-Pick Drawer (Thumb-friendly bottom overlay when open) */}
      {session && waypointPickerOpen && (
        <div
          data-testid="live-waypoint-picker"
          className={`fixed left-3 right-3 z-30 md:left-3 md:right-auto md:w-[380px] md:bottom-[134px] rounded-2xl bg-white/95 p-3.5 backdrop-blur-md dark:bg-slate-900/95 ${glareBorder} ${
            hasSelectedWaterBody ? 'bottom-[178px]' : 'bottom-[120px]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Быстрая точка маршрута (GPS)
            </span>
            <button
              type="button"
              aria-label="Закрыть выбор точки"
              onClick={() => setWaypointPickerOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-2.5 grid grid-cols-5 gap-1.5">
            {WAYPOINT_QUICK_KINDS.map((kind) => {
              const meta = WAYPOINT_KIND_META[kind];
              return (
                <button
                  key={kind}
                  type="button"
                  data-testid={`wpt-kind-${kind}`}
                  onClick={() => handleQuickWaypoint(kind)}
                  className="flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-1 py-1.5 text-[11px] font-bold text-slate-900 hover:border-sky-500 hover:bg-sky-50 glare:border-2 glare:border-slate-900 glare:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: meta.color }}
                    aria-hidden="true"
                  />
                  <span className="truncate max-w-full">{meta.shortLabel}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-2.5 grid grid-cols-3 gap-2">
            <input
              type="text"
              inputMode="decimal"
              aria-label="Глубина в метрах"
              placeholder="Глубина, м"
              value={waypointDepth}
              onChange={(e) => setWaypointDepth(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-xs text-slate-900 glare:border-slate-900 glare:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <input
              type="text"
              aria-label="Короткая заметка к точке"
              placeholder="Заметка (ракушка, поклёвка...)"
              value={waypointNote}
              onChange={(e) => setWaypointNote(e.target.value)}
              className="col-span-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-900 glare:border-slate-900 glare:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>
      )}

      {/* Save Track Name Prompt */}
      {session && savePromptOpen && (
        <form
          onSubmit={confirmSave}
          data-testid="live-track-save-modal"
          className={`fixed left-3 right-3 z-30 md:left-3 md:right-auto md:w-[380px] md:bottom-[134px] rounded-2xl bg-white/95 p-3.5 backdrop-blur-md dark:bg-slate-900/95 space-y-2.5 ${glareBorder} ${
            hasSelectedWaterBody ? 'bottom-[178px]' : 'bottom-[120px]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Сохранить маршрут в дневник (GPX)
            </span>
            <button
              type="button"
              aria-label="Закрыть сохранение маршрута"
              onClick={() => setSavePromptOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <input
            type="text"
            aria-label="Название маршрута"
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
            placeholder="Например: Берег → Дальняя бровка"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 glare:border-slate-900 glare:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
            <span>{formatTrackDistance(session.distance_m)}</span>
            <span>{formatTrackElapsedClock(elapsedSec)}</span>
            <span>{session.waypoints.length} точек</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              data-testid="live-track-confirm-save"
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 py-2 text-xs font-bold text-white hover:bg-teal-800 glare:bg-slate-950"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              Сохранить GPX
            </button>
            <button
              type="button"
              data-testid="live-track-discard"
              onClick={() => {
                setSavePromptOpen(false);
                onDiscardRecording();
              }}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-rose-300 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40"
            >
              Сбросить
            </button>
          </div>
        </form>
      )}

      {/* Desktop Bottom-Left Live Track Control (clear of center reservoir & right-hand GoodBiteWidget) */}
      <div className="hidden md:flex fixed bottom-[76px] left-3 z-20">
        {!session ? (
          <button
            type="button"
            data-testid="start-track-desktop-btn"
            onClick={onStartRecording}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-white/95 px-4 py-2 text-xs font-bold text-slate-900 backdrop-blur transition-colors hover:bg-sky-50 dark:bg-slate-900/95 dark:text-slate-100 dark:hover:bg-slate-800 whitespace-nowrap ${glareBorder}`}
          >
            <Route className="h-4 w-4 text-sky-700 dark:text-sky-400" aria-hidden="true" />
            <span>Запись GPS-трека</span>
          </button>
        ) : (
          <div
            data-testid="live-track-hud-desktop"
            className={`flex items-center gap-2.5 rounded-2xl bg-white/95 px-3 py-1.5 backdrop-blur dark:bg-slate-900/95 ${glareBorder}`}
          >
            <div className="flex items-center gap-2 pr-1">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  session.status === 'recording' ? 'bg-rose-600' : 'bg-amber-500'
                }`}
                aria-hidden="true"
              />
              <div className="font-mono text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                {formatTrackElapsedClock(elapsedSec)}
              </div>
              <span className="text-slate-300 dark:text-slate-700">|</span>
              <div className="font-mono text-xs font-semibold text-sky-800 dark:text-sky-300 tabular-nums">
                {formatTrackDistance(session.distance_m)}
              </div>
              {session.last_accuracy_m !== null && (
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  ±{session.last_accuracy_m}м
                </span>
              )}
              <span className="font-mono text-[11px] text-teal-700 dark:text-teal-400 tabular-nums">
                {session.waypoints.length} точ.
              </span>
            </div>

            <button
              type="button"
              data-testid="live-wpt-btn-desktop"
              onClick={() => setWaypointPickerOpen((v) => !v)}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-sky-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-800 whitespace-nowrap"
            >
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              + Точка
            </button>

            <button
              type="button"
              onClick={session.status === 'recording' ? onPauseRecording : onResumeRecording}
              aria-label={session.status === 'recording' ? 'Пауза записи' : 'Продолжить запись'}
              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {session.status === 'recording' ? (
                <Pause className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              data-testid="live-track-stop-desktop"
              onClick={openSaveDialog}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-800 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200 whitespace-nowrap"
            >
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              Стоп
            </button>
          </div>
        )}
      </div>

      {/* Mobile (< md) One-Handed Bottom Thumb Dock */}
      <div
        data-testid="mobile-thumb-dock"
        className={`md:hidden fixed left-3 right-3 z-20 transition-all ${
          hasSelectedWaterBody ? 'bottom-[120px]' : 'bottom-[62px]'
        }`}
      >
        {!session ? (
          <div
            className={`grid grid-cols-4 gap-1 rounded-2xl bg-white/95 p-1.5 backdrop-blur-md dark:bg-slate-900/95 ${glareBorder}`}
          >
            <button
              type="button"
              data-testid="start-track-mobile-btn"
              onClick={onStartRecording}
              className="flex min-h-[46px] items-center justify-center gap-1 rounded-xl bg-sky-700 px-1.5 text-[11.5px] font-bold text-white glare:bg-slate-950 active:scale-[0.98] whitespace-nowrap"
            >
              <Route className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Трек</span>
            </button>

            <button
              type="button"
              data-testid="thumb-gps-btn"
              onClick={onLocateUser}
              aria-label="Моя позиция GPS"
              className="flex min-h-[46px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-1.5 text-[11.5px] font-semibold text-slate-900 glare:border-slate-900 glare:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 whitespace-nowrap"
            >
              <LocateFixed className="h-3.5 w-3.5 shrink-0 text-sky-700 dark:text-sky-400" aria-hidden="true" />
              <span>GPS</span>
            </button>

            <button
              type="button"
              data-testid="thumb-layers-btn"
              onClick={onToggleLayersMenu}
              aria-label={`Слои глубин: включено ${layersActiveCount}`}
              className="flex min-h-[46px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-1.5 text-[11.5px] font-semibold text-slate-900 glare:border-slate-900 glare:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 whitespace-nowrap"
            >
              <Layers className="h-3.5 w-3.5 shrink-0 text-sky-700 dark:text-sky-400" aria-hidden="true" />
              <span>Слои</span>
              <span className="font-mono text-[10px] opacity-75 tabular-nums">{layersActiveCount}</span>
            </button>

            <button
              type="button"
              data-testid="good-bite-trigger-mobile"
              onClick={onOpenGoodBiteMobile}
              aria-label={`Хороший клёв: ${goodBiteCount} водоёмов`}
              className="flex min-h-[46px] items-center justify-center gap-1 rounded-xl border border-teal-600/35 bg-teal-50/80 px-1.5 text-[11.5px] font-bold text-teal-900 glare:border-slate-900 glare:bg-amber-300 glare:text-slate-950 dark:border-teal-700 dark:bg-teal-950/50 dark:text-teal-200 whitespace-nowrap"
            >
              <TrendingUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Клёв</span>
              <span className="font-mono text-[10px] font-extrabold tabular-nums">{goodBiteCount}</span>
            </button>
          </div>
        ) : (
          <div
            data-testid="live-track-hud-mobile"
            className={`flex items-center justify-between gap-1.5 rounded-2xl bg-white/95 px-2.5 py-1.5 backdrop-blur-md dark:bg-slate-900/95 ${glareBorder}`}
          >
            <div className="min-w-0 flex-1 pl-1">
              <div className="flex items-center gap-1.5 font-mono text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    session.status === 'recording' ? 'bg-rose-600' : 'bg-amber-500'
                  }`}
                  aria-hidden="true"
                />
                <span>{formatTrackElapsedClock(elapsedSec)}</span>
                <span>·</span>
                <span className="text-sky-800 dark:text-sky-300">{formatTrackDistance(session.distance_m)}</span>
              </div>
              <div className="truncate font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                {session.last_accuracy_m !== null ? `±${session.last_accuracy_m} м · ` : ''}
                {session.waypoints.length} точ.
              </div>
            </div>

            <button
              type="button"
              data-testid="live-wpt-btn-mobile"
              onClick={() => setWaypointPickerOpen((v) => !v)}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-xl bg-sky-700 px-3 text-xs font-bold text-white glare:bg-slate-950 whitespace-nowrap shrink-0"
            >
              <MapPin className="h-4 w-4" aria-hidden="true" />
              <span>+ Точка</span>
            </button>

            <button
              type="button"
              onClick={session.status === 'recording' ? onPauseRecording : onResumeRecording}
              aria-label={session.status === 'recording' ? 'Пауза' : 'Продолжить'}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-800 glare:border-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 shrink-0"
            >
              {session.status === 'recording' ? (
                <Pause className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              data-testid="live-track-stop-mobile"
              onClick={openSaveDialog}
              aria-label="Завершить и сохранить трек"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-rose-300 bg-rose-50 text-rose-800 glare:border-slate-900 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200 shrink-0"
            >
              <Square className="h-4 w-4 fill-current" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </>
  );
};
