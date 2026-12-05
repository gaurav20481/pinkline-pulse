import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  BellOff,
  CheckCircle2,
  ListOrdered,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Navigation,
  SkipForward,
  Volume2,
  Vibrate,
} from 'lucide-react';
import {ALL_STATION_LIST, METRO_LINES, STATIONS, type LineId} from '../data/puneMetroData';
import {
  buildSpokenCueText,
  evaluateGpsRouteMatch,
  evaluatePreArrival,
  findClosestStationInIds,
  formatDistanceLabel,
  type CueLanguage,
  type PlannedRoute,
} from '../utils/transitLogic';
import {PuneMetroMap, type LiveGpsCoords} from './PuneMetroMap';

interface RideAlertTabProps {
  plannedRoute: PlannedRoute;
  livePosition: LiveGpsCoords | null;
  onGpsUpdate: (
    coords: LiveGpsCoords,
    nearestStationId: string | null,
    nearestDistanceMeters: number | null,
    statusNote: string
  ) => void;
}

function playHeadphoneChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [587.33, 880]; // D5 -> A5 clear transit chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.18);
      gain.gain.setValueAtTime(0.001, now + idx * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.18 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.18 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.18);
      osc.stop(now + idx * 0.18 + 0.28);
    });
  } catch {
    // AudioContext may be blocked before user gesture
  }
}

function speakCue(text: string, language: CueLanguage) {
  playHeadphoneChime();
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang =
      language === 'mr' ? 'mr-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';
    utterance.rate = 0.96;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore speech synthesis failures on unsupported platforms
  }
}

function describeGeolocationError(err: GeolocationPositionError): string {
  if (err.code === 1) {
    return 'Location permission denied. Allow location access in browser site settings or step stops manually underground.';
  }
  if (err.code === 2) {
    return 'GPS signal unavailable right now (common inside underground stations). Use manual stop stepper.';
  }
  if (err.code === 3) {
    return 'GPS fix timed out — tap Refresh GPS Fix when near a window or elevated viaduct.';
  }
  return `GPS notice (${err.message}). Use manual stop stepper underground.`;
}

export const RideAlertTab: React.FC<RideAlertTabProps> = ({
  plannedRoute,
  livePosition,
  onGpsUpdate,
}) => {
  const [language, setLanguage] = useState<CueLanguage>('en');
  const [selectedLine, setSelectedLine] = useState<LineId>(
    plannedRoute.destination.lines[0]
  );
  const [destinationId, setDestinationId] = useState<string>(plannedRoute.destination.id);

  const operationalLineStops = useMemo(
    () =>
      METRO_LINES[selectedLine].stationIds.filter(
        (id) => STATIONS[id].operationalStatus === 'Operational'
      ),
    [selectedLine]
  );

  // Build active corridor stops from full multi-line planned route if destination matches
  const activeRouteStops = useMemo(
    () =>
      destinationId === plannedRoute.destination.id &&
      plannedRoute.orderedStationIds.length >= 2
        ? plannedRoute.orderedStationIds
        : operationalLineStops,
    [destinationId, plannedRoute.destination.id, plannedRoute.orderedStationIds, operationalLineStops]
  );

  const [currentStopIdx, setCurrentStopIdx] = useState<number>(0);
  const [isMonitoring, setIsMonitoring] = useState<boolean>(false);
  const [isRefreshingFix, setIsRefreshingFix] = useState<boolean>(false);
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  const [rightView, setRightView] = useState<'stops' | 'map'>('stops');

  const [gpsStatus, setGpsStatus] = useState<string>(
    'GPS standby — start Ride Monitor for live tracking or step stops manually.'
  );
  const [gpsDistanceMeters, setGpsDistanceMeters] = useState<number | null>(null);
  const [gpsDestDistanceMeters, setGpsDestDistanceMeters] = useState<number | null>(null);
  const [gpsInCorridor, setGpsInCorridor] = useState<boolean | null>(null);
  const [gpsNearestId, setGpsNearestId] = useState<string | null>(null);

  const [alertDismissed, setAlertDismissed] = useState<boolean>(false);
  const [vibratePulseCount, setVibratePulseCount] = useState<number>(0);
  const [lastSpokenText, setLastSpokenText] = useState<string>('');

  const watchIdRef = useRef<number | null>(null);
  const currentStopIdxRef = useRef<number>(currentStopIdx);
  currentStopIdxRef.current = currentStopIdx;
  const activeStopRef = useRef<HTMLButtonElement | null>(null);
  const wakeLockRef = useRef<{release: () => Promise<void>} | null>(null);

  // Sync if user updates route on Plan tab
  useEffect(() => {
    setDestinationId(plannedRoute.destination.id);
    setSelectedLine(plannedRoute.destination.lines[0]);
    setCurrentStopIdx(0);
    setAlertDismissed(false);
  }, [plannedRoute.destination.id, plannedRoute.origin.id]);

  const safeStopIdx = Math.min(currentStopIdx, Math.max(0, activeRouteStops.length - 1));

  useEffect(() => {
    if (rightView === 'stops') {
      activeStopRef.current?.scrollIntoView({block: 'nearest', behavior: 'smooth'});
    }
  }, [safeStopIdx, rightView]);

  const currentStationId = activeRouteStops[safeStopIdx] ?? activeRouteStops[0];
  const destinationStation = STATIONS[destinationId] ?? plannedRoute.destination;

  const arrivalState = evaluatePreArrival(
    activeRouteStops,
    currentStationId,
    destinationId
  );

  const isAlertActive = isMonitoring && arrivalState.shouldAlert && !alertDismissed;

  const processIncomingPosition = useCallback(
    (pos: GeolocationPosition) => {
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

      const routeMatch = evaluateGpsRouteMatch({
        lat: latitude,
        lng: longitude,
        orderedStationIds: activeRouteStops,
        currentStopIdx: currentStopIdxRef.current,
        destinationId,
        corridorRadiusMeters: 1200,
      });

      const networkClosest = findClosestStationInIds(
        latitude,
        longitude,
        ALL_STATION_LIST.map((s) => s.id),
        false
      );

      if (routeMatch) {
        setGpsDistanceMeters(routeMatch.distanceToNearestMeters);
        setGpsDestDistanceMeters(routeMatch.distanceToDestinationMeters);
        setGpsInCorridor(routeMatch.inCorridor);
        setGpsNearestId(routeMatch.nearestStation.id);

        if (routeMatch.inCorridor) {
          setCurrentStopIdx(routeMatch.resolvedStopIdx);
          const statusMsg = `Corridor lock: ${routeMatch.nearestStation.name} (${formatDistanceLabel(
            routeMatch.distanceToNearestMeters
          )})`;
          setGpsStatus(statusMsg);
          onGpsUpdate(
            coords,
            routeMatch.nearestStation.id,
            routeMatch.distanceToNearestMeters,
            statusMsg
          );
        } else {
          const networkLabel = networkClosest
            ? `Nearest station on network: ${networkClosest.station.name} (${formatDistanceLabel(
                networkClosest.distanceMeters
              )})`
            : `Nearest route stop: ${routeMatch.nearestStation.name} (${formatDistanceLabel(
                routeMatch.distanceToNearestMeters
              )})`;
          const offCorridorMsg = `Off active metro corridor — ${networkLabel}`;
          setGpsStatus(offCorridorMsg);
          onGpsUpdate(
            coords,
            networkClosest?.station.id ?? routeMatch.nearestStation.id,
            networkClosest?.distanceMeters ?? routeMatch.distanceToNearestMeters,
            offCorridorMsg
          );
        }
      }
    },
    [activeRouteStops, destinationId, onGpsUpdate]
  );

  // Repeating haptic vibration & spoken cue when 1 stop before arrival or arriving
  useEffect(() => {
    if (!isAlertActive) return;

    const cue = buildSpokenCueText(
      destinationStation,
      language,
      arrivalState.isAtDestination
    );
    setLastSpokenText(cue);
    speakCue(cue, language);

    const triggerVibration = () => {
      setVibratePulseCount((c) => c + 1);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([320, 140, 320, 140, 500]);
      }
    };

    triggerVibration();
    const timer = window.setInterval(triggerVibration, 4500);
    return () => {
      window.clearInterval(timer);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(0);
      }
    };
  }, [
    isAlertActive,
    arrivalState.isAtDestination,
    destinationStation,
    language,
  ]);

  // Screen Wake Lock during active monitoring
  useEffect(() => {
    let cancelled = false;
    const acquireWakeLock = async () => {
      if (!isMonitoring) return;
      try {
        const nav = navigator as unknown as {
          wakeLock?: {request: (type: 'screen') => Promise<{release: () => Promise<void>}>};
        };
        if (nav.wakeLock) {
          const lock = await nav.wakeLock.request('screen');
          if (cancelled) {
            await lock.release();
          } else {
            wakeLockRef.current = lock;
            setWakeLockActive(true);
          }
        }
      } catch {
        setWakeLockActive(false);
      }
    };

    if (isMonitoring) {
      acquireWakeLock();
    } else if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
      setWakeLockActive(false);
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && isMonitoring) {
        acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      setWakeLockActive(false);
    };
  }, [isMonitoring]);

  // Browser GPS watcher
  useEffect(() => {
    if (!isMonitoring) {
      if (watchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return;
    }

    if (!('geolocation' in navigator)) {
      setGpsStatus('Browser GPS unavailable — use the stop stepper below.');
      return;
    }

    setGpsStatus('Acquiring high-accuracy GPS fix...');
    watchIdRef.current = navigator.geolocation.watchPosition(
      processIncomingPosition,
      (err) => {
        setGpsStatus(describeGeolocationError(err));
      },
      {enableHighAccuracy: true, maximumAge: 3000, timeout: 12000}
    );

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [isMonitoring, processIncomingPosition]);

  const handleRefreshGpsFix = () => {
    if (!('geolocation' in navigator)) {
      setGpsStatus('Geolocation is not supported on this browser.');
      return;
    }
    setIsRefreshingFix(true);
    setGpsStatus('Refreshing GPS fix...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsRefreshingFix(false);
        processIncomingPosition(pos);
      },
      (err) => {
        setIsRefreshingFix(false);
        setGpsStatus(describeGeolocationError(err));
      },
      {enableHighAccuracy: true, maximumAge: 0, timeout: 12000}
    );
  };

  const handleToggleMonitor = () => {
    if (isMonitoring) {
      setIsMonitoring(false);
      setAlertDismissed(false);
      setGpsStatus('Ride monitor paused');
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } else {
      setAlertDismissed(false);
      setIsMonitoring(true);
    }
  };

  const handleJumpOneStopBefore = () => {
    const destIdx = activeRouteStops.indexOf(destinationId);
    if (destIdx > 0) {
      setCurrentStopIdx(destIdx - 1);
      setAlertDismissed(false);
      setIsMonitoring(true);
    }
  };

  const handleAdvanceStop = () => {
    setAlertDismissed(false);
    setCurrentStopIdx((idx) => Math.min(idx + 1, activeRouteStops.length - 1));
  };

  const handleTestCue = () => {
    const cue = buildSpokenCueText(destinationStation, language, false);
    setLastSpokenText(cue);
    speakCue(cue, language);
    setVibratePulseCount((c) => c + 1);
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([250, 100, 250]);
    }
  };

  const progressPct =
    activeRouteStops.length > 1
      ? Math.round((safeStopIdx / (activeRouteStops.length - 1)) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Visual Exit-Gate Banner (1 Stop Before Arrival or Arriving) */}
      {isAlertActive && (
        <section
          role="alert"
          data-testid="exit-gate-banner"
          className="rounded-2xl bg-slate-900 text-white border-2 border-pink-500 p-5 sm:p-6 shadow-lg space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-pink-400 text-xs font-semibold uppercase tracking-wider">
                <Vibrate className="w-4 h-4" />
                <span>
                  {arrivalState.isAtDestination
                    ? 'Arriving Now — Exit Train'
                    : 'One Stop Before Arrival — Prepare to Exit'}
                </span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                {destinationStation.name}
              </h2>
              <p className="text-sm text-slate-300">
                {destinationStation.marathiName} · {destinationStation.hindiName}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setAlertDismissed(true)}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white text-slate-900 hover:bg-slate-100 text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <BellOff className="w-4 h-4" />
              Dismiss Alert
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-800 border border-slate-700 text-sm text-slate-100">
            <strong className="text-pink-300">Exit Gate Guidance:</strong>{' '}
            {destinationStation.exitGateHint}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-300">
            <span className="font-mono tabular-nums">
              Repeating haptic pulses sent: {vibratePulseCount}
            </span>
            {lastSpokenText && (
              <span className="truncate max-w-xl">Spoken cue: &ldquo;{lastSpokenText}&rdquo;</span>
            )}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Alert Configuration, Multilingual Audio & Live GPS Telemetry */}
        <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Headphone &amp; Vibration Alert
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Live cross-line GPS matching triggers repeating haptics, multilingual voice cues, and exit-gate guidance one stop before arrival.
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <label
                htmlFor="alert-line-select"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Corridor Line
              </label>
              <select
                id="alert-line-select"
                value={selectedLine}
                onChange={(e) => {
                  const line = e.target.value as LineId;
                  setSelectedLine(line);
                  const list = METRO_LINES[line].stationIds.filter(
                    (id) => STATIONS[id].operationalStatus === 'Operational'
                  );
                  setDestinationId(list[list.length - 1]);
                  setCurrentStopIdx(0);
                  setAlertDismissed(false);
                }}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-600"
              >
                {(['pink', 'purple', 'aqua'] as LineId[]).map((id) => (
                  <option key={id} value={id}>
                    {METRO_LINES[id].name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="alert-destination-select"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Target Exit Station
              </label>
              <select
                id="alert-destination-select"
                value={destinationId}
                onChange={(e) => {
                  setDestinationId(e.target.value);
                  setAlertDismissed(false);
                }}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-600"
              >
                {operationalLineStops.map((id) => (
                  <option key={id} value={id}>
                    {STATIONS[id].name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Multilingual Cue Language Selector */}
          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-2">
              Headphone Voice Language
            </span>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
              {(
                [
                  {id: 'en', label: 'English'},
                  {id: 'mr', label: 'मराठी'},
                  {id: 'hi', label: 'हिन्दी'},
                ] as const
              ).map((lang) => (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => setLanguage(lang.id)}
                  aria-pressed={language === lang.id}
                  className={`min-h-[44px] px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    language === lang.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lang.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleToggleMonitor}
              className={`min-h-[48px] px-4 py-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                isMonitoring
                  ? 'bg-slate-900 hover:bg-slate-800 text-white'
                  : 'bg-pink-600 hover:bg-pink-700 text-white'
              }`}
            >
              <Navigation className="w-4 h-4" />
              {isMonitoring ? 'Stop Ride Monitor' : 'Start Ride Monitor'}
            </button>

            <button
              type="button"
              onClick={handleTestCue}
              className="min-h-[48px] px-4 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Volume2 className="w-4 h-4" />
              Test Audio &amp; Haptic
            </button>
          </div>

          {/* Live GPS Telemetry Panel */}
          <div
            data-testid="gps-telemetry-panel"
            className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                <MapPin className="w-3.5 h-3.5 text-pink-600 shrink-0" />
                <span>Live GPS Telemetry</span>
              </div>
              <button
                type="button"
                onClick={handleRefreshGpsFix}
                disabled={isRefreshingFix}
                className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <LocateFixed className="w-3.5 h-3.5 text-pink-600" />
                {isRefreshingFix ? 'Fixing...' : 'Refresh GPS Fix'}
              </button>
            </div>

            <p className="text-slate-600 leading-relaxed">{gpsStatus}</p>

            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/80">
              <div>
                <p className="text-[11px] text-slate-500">Nearest Stop</p>
                <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {formatDistanceLabel(gpsDistanceMeters)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">To Exit</p>
                <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {formatDistanceLabel(gpsDestDistanceMeters)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Accuracy / Speed</p>
                <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {livePosition
                    ? `±${Math.round(livePosition.accuracyMeters)}m${
                        livePosition.speedKmh !== null ? ` · ${livePosition.speedKmh}km/h` : ''
                      }`
                    : '—'}
                </p>
              </div>
            </div>

            {(gpsInCorridor !== null || wakeLockActive) && (
              <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-1">
                {gpsInCorridor !== null && (
                  <span className={gpsInCorridor ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                    {gpsInCorridor ? 'On Active Metro Corridor' : 'Outside 1.2 km Corridor'}
                  </span>
                )}
                {gpsInCorridor !== null && wakeLockActive && <span aria-hidden="true">·</span>}
                {wakeLockActive && <span>Screen kept awake</span>}
              </div>
            )}
          </div>
        </section>

        {/* Right: Live Route Progress, Stop Stepper & Live Route Map */}
        <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <p className="text-xs font-medium text-slate-500">
                Current Position on Route ({safeStopIdx + 1} of {activeRouteStops.length})
              </p>
              <h2 className="text-lg font-bold text-slate-900 mt-0.5">
                {STATIONS[currentStationId]?.name}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setRightView('stops')}
                  className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    rightView === 'stops'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ListOrdered className="w-3.5 h-3.5" />
                  Stop List
                </button>
                <button
                  type="button"
                  onClick={() => setRightView('map')}
                  className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    rightView === 'map'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <MapIcon className="w-3.5 h-3.5" />
                  Live Map
                </button>
              </div>
            </div>
          </div>

          {/* Progress Bar + Simulator Controls */}
          <div className="space-y-3">
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full bg-pink-600 transition-all duration-300"
                style={{width: `${progressPct}%`}}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAdvanceStop}
                disabled={safeStopIdx >= activeRouteStops.length - 1}
                className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <SkipForward className="w-3.5 h-3.5" />
                Advance 1 Stop
              </button>
              <button
                type="button"
                onClick={handleJumpOneStopBefore}
                className="min-h-[40px] px-3.5 py-2 rounded-lg bg-pink-50 hover:bg-pink-100 border border-pink-200 text-xs font-semibold text-pink-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                Simulate 1 Stop Before Arrival
              </button>
            </div>
          </div>

          {rightView === 'map' ? (
            <PuneMetroMap
              route={plannedRoute}
              livePosition={livePosition}
              gpsNearestStationId={gpsNearestId}
              gpsNearestDistanceMeters={gpsDistanceMeters}
              gpsStatusNote={gpsStatus}
              isLocating={isRefreshingFix}
              onRequestGpsFix={handleRefreshGpsFix}
              defaultFilter="route"
              compact
            />
          ) : (
            <div className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto">
              {activeRouteStops.map((id, idx) => {
                const st = STATIONS[id];
                const isCurrent = idx === safeStopIdx;
                const isDest = id === destinationId;
                const isPast = idx < safeStopIdx;
                return (
                  <button
                    key={`${id}-${idx}`}
                    ref={isCurrent ? activeStopRef : undefined}
                    type="button"
                    onClick={() => {
                      setCurrentStopIdx(idx);
                      setAlertDismissed(false);
                    }}
                    className={`w-full text-left flex items-center justify-between gap-3 px-3 py-3 transition-colors ${
                      isCurrent
                        ? 'bg-pink-50/80'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-full text-xs font-mono tabular-nums flex items-center justify-center shrink-0 ${
                          isCurrent
                            ? 'bg-pink-600 text-white font-bold'
                            : isDest
                            ? 'bg-slate-900 text-white font-bold'
                            : isPast
                            ? 'bg-slate-200 text-slate-500'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p
                          className={`text-sm truncate ${
                            isCurrent || isDest
                              ? 'font-semibold text-slate-900'
                              : isPast
                              ? 'text-slate-400'
                              : 'text-slate-700'
                          }`}
                        >
                          {st.name}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {st.marathiName}
                        </p>
                      </div>
                    </div>
                    <div className="text-xs font-medium shrink-0">
                      {isDest ? (
                        <span className="text-pink-700 font-semibold inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Exit Stop
                        </span>
                      ) : isCurrent ? (
                        <span className="text-slate-900 font-semibold">Current</span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
