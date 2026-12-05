import React, {useState} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpDown,
  BellRing,
  Car,
  Check,
  Copy,
  ExternalLink,
  Footprints,
  Loader2,
  MessageCircle,
  Search,
  Smartphone,
} from 'lucide-react';
import {
  METRO_LINES,
  PINK_LINE_SKIPPED_NAMES,
  PUNE_METRO_APP_URL,
  STATIONS,
  WHATSAPP_BOT_NUMBER,
  WHATSAPP_BOT_URL,
  type LineId,
} from '../data/puneMetroData';
import {
  assessOriginParking,
  type PlannedRoute,
  type VehicleType,
} from '../utils/transitLogic';
import {PuneMetroMap, type LiveGpsCoords} from './PuneMetroMap';

interface GroundingSource {
  title: string;
  uri: string;
}

interface LivePlanResponse {
  operationalSummary: string;
  originStationStatus: string;
  destinationStationStatus: string;
  parkingHeadline: string;
  parkingAdvice: string;
  interchangeNote: string;
  sources: GroundingSource[];
}

interface PlanParkBookTabProps {
  originId: string;
  destinationId: string;
  vehicleType: VehicleType;
  route: PlannedRoute;
  isOnline: boolean;
  livePosition: LiveGpsCoords | null;
  gpsNearestStationId: string | null;
  gpsNearestDistanceMeters: number | null;
  gpsStatusNote: string | null;
  isLocating: boolean;
  onRequestGpsFix: () => void;
  onChangeOrigin: (id: string) => void;
  onChangeDestination: (id: string) => void;
  onChangeVehicle: (v: VehicleType) => void;
  onSwapStations: () => void;
  onArmRideAlert: () => void;
}

const LINE_DOT_CLASS: Record<LineId, string> = {
  pink: 'bg-pink-600',
  purple: 'bg-violet-600',
  aqua: 'bg-cyan-600',
};

const LINE_ORDER: LineId[] = ['pink', 'purple', 'aqua'];

export const PlanParkBookTab: React.FC<PlanParkBookTabProps> = ({
  originId,
  destinationId,
  vehicleType,
  route,
  isOnline,
  livePosition,
  gpsNearestStationId,
  gpsNearestDistanceMeters,
  gpsStatusNote,
  isLocating,
  onRequestGpsFix,
  onChangeOrigin,
  onChangeDestination,
  onChangeVehicle,
  onSwapStations,
  onArmRideAlert,
}) => {
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveData, setLiveData] = useState<LivePlanResponse | null>(null);
  const [copiedPhone, setCopiedPhone] = useState(false);

  const localParking = assessOriginParking(originId, vehicleType);

  const handleCopyWhatsApp = async () => {
    try {
      await navigator.clipboard.writeText(WHATSAPP_BOT_NUMBER);
      setCopiedPhone(true);
      setTimeout(() => setCopiedPhone(false), 2000);
    } catch {
      setCopiedPhone(false);
    }
  };

  const handleLiveCheck = async () => {
    if (!isOnline) {
      setLiveError(
        'Offline right now — using cached timetables and local 2W/4W parking guidance.'
      );
      return;
    }

    setLiveLoading(true);
    setLiveError(null);

    try {
      const origin = STATIONS[originId];
      const destination = STATIONS[destinationId];
      const response = await fetch('/api/plan', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          originName: origin.name,
          originLine: METRO_LINES[origin.lines[0]].shortName,
          destinationName: destination.name,
          destinationLine: METRO_LINES[destination.lines[0]].shortName,
          vehicleType,
          requiresTwoQR: route.requiresTwoQRTickets,
        }),
      });
      const payload = (await response.json()) as LivePlanResponse & {error?: string};
      if (!response.ok) {
        throw new Error(payload.error || 'Unable to verify live station status.');
      }
      setLiveData(payload);
    } catch (err) {
      setLiveError(
        err instanceof Error ? err.message : 'Unable to reach live status service.'
      );
    } finally {
      setLiveLoading(false);
    }
  };

  const renderStationOptions = () =>
    LINE_ORDER.map((lineId) => {
      const line = METRO_LINES[lineId];
      return (
        <optgroup key={lineId} label={`${line.name} — ${line.corridor}`}>
          {line.stationIds.map((id) => {
            const st = STATIONS[id];
            const skippedSuffix =
              st.operationalStatus === 'Skipped / Under Construction'
                ? ' (Skipped / Under Construction)'
                : '';
            return (
              <option key={`${lineId}-${id}`} value={id}>
                {st.name}
                {skippedSuffix}
              </option>
            );
          })}
        </optgroup>
      );
    });

  const hasSkippedEndpoint =
    route.origin.operationalStatus === 'Skipped / Under Construction' ||
    route.destination.operationalStatus === 'Skipped / Under Construction';

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column: Trip Builder, Parking Mode & 1-Tap Booking */}
      <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 space-y-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Plan, Park &amp; Book
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Check operational status across Pink, Purple &amp; Aqua lines, get realistic 2W/4W parking options, and book in one tap.
          </p>
        </div>

        {/* Origin & Destination */}
        <div className="space-y-3">
          <div>
            <label
              htmlFor="origin-station-select"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Boarding Station
            </label>
            <select
              id="origin-station-select"
              value={originId}
              onChange={(e) => {
                onChangeOrigin(e.target.value);
                setLiveData(null);
              }}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-600 focus:border-pink-600"
            >
              {renderStationOptions()}
            </select>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                onSwapStations();
                setLiveData(null);
              }}
              aria-label="Swap boarding and destination stations"
              className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              Swap stations
            </button>
          </div>

          <div>
            <label
              htmlFor="destination-station-select"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Destination Station
            </label>
            <select
              id="destination-station-select"
              value={destinationId}
              onChange={(e) => {
                onChangeDestination(e.target.value);
                setLiveData(null);
              }}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-600 focus:border-pink-600"
            >
              {renderStationOptions()}
            </select>
          </div>
        </div>

        {/* Parking Vehicle Mode */}
        <div>
          <span className="block text-xs font-semibold text-slate-700 mb-2">
            Parking &amp; First-Mile Mode
          </span>
          <div
            className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl"
            role="group"
            aria-label="Vehicle mode for parking assistant"
          >
            {(
              [
                {id: '2W', label: '2W Bike', icon: Footprints},
                {id: '4W', label: '4W Car', icon: Car},
                {id: 'Feeder', label: 'Feeder', icon: Footprints},
              ] as const
            ).map(({id, label}) => {
              const active = vehicleType === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    onChangeVehicle(id);
                    setLiveData(null);
                  }}
                  aria-pressed={active}
                  className={`min-h-[44px] px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Primary Action: Live Search Grounding Check */}
        <button
          type="button"
          onClick={handleLiveCheck}
          disabled={liveLoading}
          className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60"
        >
          {liveLoading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Checking Live Stations &amp; Route...
            </>
          ) : (
            <>
              <Search className="w-4 h-4" />
              Check Live Stations &amp; Route
            </>
          )}
        </button>

        {liveError && (
          <div
            role="status"
            className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900"
          >
            {liveError}
          </div>
        )}

        {/* Divider + 1-Tap Official Booking */}
        <div className="pt-4 border-t border-slate-200 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">1-Tap Official Ticket Booking</h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {WHATSAPP_BOT_NUMBER}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <a
              href={WHATSAPP_BOT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              WhatsApp Bot
              <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" />
            </a>

            <a
              href={PUNE_METRO_APP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Smartphone className="w-4 h-4 shrink-0" />
              Pune Metro App
              <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </a>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
            <span>Prefer saving the number manually?</span>
            <button
              type="button"
              onClick={handleCopyWhatsApp}
              className="min-h-[36px] px-2.5 py-1 rounded-lg hover:bg-slate-100 text-slate-800 font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              {copiedPhone ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy {WHATSAPP_BOT_NUMBER}
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Right Column: Route Breakdown, Two-QR Alert, and Parking Assistant */}
      <div className="lg:col-span-7 space-y-5">
        {/* Route Summary Card */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <p className="text-xs font-medium text-slate-500">
                Planned Metro Journey
              </p>
              <h2 className="text-lg font-bold text-slate-900 mt-0.5 flex flex-wrap items-center gap-2">
                <span>{route.origin.name}</span>
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                <span>{route.destination.name}</span>
              </h2>
            </div>

            <div className="flex items-center gap-3 text-sm font-mono tabular-nums text-slate-800 shrink-0">
              <span className="font-semibold">{route.totalStops} stops</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>{route.estimatedMinutes} min</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="font-semibold text-pink-700">₹{route.estimatedFareInr}</span>
            </div>
          </div>

          {/* District Court Two-QR Interchange Alert */}
          {route.requiresTwoQRTickets && (
            <div
              data-testid="two-qr-alert"
              className="p-4 rounded-xl bg-rose-50 border border-rose-200 space-y-1.5"
            >
              <div className="flex items-center gap-2 text-rose-900 font-semibold text-sm">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>District Court Two-QR Interchange Rule Applies</span>
              </div>
              <p className="text-xs text-rose-900/90 leading-relaxed">
                {route.twoQRReason}
              </p>
            </div>
          )}

          {/* Skipped Endpoint Warning */}
          {hasSkippedEndpoint && (
            <div
              role="alert"
              className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-1"
            >
              <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Selected Station Currently Skipped / Under Construction</span>
              </div>
              <p className="text-xs text-amber-900/90 leading-relaxed">
                Trains pass this station without stopping under December 2026 operations. Please board or alight at an adjacent operational Pink Line stop.
              </p>
            </div>
          )}

          {/* Segment Breakdown */}
          <div className="space-y-4">
            {route.segments.map((seg, idx) => (
              <div
                key={`${seg.lineId}-${idx}`}
                className="flex items-start justify-between gap-4 py-2"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className={`w-3 h-3 rounded-full mt-1.5 shrink-0 ${LINE_DOT_CLASS[seg.lineId]}`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      {seg.lineName}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {STATIONS[seg.stationIds[0]].name} to{' '}
                      {STATIONS[seg.stationIds[seg.stationIds.length - 1]].name}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Operator: {METRO_LINES[seg.lineId].operator}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-600 shrink-0">
                  {seg.stopsCount} {seg.stopsCount === 1 ? 'stop' : 'stops'}
                </span>
              </div>
            ))}
          </div>

          {route.skippedStations.length > 0 && (
            <p className="text-xs text-slate-500">
              Trains bypass {route.skippedStations.length} under-construction stops on this route:{' '}
              {route.skippedStations.map((s) => s.name).join(', ')}.
            </p>
          )}

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-500">
              <span>Origin status: {liveData?.originStationStatus ?? route.origin.operationalStatus}</span>
              <span aria-hidden="true" className="mx-2">·</span>
              <span>Destination status: {liveData?.destinationStationStatus ?? route.destination.operationalStatus}</span>
            </div>
            <button
              type="button"
              onClick={onArmRideAlert}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <BellRing className="w-3.5 h-3.5" />
              Arm Headphone &amp; Vibration Alert
            </button>
          </div>
        </section>

        {/* December 2026 Pink Line Phase Advisory */}
        <section
          data-testid="phase-advisory"
          className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">
              Pink Line Phase Advisory (Dec 2026)
            </h2>
            <span className="text-xs font-semibold text-emerald-700">
              19 Stations Operational · 4 Skipped
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Full corridor service is operational across 19 stations from Maan to District Court (Interchange). Only these 4 stations are currently Skipped / Under Construction: {PINK_LINE_SKIPPED_NAMES.join(', ')}.
          </p>
        </section>

        {/* 2W/4W Parking Assistant Card */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">
              2W/4W Parking Assistant
            </h2>
            <span className="text-xs font-semibold text-slate-600">
              Mode: {vehicleType} · Status: {localParking.status}
            </span>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-semibold text-slate-900">
              {liveData?.parkingHeadline || localParking.headline}
            </p>
            <p className="text-sm text-slate-600 leading-relaxed">
              {liveData?.parkingAdvice || localParking.recommendation}
            </p>
            {localParking.nearestParkAndRideHub && (
              <p className="text-xs font-medium text-pink-700 pt-1">
                Recommended nearby 4W park-and-ride hub: {localParking.nearestParkAndRideHub}
              </p>
            )}
          </div>

          {/* Live Gemini Grounding Summary + Sources */}
          {liveData && (
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div>
                <h3 className="text-xs font-semibold text-slate-800">
                  Live Operational Check (Search Grounding)
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {liveData.operationalSummary}
                </p>
                {liveData.interchangeNote && (
                  <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                    {liveData.interchangeNote}
                  </p>
                )}
              </div>

              {liveData.sources.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-slate-500 mb-1.5">
                    Verified Search Sources
                  </p>
                  <ul className="space-y-1">
                    {liveData.sources.map((src) => (
                      <li key={src.uri}>
                        <a
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-pink-700 hover:underline inline-flex items-center gap-1 break-all"
                        >
                          <span>{src.title}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
      </div>

      {/* Interactive 3-Line Network & Route Map */}
      <section
        data-testid="network-map-section"
        className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4"
      >
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900">
            Interactive Pune Metro Network &amp; Route Map
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Filter by line, zoom in to inspect every operational and skipped Pink Line stop, plot your live GPS fix, or tap any station to board or exit there.
          </p>
        </div>

        <PuneMetroMap
          route={route}
          livePosition={livePosition}
          gpsNearestStationId={gpsNearestStationId}
          gpsNearestDistanceMeters={gpsNearestDistanceMeters}
          gpsStatusNote={gpsStatusNote}
          isLocating={isLocating}
          onRequestGpsFix={onRequestGpsFix}
          onSelectAsOrigin={(id) => {
            onChangeOrigin(id);
            setLiveData(null);
          }}
          onSelectAsDestination={(id) => {
            onChangeDestination(id);
            setLiveData(null);
          }}
        />
      </section>
    </div>
  );
};
