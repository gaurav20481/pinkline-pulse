import {useCallback, useMemo, useState} from 'react';
import {BellRing, Camera, Compass, Download, WifiOff} from 'lucide-react';
import {OfflineDrawer, loadOfflinePackMeta, type OfflinePackMeta} from './components/OfflineDrawer';
import {PlanParkBookTab} from './components/PlanParkBookTab';
import {type LiveGpsCoords} from './components/PuneMetroMap';
import {RideAlertTab} from './components/RideAlertTab';
import {SnapSignTab} from './components/SnapSignTab';
import {ALL_STATION_LIST} from './data/puneMetroData';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import {
  findClosestStationInIds,
  formatDistanceLabel,
  planMetroRoute,
  type VehicleType,
} from './utils/transitLogic';

type ActiveTab = 'plan' | 'alert' | 'snap';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('plan');
  const [originId, setOriginId] = useState<string>('hinjewadi-phase-1');
  const [destinationId, setDestinationId] = useState<string>('swargate');
  const [vehicleType, setVehicleType] = useState<VehicleType>('4W');
  const [offlineDrawerOpen, setOfflineDrawerOpen] = useState<boolean>(false);
  const [offlineMeta, setOfflineMeta] = useState<OfflinePackMeta | null>(() =>
    loadOfflinePackMeta()
  );

  const [livePosition, setLivePosition] = useState<LiveGpsCoords | null>(null);
  const [gpsNearestStationId, setGpsNearestStationId] = useState<string | null>(null);
  const [gpsNearestDistanceMeters, setGpsNearestDistanceMeters] = useState<number | null>(null);
  const [gpsStatusNote, setGpsStatusNote] = useState<string | null>(null);
  const [isLocating, setIsLocating] = useState<boolean>(false);

  const isOnline = useOnlineStatus();

  const plannedRoute = useMemo(
    () => planMetroRoute(originId, destinationId),
    [originId, destinationId]
  );

  const handleSwapStations = () => {
    setOriginId(destinationId);
    setDestinationId(originId);
  };

  const handleGpsUpdate = useCallback(
    (
      coords: LiveGpsCoords,
      nearestId: string | null,
      nearestDist: number | null,
      statusNote: string
    ) => {
      setLivePosition(coords);
      setGpsNearestStationId(nearestId);
      setGpsNearestDistanceMeters(nearestDist);
      setGpsStatusNote(statusNote);
    },
    []
  );

  const handleRequestOneShotGps = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setGpsStatusNote('Browser GPS unavailable on this device.');
      return;
    }
    setIsLocating(true);
    setGpsStatusNote('Acquiring GPS fix...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        const {latitude, longitude, accuracy, speed} = pos.coords;
        const speedKmh =
          typeof speed === 'number' && Number.isFinite(speed) && speed >= 0
            ? Math.round(speed * 3.6)
            : null;
        const coords: LiveGpsCoords = {
          lat: latitude,
          lng: longitude,
          accuracyMeters: accuracy || 0,
          speedKmh,
          updatedAt: Date.now(),
        };
        const closest = findClosestStationInIds(
          latitude,
          longitude,
          ALL_STATION_LIST.map((s) => s.id),
          false
        );
        setLivePosition(coords);
        if (closest) {
          setGpsNearestStationId(closest.station.id);
          setGpsNearestDistanceMeters(closest.distanceMeters);
          setGpsStatusNote(
            `Nearest operational station: ${closest.station.name} (${formatDistanceLabel(
              closest.distanceMeters
            )})`
          );
        }
      },
      (err) => {
        setIsLocating(false);
        setGpsStatusNote(
          err.code === 1
            ? 'Location permission denied — allow browser location access to locate you on the map.'
            : `GPS unavailable (${err.message}).`
        );
      },
      {enableHighAccuracy: true, maximumAge: 5000, timeout: 10000}
    );
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 pb-20 md:pb-8">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('plan')}
            className="text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 text-left"
          >
            PinkLine Pulse
          </button>

          {/* Zone 2: Clean single-line text nav links (Desktop) */}
          <nav
            aria-label="Primary trip tabs"
            className="hidden md:flex items-center gap-6 h-full"
          >
            {(
              [
                {id: 'plan', label: 'Plan & Park'},
                {id: 'alert', label: 'Ride Alert'},
                {id: 'snap', label: 'Snap-a-Sign'},
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`h-full px-1 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-pink-600 text-slate-900 font-semibold'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action button */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setOfflineDrawerOpen(true)}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              {offlineMeta ? 'Offline Ready' : 'Offline Pack'}
            </button>
          </div>
        </div>
      </header>

      {/* Connectivity Notice when browser is offline */}
      {!isOnline && (
        <div
          role="status"
          className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-900"
        >
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 font-medium">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              Offline Mode — Cached maps, timetables, parking rules, and GPS alerts remain available.
            </span>
            <button
              type="button"
              onClick={() => setOfflineDrawerOpen(true)}
              className="font-semibold underline whitespace-nowrap shrink-0"
            >
              Open Offline Map
            </button>
          </div>
        </div>
      )}

      {/* Main Content Workspace */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {activeTab === 'plan' && (
          <PlanParkBookTab
            originId={originId}
            destinationId={destinationId}
            vehicleType={vehicleType}
            route={plannedRoute}
            isOnline={isOnline}
            livePosition={livePosition}
            gpsNearestStationId={gpsNearestStationId}
            gpsNearestDistanceMeters={gpsNearestDistanceMeters}
            gpsStatusNote={gpsStatusNote}
            isLocating={isLocating}
            onRequestGpsFix={handleRequestOneShotGps}
            onChangeOrigin={setOriginId}
            onChangeDestination={setDestinationId}
            onChangeVehicle={setVehicleType}
            onSwapStations={handleSwapStations}
            onArmRideAlert={() => setActiveTab('alert')}
          />
        )}

        {activeTab === 'alert' && (
          <RideAlertTab
            plannedRoute={plannedRoute}
            livePosition={livePosition}
            onGpsUpdate={handleGpsUpdate}
          />
        )}

        {activeTab === 'snap' && (
          <SnapSignTab
            defaultDestinationName={plannedRoute.destination.name}
            isOnline={isOnline}
          />
        )}
      </main>

      {/* Mobile Bottom Thumb Navigation (<= 64px height, total sticky <= 120px < 15% cap) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-3 items-center"
      >
        {(
          [
            {id: 'plan', label: 'Plan & Park', icon: Compass},
            {id: 'alert', label: 'Ride Alert', icon: BellRing},
            {id: 'snap', label: 'Snap-a-Sign', icon: Camera},
          ] as const
        ).map(({id, label, icon: Icon}) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              aria-current={active ? 'page' : undefined}
              className={`h-full flex flex-col items-center justify-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                active ? 'text-pink-600 font-semibold' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[11px] leading-none">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Offline Network Map & Schedule Drawer */}
      <OfflineDrawer
        isOpen={offlineDrawerOpen}
        onClose={() => setOfflineDrawerOpen(false)}
        offlineMeta={offlineMeta}
        onDownloaded={(meta) => setOfflineMeta(meta)}
        isOnline={isOnline}
        livePosition={livePosition}
      />
    </div>
  );
}
