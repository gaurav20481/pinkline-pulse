import React, {useState} from 'react';
import {Check, Download, Smartphone, X} from 'lucide-react';
import {METRO_LINES, STATIONS, type LineId} from '../data/puneMetroData';
import {usePWAInstall} from '../hooks/usePWAInstall';
import {PuneMetroMap, type LiveGpsCoords} from './PuneMetroMap';

export const OFFLINE_STORAGE_KEY = 'pinkline_offline_pack_v1';

export interface OfflinePackMeta {
  downloadedAt: string;
  stationCount: number;
  lineCount: number;
  version: string;
}

export function loadOfflinePackMeta(): OfflinePackMeta | null {
  try {
    const raw = localStorage.getItem(OFFLINE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {meta?: OfflinePackMeta};
    return parsed.meta ?? null;
  } catch {
    return null;
  }
}

interface OfflineDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  offlineMeta: OfflinePackMeta | null;
  onDownloaded: (meta: OfflinePackMeta) => void;
  isOnline: boolean;
  livePosition?: LiveGpsCoords | null;
}

export const OfflineDrawer: React.FC<OfflineDrawerProps> = ({
  isOpen,
  onClose,
  offlineMeta,
  onDownloaded,
  isOnline,
  livePosition = null,
}) => {
  const [selectedLine, setSelectedLine] = useState<LineId>('pink');
  const [isSaving, setIsSaving] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();

  if (!isOpen) return null;

  const handleDownloadPack = async () => {
    setIsSaving(true);
    const meta: OfflinePackMeta = {
      downloadedAt: new Date().toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
      stationCount: Object.keys(STATIONS).length,
      lineCount: Object.keys(METRO_LINES).length,
      version: '2026.1',
    };

    const payload = {
      meta,
      lines: METRO_LINES,
      stations: STATIONS,
      interchangeRule:
        'District Court (Civil Court) connects MahaMetro Purple/Aqua lines with PMRDA Pink Line 3. Two separate QR tickets are required.',
    };

    try {
      localStorage.setItem(OFFLINE_STORAGE_KEY, JSON.stringify(payload));
      if ('caches' in window) {
        const cache = await caches.open('pinkline-offline-pack-v1');
        await cache.put(
          '/offline-network-pack.json',
          new Response(JSON.stringify(payload), {
            headers: {'Content-Type': 'application/json'},
          })
        );
      }
    } catch {
      // Fallback to localStorage only if Cache API is restricted
    } finally {
      setIsSaving(false);
      onDownloaded(meta);
    }
  };

  const activeLine = METRO_LINES[selectedLine];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-drawer-title"
    >
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-white rounded-t-3xl md:rounded-2xl border border-slate-200 shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
          <div>
            <h2 id="offline-drawer-title" className="text-lg font-semibold text-slate-900">
              Offline Network Map &amp; Schedules
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isOnline ? 'Connected' : 'Offline Mode Active'} · {Object.keys(STATIONS).length} stations across 3 lines
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close offline network panel"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-6 space-y-6">
          {/* Download & Install Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                {offlineMeta
                  ? `Offline Pack Saved (${offlineMeta.downloadedAt})`
                  : 'Save Complete Pune Metro Pack for Tunnel & No-Data Trips'}
              </p>
              <p className="text-xs text-slate-600 mt-1">
                Stores schematic map, all {Object.keys(STATIONS).length} stations, first/last train timings, parking rules, and two-QR interchange guide locally.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!isInstalled && isInstallable && (
                <button
                  type="button"
                  onClick={install}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-100 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <Smartphone className="w-4 h-4" />
                  Install App
                </button>
              )}
              {!isInstalled && !isInstallable && isIOS && (
                <button
                  type="button"
                  onClick={() => setShowIOSGuide((v) => !v)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
                >
                  Install on iOS
                </button>
              )}
              <button
                type="button"
                onClick={handleDownloadPack}
                disabled={isSaving}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-pink-600 text-white text-xs font-semibold hover:bg-pink-700 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                {offlineMeta ? <Check className="w-4 h-4" /> : <Download className="w-4 h-4" />}
                {offlineMeta ? 'Refresh Offline Pack' : 'Download Network & Schedules'}
              </button>
            </div>
          </div>

          {showIOSGuide && (
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-700">
              In Safari, tap <strong>Share</strong> then choose <strong>Add to Home Screen</strong> to keep PinkLine Pulse accessible without mobile data.
            </div>
          )}

          {/* Interactive Offline Network Map */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Pune Metro 3-Line Network Map (Works Offline)
            </h3>
            <PuneMetroMap
              defaultFilter="all"
              livePosition={livePosition}
              compact
            />
          </div>

          {/* Line Timetable Browser */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(['pink', 'purple', 'aqua'] as LineId[]).map((lineId) => (
                  <button
                    key={lineId}
                    type="button"
                    onClick={() => setSelectedLine(lineId)}
                    className={`min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      selectedLine === lineId
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {METRO_LINES[lineId].shortName}
                  </button>
                ))}
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-600">
                First {activeLine.firstTrain} · Last {activeLine.lastTrain} · Peak every {activeLine.peakHeadwayMin}m
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-60 overflow-y-auto">
              {activeLine.stationIds.map((id, idx) => {
                const st = STATIONS[id];
                const isSkipped = st.operationalStatus === 'Skipped / Under Construction';
                return (
                  <div
                    key={id}
                    className={`flex items-center justify-between gap-4 px-4 py-2.5 text-xs ${
                      isSkipped ? 'bg-amber-50/50' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono tabular-nums text-slate-400 w-5 shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span
                        className={`font-medium truncate ${
                          isSkipped ? 'text-slate-500' : 'text-slate-900'
                        }`}
                      >
                        {st.name}
                      </span>
                    </div>
                    {isSkipped ? (
                      <span className="text-amber-800 font-semibold shrink-0">
                        Skipped / Under Construction
                      </span>
                    ) : (
                      <div className="flex items-center gap-3 text-slate-500 shrink-0">
                        <span>Operational</span>
                        <span aria-hidden="true">·</span>
                        <span>2W: {st.parking2W}</span>
                        <span aria-hidden="true">·</span>
                        <span>4W: {st.parking4W}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
