import React from 'react';
import { BookOpen, Compass, Map as MapIcon, Moon, NotebookPen, Radio, Sun, SunMedium, WifiOff } from 'lucide-react';
import type { ThemeMode } from '../lib/types';
import { PWAInstallButton } from './PWAInstallButton';

export type AppTab = 'map' | 'waterbodies' | 'reference' | 'diary';

interface TopNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onOpenQuickMark: () => void;
  isOnline: boolean;
  themeMode: ThemeMode;
  onCycleTheme: () => void;
  isRecordingTrack?: boolean;
}

const NAV_ITEMS: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'map', label: 'Карта', icon: MapIcon },
  { id: 'waterbodies', label: 'Водоёмы', icon: Compass },
  { id: 'reference', label: 'Справочник', icon: BookOpen },
  { id: 'diary', label: 'Дневник', icon: NotebookPen },
];

const THEME_LABELS: Record<ThemeMode, { label: string; nextAria: string }> = {
  day: { label: 'День', nextAria: 'Переключить тему на яркое солнце' },
  glare: { label: 'Солнце', nextAria: 'Переключить тему на ночную' },
  night: { label: 'Ночь', nextAria: 'Переключить тему на дневную' },
};

export const TopNav: React.FC<TopNavProps> = ({
  activeTab,
  onSelectTab,
  onOpenQuickMark,
  isOnline,
  themeMode,
  onCycleTheme,
  isRecordingTrack = false,
}) => {
  const themeInfo = THEME_LABELS[themeMode];
  const ThemeIcon = themeMode === 'night' ? Moon : themeMode === 'glare' ? Sun : SunMedium;

  return (
    <>
      {/* Desktop & Mobile Top Header (3-zone contract on desktop, compact <=56px on mobile) */}
      <header className="sticky top-0 z-30 w-full max-w-full border-b border-slate-200 bg-white/95 backdrop-blur-md glare:border-b-2 glare:border-slate-900 glare:bg-white dark:border-slate-800 dark:bg-slate-900/95 pt-safe">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-2 px-3 sm:px-4 md:gap-8 md:px-6">
          {/* Zone 1: Brand Title */}
          <a
            href="#map"
            onClick={(e) => {
              e.preventDefault();
              onSelectTab('map');
            }}
            className="inline-flex min-w-0 items-center gap-2 text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap sm:text-base md:text-lg"
          >
            <img
              src="/app-icon-128.png"
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="h-7 w-7 rounded-lg shadow-xs shrink-0"
            />
            <span className="truncate">Клёвый прогноз</span>
          </a>

          {/* Zone 2: Navigation links (Desktop) */}
          <nav aria-label="Основная навигация" className="hidden md:flex items-center gap-6">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`relative py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-sky-700 glare:font-bold glare:text-sky-900 dark:text-sky-400'
                      : 'text-slate-600 hover:text-slate-900 glare:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-[13px] h-0.5 bg-sky-700 glare:h-1 glare:bg-slate-950 dark:bg-sky-400" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Theme switcher + Primary CTA */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!isOnline && (
              <span
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold text-amber-800 glare:border glare:border-amber-900 glare:bg-amber-100 dark:text-amber-400 whitespace-nowrap"
                title="Работает автономно с локальной базой устройства"
              >
                <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Автономно</span>
              </span>
            )}

            <div className="hidden lg:flex items-center">
              <PWAInstallButton />
            </div>

            <button
              type="button"
              data-testid="theme-cycle-btn"
              onClick={onCycleTheme}
              aria-label={themeInfo.nextAria}
              title={`Режим экрана: ${themeInfo.label}`}
              className={`inline-flex min-h-[38px] md:min-h-[40px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                themeMode === 'glare'
                  ? 'border-2 border-slate-950 bg-amber-300 text-slate-950 hover:bg-amber-400'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <ThemeIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{themeInfo.label}</span>
            </button>

            <button
              type="button"
              onClick={onOpenQuickMark}
              aria-label="Быстрая отметка: клюёт сейчас"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-sky-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-800 glare:border-2 glare:border-slate-950 glare:bg-sky-900 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 sm:px-3.5 md:min-h-[40px] md:px-4 md:text-sm"
            >
              <Radio className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="sm:hidden">Клёв</span>
              <span className="hidden sm:inline">Клюёт сейчас</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Fixed Bottom Tab Bar (Thumb zone, strictly contained within viewport + safe-area) */}
      <nav
        aria-label="Мобильная навигация"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 w-full max-w-full overflow-x-hidden box-border border-t border-slate-200 bg-white/95 backdrop-blur-md glare:border-t-2 glare:border-slate-950 glare:bg-white dark:border-slate-800 dark:bg-slate-900/95 pb-safe"
      >
        <div className="grid h-14 w-full grid-cols-4 items-center px-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex min-h-[44px] min-w-0 w-full flex-col items-center justify-center gap-0.5 px-1 text-[10px] sm:text-[11px] font-semibold transition-colors ${
                  active
                    ? 'text-sky-700 glare:font-extrabold glare:text-slate-950 glare:underline glare:decoration-2 glare:underline-offset-4 dark:text-sky-400'
                    : 'text-slate-600 hover:text-slate-900 glare:text-slate-800 dark:text-slate-400'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="max-w-full truncate leading-tight">
                  {item.label}
                  {item.id === 'map' && isRecordingTrack ? ' ●' : ''}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};
