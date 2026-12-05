import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  Crosshair,
  LocateFixed,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import {
  METRO_LINES,
  STATIONS,
  type LineId,
  type MetroStation,
} from '../data/puneMetroData';
import {formatDistanceLabel, type PlannedRoute} from '../utils/transitLogic';

export interface LiveGpsCoords {
  lat: number;
  lng: number;
  accuracyMeters: number;
  speedKmh: number | null;
  updatedAt: number;
}

export type MapFilterMode = 'all' | 'pink' | 'purple' | 'aqua' | 'route';

interface PuneMetroMapProps {
  route?: PlannedRoute;
  livePosition?: LiveGpsCoords | null;
  gpsNearestStationId?: string | null;
  gpsNearestDistanceMeters?: number | null;
  gpsStatusNote?: string | null;
  isLocating?: boolean;
  onRequestGpsFix?: () => void;
  onSelectAsOrigin?: (stationId: string) => void;
  onSelectAsDestination?: (stationId: string) => void;
  defaultFilter?: MapFilterMode;
  compact?: boolean;
}

const VIEW_W = 920;
const VIEW_H = 500;
const PAD_L = 68;
const PAD_R = 76;
const PAD_T = 44;
const PAD_B = 48;

const MIN_LNG = 73.6869; // Maan
const MAX_LNG = 73.9145; // Ramwadi
const MIN_LAT = 18.5018; // Swargate
const MAX_LAT = 18.6298; // PCMC

function projectCoords(lat: number, lng: number, stationId?: string): {x: number; y: number} {
  const usableW = VIEW_W - PAD_L - PAD_R;
  const usableH = VIEW_H - PAD_T - PAD_B;
  let x = PAD_L + ((lng - MIN_LNG) / (MAX_LNG - MIN_LNG)) * usableW;
  let y = PAD_T + ((MAX_LAT - lat) / (MAX_LAT - MIN_LAT)) * usableH;

  // Separate Pink Line skipped Shivaji Nagar slightly from Purple Line Shivajinagar so both stay clickable
  if (stationId === 'shivajinagar-pink') {
    x += 8;
    y -= 9;
  }
  return {x, y};
}

// Curated anchor landmarks for uncluttered 1x network overview
const ANCHOR_LABELS: Record<
  string,
  {label: string; anchor: 'start' | 'middle' | 'end'; dx: number; dy: number}
> = {
  maan: {label: 'Maan', anchor: 'start', dx: 0, dy: -13},
  'hinjewadi-phase-1': {label: 'Hinjawadi Ph-I', anchor: 'middle', dx: 0, dy: -13},
  'mahalunge-sports-complex': {label: 'Mahalunge Sports', anchor: 'end', dx: -8, dy: 16},
  'baner-gaon': {label: 'Baner Gaon (Skipped)', anchor: 'start', dx: 8, dy: -11},
  aundh: {label: 'Aundh', anchor: 'end', dx: -8, dy: 16},
  university: {label: 'SPPU University', anchor: 'start', dx: 6, dy: -12},
  pcmc: {label: 'PCMC Bhavan', anchor: 'start', dx: 10, dy: 4},
  bhosari: {label: 'Bhosari', anchor: 'start', dx: 10, dy: 4},
  shivajinagar: {label: 'Shivajinagar', anchor: 'end', dx: -12, dy: 4},
  'district-court': {label: 'District Court (2-QR)', anchor: 'middle', dx: 0, dy: 24},
  swargate: {label: 'Swargate', anchor: 'start', dx: 12, dy: 4},
  vanaz: {label: 'Vanaz', anchor: 'end', dx: -10, dy: 5},
  'deccan-gymkhana': {label: 'Deccan', anchor: 'end', dx: -10, dy: 14},
  'pune-railway-station': {label: 'Pune Rly Stn', anchor: 'start', dx: 8, dy: -13},
  'kalyani-nagar': {label: 'Kalyani Nagar', anchor: 'end', dx: -8, dy: -12},
  ramwadi: {label: 'Ramwadi', anchor: 'end', dx: 0, dy: -13},
};

const SHORT_NAME_OVERRIDES: Record<string, string> = {
  'maan-midc-circle-phase-2': 'MIDC Ph-II',
  'maan-bus-depot': 'Maan Depot',
  'hinjewadi-phase-2-circle-2': 'Ph-II Circle-2',
  'hinjewadi-phase-2-circle-1': 'Ph-II Circle-1',
  'padmabhushan-chowk': 'Padmabhushan',
  'shivaji-maharaj-chowk-hinjewadi': 'Shivaji Chowk',
  'hinjewadi-phase-1': 'Hinjawadi Ph-I',
  'mahalunge-sports-complex': 'Mahalunge Sports',
  'rk-laxman-museum-balewadi': 'R K Laxman',
  'balewadi-high-street': 'High St',
  'baner-pashan-link-road': 'Baner Link Rd',
  university: 'SPPU University',
  'bhosalenagar-rbi': 'Bhosalenagar',
  'agriculture-college': 'Agri College',
  'shivajinagar-pink': 'Shivaji Ngr (Ph3)',
  'district-court': 'District Court',
  'sambhaji-udyan': 'Sambhaji Udyan',
  'pune-railway-station': 'Pune Rly Stn',
  'ruby-hall-clinic': 'Ruby Hall',
  'sant-tukaram-nagar': 'Sant Tukaram',
  'garware-college': 'Garware',
};

function getConciseStationLabel(st: MetroStation): string {
  return SHORT_NAME_OVERRIDES[st.id] ?? st.name;
}

const LINE_COLORS: Record<LineId, string> = {
  pink: '#db2777',
  purple: '#7c3aed',
  aqua: '#0891b2',
};

export const PuneMetroMap: React.FC<PuneMetroMapProps> = ({
  route,
  livePosition,
  gpsNearestStationId,
  gpsNearestDistanceMeters,
  gpsStatusNote,
  isLocating = false,
  onRequestGpsFix,
  onSelectAsOrigin,
  onSelectAsDestination,
  defaultFilter = 'all',
  compact = false,
}) => {
  const [filter, setFilter] = useState<MapFilterMode>(defaultFilter);
  const [zoom, setZoom] = useState<number>(1);
  const [inspectedStationId, setInspectedStationId] = useState<string>(
    route?.origin.id ?? 'district-court'
  );

  const stationPoints = useMemo(() => {
    const pts: Record<string, {x: number; y: number}> = {};
    for (const [id, st] of Object.entries(STATIONS)) {
      pts[id] = projectCoords(st.lat, st.lng, id);
    }
    return pts;
  }, []);

  const routeStationSet = useMemo(
    () => new Set(route?.orderedStationIds ?? []),
    [route]
  );

  const inspectedStation = STATIONS[inspectedStationId] ?? STATIONS['district-court'];
  const liveProjected = livePosition
    ? projectCoords(livePosition.lat, livePosition.lng)
    : null;

  // Determine whether live GPS lies reasonably inside Pune bounds before plotting dot
  const isLiveInsidePuneBounds =
    livePosition &&
    livePosition.lat >= 18.45 &&
    livePosition.lat <= 18.68 &&
    livePosition.lng >= 73.64 &&
    livePosition.lng <= 73.96;

  const isLineVisible = (lineId: LineId) => {
    if (filter === 'all') return true;
    if (filter === 'route') {
      return route ? route.segments.some((s) => s.lineId === lineId) : true;
    }
    return filter === lineId;
  };

  const showDetailedLabels = zoom >= 1.8;

  return (
    <div className="space-y-3">
      {/* Toolbar: Line Focus + Zoom + GPS Locate */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl"
          role="group"
          aria-label="Filter metro map corridor"
        >
          {(
            [
              {id: 'all', label: 'All Lines'},
              {id: 'pink', label: 'Pink (19+4)'},
              {id: 'purple', label: 'Purple'},
              {id: 'aqua', label: 'Aqua'},
              ...(route ? [{id: 'route', label: 'My Route'} as const] : []),
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              aria-pressed={filter === item.id}
              className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                filter === item.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onRequestGpsFix && (
            <button
              type="button"
              onClick={onRequestGpsFix}
              disabled={isLocating}
              className="min-h-[36px] px-3 py-1.5 rounded-lg border border-pink-200 bg-pink-50 hover:bg-pink-100 text-pink-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <LocateFixed className="w-3.5 h-3.5" />
              {isLocating ? 'Locating...' : 'Locate Me'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(1, Number((z - 0.4).toFixed(1))))}
            disabled={zoom <= 1}
            aria-label="Zoom out map"
            className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center disabled:opacity-40"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono tabular-nums text-slate-600 px-1 min-w-[38px] text-center">
            {zoom.toFixed(1)}x
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.4).toFixed(1))))}
            disabled={zoom >= 2.6}
            aria-label="Zoom in map"
            className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center disabled:opacity-40"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          {zoom !== 1 && (
            <button
              type="button"
              onClick={() => setZoom(1)}
              aria-label="Reset map zoom"
              className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-pink-600 inline-block" />
          Pink Line (19 Operational)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full border-2 border-dashed border-amber-600 bg-amber-50 inline-block" />
          4 Skipped / Under Construction
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-violet-600 inline-block" />
          Purple Line
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-cyan-600 inline-block" />
          Aqua Line
        </span>
        {livePosition && (
          <span className="inline-flex items-center gap-1.5 text-sky-700 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-sky-500 ring-2 ring-sky-200 inline-block" />
            Live GPS
          </span>
        )}
      </div>

      {/* Interactive Zoomable / Scrollable SVG Map Canvas */}
      <div
        className={`w-full overflow-auto rounded-xl border border-slate-200 bg-slate-50 ${
          compact ? 'max-h-[390px]' : 'max-h-[460px]'
        }`}
      >
        <div
          style={{
            width: `${Math.round(zoom * 100)}%`,
            minWidth: zoom > 1 ? undefined : '540px',
          }}
        >
          <svg
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            className="w-full h-auto block select-none"
            role="img"
            aria-label="Interactive Pune Metro map displaying Pink, Purple, and Aqua lines"
          >
            {/* Subtle Geographic Grid */}
            <defs>
              <pattern id="metro-grid" width="46" height="46" patternUnits="userSpaceOnUse">
                <path
                  d="M 46 0 L 0 0 0 46"
                  fill="none"
                  stroke="#e2e8f0"
                  strokeWidth="0.7"
                />
              </pattern>
            </defs>
            <rect width={VIEW_W} height={VIEW_H} fill="url(#metro-grid)" />

            {/* Corridor Polyline Layers */}
            {(['purple', 'aqua', 'pink'] as LineId[]).map((lineId) => {
              const visible = isLineVisible(lineId);
              const ptsString = METRO_LINES[lineId].stationIds
                .map((id) => {
                  const p = stationPoints[id];
                  return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                })
                .join(' ');
              return (
                <polyline
                  key={`line-${lineId}`}
                  points={ptsString}
                  fill="none"
                  stroke={LINE_COLORS[lineId]}
                  strokeWidth={visible ? 4.5 : 2.5}
                  strokeOpacity={filter === 'route' ? 0.22 : visible ? 0.85 : 0.16}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            })}

            {/* Highlight Active Planned Route Segments */}
            {route &&
              route.segments.map((seg, idx) => {
                const ptsString = seg.stationIds
                  .map((id) => {
                    const p = stationPoints[id];
                    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                  })
                  .join(' ');
                return (
                  <g key={`active-seg-${idx}`}>
                    <polyline
                      points={ptsString}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth="9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <polyline
                      points={ptsString}
                      fill="none"
                      stroke={LINE_COLORS[seg.lineId]}
                      strokeWidth="5.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                );
              })}

            {/* Station Nodes & Labels */}
            {(['purple', 'aqua', 'pink'] as LineId[]).map((lineId) =>
              METRO_LINES[lineId].stationIds.map((id, idxInLine) => {
                // Render District Court once at top z-order below
                if (id === 'district-court') return null;

                const st = STATIONS[id];
                const pt = stationPoints[id];
                const isSkipped =
                  st.operationalStatus === 'Skipped / Under Construction';
                const isOrigin = route?.origin.id === id;
                const isDest = route?.destination.id === id;
                const isOnRoute = routeStationSet.has(id);
                const isSelected = inspectedStationId === id;
                const isGpsNearest = gpsNearestStationId === id;
                const lineVisible = isLineVisible(lineId);

                const faded =
                  filter === 'route'
                    ? !isOnRoute && !isSelected
                    : !lineVisible && !isSelected && !isOrigin && !isDest;

                const anchorMeta = ANCHOR_LABELS[id];
                const shouldShowLabel =
                  isOrigin ||
                  isDest ||
                  isSelected ||
                  isGpsNearest ||
                  (showDetailedLabels && lineVisible) ||
                  (Boolean(anchorMeta) && (lineVisible || filter === 'all'));

                const labelText =
                  anchorMeta && !showDetailedLabels && !isOrigin && !isDest
                    ? anchorMeta.label
                    : getConciseStationLabel(st);

                const fallbackDy =
                  idxInLine % 3 === 0 ? -12 : idxInLine % 3 === 1 ? 16 : -24;
                const labelDy = anchorMeta ? anchorMeta.dy : fallbackDy;
                const labelDx = anchorMeta ? anchorMeta.dx : 0;
                const textAnchor = anchorMeta ? anchorMeta.anchor : 'middle';

                return (
                  <g
                    key={`node-${lineId}-${id}`}
                    className="cursor-pointer"
                    opacity={faded ? 0.25 : 1}
                    onClick={() => setInspectedStationId(id)}
                  >
                    {/* Invisible comfortable touch hit-target */}
                    <circle cx={pt.x} cy={pt.y} r="13" fill="transparent" />

                    {(isSelected || isOrigin || isDest) && (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r="10"
                        fill="none"
                        stroke={isOrigin ? '#0f172a' : isDest ? '#db2777' : '#334155'}
                        strokeWidth="2.2"
                      />
                    )}

                    {isSkipped ? (
                      <>
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r="5.2"
                          fill="#fffbeb"
                          stroke="#d97706"
                          strokeWidth="2.2"
                          strokeDasharray="2.5 2"
                        />
                        <line
                          x1={pt.x - 2.5}
                          y1={pt.y - 2.5}
                          x2={pt.x + 2.5}
                          y2={pt.y + 2.5}
                          stroke="#b45309"
                          strokeWidth="1.5"
                        />
                      </>
                    ) : (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isOrigin || isDest || isSelected ? 6 : 4.5}
                        fill={isOrigin ? '#0f172a' : isDest ? '#db2777' : '#ffffff'}
                        stroke={LINE_COLORS[lineId]}
                        strokeWidth="2.8"
                      />
                    )}

                    {shouldShowLabel && (
                      <text
                        x={pt.x + labelDx}
                        y={pt.y + labelDy}
                        textAnchor={textAnchor}
                        fontSize={
                          isOrigin || isDest || isSelected
                            ? '10.5'
                            : showDetailedLabels
                            ? '8.8'
                            : '10'
                        }
                        fontWeight={
                          isOrigin || isDest || isSelected || anchorMeta ? '700' : '500'
                        }
                        fill={isSkipped ? '#b45309' : '#0f172a'}
                        stroke="#f8fafc"
                        strokeWidth="3"
                        paintOrder="stroke"
                      >
                        {isOrigin ? `Start: ${labelText}` : isDest ? `Exit: ${labelText}` : labelText}
                      </text>
                    )}
                  </g>
                );
              })
            )}

            {/* District Court 3-Line Interchange Hub Node */}
            {(() => {
              const dc = stationPoints['district-court'];
              const dcMeta = ANCHOR_LABELS['district-court'];
              const isSelected = inspectedStationId === 'district-court';
              return (
                <g
                  className="cursor-pointer"
                  onClick={() => setInspectedStationId('district-court')}
                >
                  <circle cx={dc.x} cy={dc.y} r="15" fill="transparent" />
                  <circle
                    cx={dc.x}
                    cy={dc.y}
                    r={isSelected ? 12 : 10}
                    fill="#0f172a"
                    stroke="#ffffff"
                    strokeWidth="2.5"
                  />
                  <circle cx={dc.x} cy={dc.y} r="4" fill="#db2777" />
                  <text
                    x={dc.x + dcMeta.dx}
                    y={dc.y + dcMeta.dy}
                    textAnchor={dcMeta.anchor}
                    fontSize="10.5"
                    fontWeight="700"
                    fill="#9f1239"
                    stroke="#f8fafc"
                    strokeWidth="3.5"
                    paintOrder="stroke"
                  >
                    {dcMeta.label}
                  </text>
                </g>
              );
            })()}

            {/* Live GPS Rider Marker */}
            {liveProjected && isLiveInsidePuneBounds && (
              <g pointerEvents="none">
                <circle
                  cx={liveProjected.x}
                  cy={liveProjected.y}
                  r="16"
                  fill="#0ea5e9"
                  fillOpacity="0.2"
                  stroke="#0284c7"
                  strokeWidth="1.2"
                />
                <circle
                  cx={liveProjected.x}
                  cy={liveProjected.y}
                  r="6"
                  fill="#0284c7"
                  stroke="#ffffff"
                  strokeWidth="2.2"
                />
              </g>
            )}
          </svg>
        </div>
      </div>

      {/* Live GPS Map Status (if user located or GPS active) */}
      {(gpsStatusNote || livePosition) && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 px-1">
          <span className="inline-flex items-center gap-1.5">
            <Crosshair className="w-3.5 h-3.5 text-sky-600 shrink-0" />
            <span>
              {gpsStatusNote ||
                (gpsNearestStationId && STATIONS[gpsNearestStationId]
                  ? `GPS near ${STATIONS[gpsNearestStationId].name} (${formatDistanceLabel(
                      gpsNearestDistanceMeters ?? null
                    )})`
                  : 'GPS coordinates updated')}
            </span>
          </span>
          {livePosition && (
            <span className="font-mono tabular-nums text-slate-500">
              ±{Math.round(livePosition.accuracyMeters)} m
              {!isLiveInsidePuneBounds ? ' · Outside Pune Metro bounds' : ''}
            </span>
          )}
        </div>
      )}

      {/* Selected Station Inspector */}
      <div
        data-testid="map-station-inspector"
        className="p-4 rounded-xl border border-slate-200 bg-slate-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-slate-900">
              {inspectedStation.name}
            </span>
            <span className="text-xs text-slate-500">
              {inspectedStation.marathiName}
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span
              className={`text-xs font-semibold ${
                inspectedStation.operationalStatus === 'Skipped / Under Construction'
                  ? 'text-amber-700 inline-flex items-center gap-1'
                  : 'text-emerald-700'
              }`}
            >
              {inspectedStation.operationalStatus === 'Skipped / Under Construction' && (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              )}
              {inspectedStation.operationalStatus}
            </span>
          </div>
          <p className="text-xs text-slate-600">
            2W: {inspectedStation.parking2W} · 4W: {inspectedStation.parking4W} — {inspectedStation.feederRecommendation}
          </p>
        </div>

        {(onSelectAsOrigin || onSelectAsDestination) && (
          <div className="flex items-center gap-2 shrink-0">
            {onSelectAsOrigin && (
              <button
                type="button"
                onClick={() => onSelectAsOrigin(inspectedStation.id)}
                className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0"
              >
                Board Here
              </button>
            )}
            {onSelectAsDestination && (
              <button
                type="button"
                onClick={() => onSelectAsDestination(inspectedStation.id)}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-xs font-semibold text-white whitespace-nowrap shrink-0"
              >
                Exit Here
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
