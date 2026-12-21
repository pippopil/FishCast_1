import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Layers, X } from 'lucide-react';
import type { BathymetryIntelligence, BathymetryPoint, WaterBody } from '../lib/types';

const BathymetrySlice3DViewer = lazy(() =>
  import('./BathymetrySlice3DViewer').then((m) => ({ default: m.BathymetrySlice3DViewer }))
);

interface BathymetrySlicePanelProps {
  waterBody: WaterBody;
  depthPoints: BathymetryPoint[];
  intel: BathymetryIntelligence;
}

export const BathymetrySlicePanel: React.FC<BathymetrySlicePanelProps> = ({
  waterBody,
  depthPoints,
  intel,
}) => {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expanded]);

  return (
    <div
      data-testid="bathymetry-slice-card"
      className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-3 glare:border-2 glare:border-slate-950 dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
            <Layers className="h-4 w-4 text-orange-600 dark:text-orange-400 shrink-0" aria-hidden="true" />
            <span>3D-срез рельефа по линии заброса</span>
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
            Выберите направление и сдвиг линии A → B, чтобы раскрыть свал и бровки
          </p>
        </div>
      </div>

      {expanded ? (
        <div className="flex h-[180px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 text-center text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
          <span>3D-срез рельефа открыт в полноэкранном режиме</span>
          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="rounded-lg bg-sky-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-800"
          >
            Вернуть в карточку
          </button>
        </div>
      ) : (
        <Suspense
          fallback={
            <div className="flex h-[268px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              Загрузка 3D-среза рельефа...
            </div>
          }
        >
          <BathymetrySlice3DViewer
            waterBody={waterBody}
            depthPoints={depthPoints}
            intel={intel}
            onToggleExpand={() => setExpanded(true)}
            heightClassName="h-[268px]"
          />
        </Suspense>
      )}

      {/* Fullscreen Interactive 3D Cast-Line Cutaway Modal */}
      {expanded && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`3D-срез рельефа: ${waterBody.display_label}`}
          data-testid="bathymetry-slice-modal"
          className="fixed inset-0 z-50 flex flex-col bg-slate-950/70 p-3 sm:p-6"
        >
          <div className="mx-auto flex h-full w-full max-w-5xl flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xl sm:p-4 dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2.5 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                  3D-срез рельефа дна — {waterBody.display_label}
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Интерактивный разрез вдоль линии заброса A → B с выделением свалов и бровок
                </p>
              </div>
              <button
                type="button"
                data-testid="close-slice-modal-btn"
                aria-label="Закрыть окно 3D-среза"
                onClick={() => setExpanded(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="min-h-0 flex-1">
              <Suspense
                fallback={
                  <div className="flex h-full min-h-[340px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                    Загрузка 3D-среза рельефа...
                  </div>
                }
              >
                <BathymetrySlice3DViewer
                  waterBody={waterBody}
                  depthPoints={depthPoints}
                  intel={intel}
                  expanded
                  onToggleExpand={() => setExpanded(false)}
                />
              </Suspense>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
