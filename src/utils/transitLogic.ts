import {
  METRO_LINES,
  STATIONS,
  type LineId,
  type MetroStation,
} from '../data/puneMetroData';

export type VehicleType = '2W' | '4W' | 'Feeder';
export type CueLanguage = 'en' | 'mr' | 'hi';

export interface RouteSegment {
  lineId: LineId;
  lineName: string;
  stationIds: string[];
  stopsCount: number;
}

export interface PlannedRoute {
  origin: MetroStation;
  destination: MetroStation;
  segments: RouteSegment[];
  orderedStationIds: string[];
  skippedStations: MetroStation[];
  totalStops: number;
  estimatedMinutes: number;
  estimatedFareInr: number;
  interchangeStation: MetroStation | null;
  requiresTwoQRTickets: boolean;
  twoQRReason: string | null;
}

export interface ParkingAssessment {
  stationName: string;
  vehicleType: VehicleType;
  status: 'Available' | 'Limited' | 'None' | 'Feeder Chosen';
  headline: string;
  recommendation: string;
  nearestParkAndRideHub: string | null;
}

function sliceLineSegment(lineId: LineId, startId: string, endId: string): string[] {
  const list = METRO_LINES[lineId].stationIds;
  const i1 = list.indexOf(startId);
  const i2 = list.indexOf(endId);
  if (i1 === -1 || i2 === -1) return [];
  if (i1 <= i2) return list.slice(i1, i2 + 1);
  return list.slice(i2, i1 + 1).reverse();
}

function splitOperationalAndSkipped(
  rawIds: string[],
  originId: string,
  destinationId: string
): {operationalIds: string[]; skipped: MetroStation[]} {
  const operationalIds: string[] = [];
  const skipped: MetroStation[] = [];
  for (const id of rawIds) {
    const st = STATIONS[id];
    if (!st) continue;
    const isEndpoint = id === originId || id === destinationId;
    if (st.operationalStatus === 'Skipped / Under Construction' && !isEndpoint) {
      skipped.push(st);
    } else {
      operationalIds.push(id);
    }
  }
  return {operationalIds, skipped};
}

export function planMetroRoute(originId: string, destinationId: string): PlannedRoute {
  const origin = STATIONS[originId];
  const destination = STATIONS[destinationId];
  if (!origin || !destination) {
    throw new Error('Unknown origin or destination station ID');
  }

  if (origin.id === destination.id) {
    const primaryLine = origin.lines[0];
    return {
      origin,
      destination,
      segments: [
        {
          lineId: primaryLine,
          lineName: METRO_LINES[primaryLine].name,
          stationIds: [origin.id],
          stopsCount: 0,
        },
      ],
      orderedStationIds: [origin.id],
      skippedStations: [],
      totalStops: 0,
      estimatedMinutes: 0,
      estimatedFareInr: 10,
      interchangeStation: null,
      requiresTwoQRTickets: false,
      twoQRReason: null,
    };
  }

  // Check if both stations share a common line
  const sharedLine = origin.lines.find((l) => destination.lines.includes(l));
  if (sharedLine) {
    const rawIds = sliceLineSegment(sharedLine, origin.id, destination.id);
    const {operationalIds, skipped} = splitOperationalAndSkipped(
      rawIds,
      origin.id,
      destination.id
    );
    const totalStops = Math.max(0, operationalIds.length - 1);
    return {
      origin,
      destination,
      segments: [
        {
          lineId: sharedLine,
          lineName: METRO_LINES[sharedLine].name,
          stationIds: operationalIds,
          stopsCount: totalStops,
        },
      ],
      orderedStationIds: operationalIds,
      skippedStations: skipped,
      totalStops,
      estimatedMinutes: totalStops * 2 + 2,
      estimatedFareInr: calculateFareInr(totalStops, false),
      interchangeStation: null,
      requiresTwoQRTickets: false,
      twoQRReason: null,
    };
  }

  // Cross-line route via District Court (Interchange)
  const originLine = origin.lines[0];
  const destLine = destination.lines[0];
  const interchangeId = 'district-court';
  const interchange = STATIONS[interchangeId];

  const rawLeg1 = sliceLineSegment(originLine, origin.id, interchangeId);
  const rawLeg2 = sliceLineSegment(destLine, interchangeId, destination.id);

  const leg1Split = splitOperationalAndSkipped(rawLeg1, origin.id, interchangeId);
  const leg2Split = splitOperationalAndSkipped(rawLeg2, interchangeId, destination.id);

  const leg1Stops = Math.max(0, leg1Split.operationalIds.length - 1);
  const leg2Stops = Math.max(0, leg2Split.operationalIds.length - 1);
  const totalStops = leg1Stops + leg2Stops;

  const combinedIds = [
    ...leg1Split.operationalIds,
    ...leg2Split.operationalIds.slice(1),
  ];
  const skippedStations = [...leg1Split.skipped, ...leg2Split.skipped];

  // District Court Two-QR rule applies whenever switching between Pink Line (PMRDA)
  // and MahaMetro lines (Purple or Aqua)
  const crossesPinkOperator =
    (originLine === 'pink' && destLine !== 'pink') ||
    (destLine === 'pink' && originLine !== 'pink');

  return {
    origin,
    destination,
    segments: [
      {
        lineId: originLine,
        lineName: METRO_LINES[originLine].name,
        stationIds: leg1Split.operationalIds,
        stopsCount: leg1Stops,
      },
      {
        lineId: destLine,
        lineName: METRO_LINES[destLine].name,
        stationIds: leg2Split.operationalIds,
        stopsCount: leg2Stops,
      },
    ],
    orderedStationIds: combinedIds,
    skippedStations,
    totalStops,
    estimatedMinutes: totalStops * 2 + 6, // +6 min interchange walk & gate re-entry
    estimatedFareInr: calculateFareInr(totalStops, crossesPinkOperator),
    interchangeStation: interchange,
    requiresTwoQRTickets: crossesPinkOperator,
    twoQRReason: crossesPinkOperator
      ? 'District Court interchange connects PMRDA Pink Line with MahaMetro Purple/Aqua lines. Two separate QR tickets are required: exit the first operator AFC gates and scan a second QR ticket for the connecting line.'
      : null,
  };
}

export function calculateFareInr(stops: number, twoSeparateTickets: boolean): number {
  const singleLegFare = (s: number) => {
    if (s <= 2) return 10;
    if (s <= 5) return 15;
    if (s <= 9) return 20;
    if (s <= 14) return 25;
    return 30;
  };
  if (!twoSeparateTickets) {
    return singleLegFare(stops);
  }
  const half = Math.ceil(stops / 2);
  return singleLegFare(half) + singleLegFare(stops - half);
}

export function findNearestParkAndRideHub(stationId: string): string | null {
  const station = STATIONS[stationId];
  if (!station) return null;
  if (station.parking4W === 'Available' && station.operationalStatus === 'Operational') {
    return null;
  }

  const lineId = station.lines[0];
  const lineStations = METRO_LINES[lineId].stationIds.filter(
    (id) => STATIONS[id].operationalStatus === 'Operational'
  );
  const idx = lineStations.indexOf(stationId);
  const originIndex = idx === -1 ? METRO_LINES[lineId].stationIds.indexOf(stationId) : idx;

  let bestName: string | null = null;
  let bestDist = Infinity;
  lineStations.forEach((id, i) => {
    const candidate = STATIONS[id];
    if (candidate.parking4W === 'Available') {
      const d = Math.abs(i - originIndex);
      if (d < bestDist) {
        bestDist = d;
        bestName = `${candidate.name} (${d} ${d === 1 ? 'stop' : 'stops'} away)`;
      }
    }
  });
  return bestName;
}

export function assessOriginParking(stationId: string, vehicleType: VehicleType): ParkingAssessment {
  const station = STATIONS[stationId];
  if (!station) {
    throw new Error('Unknown station ID');
  }

  if (vehicleType === 'Feeder') {
    return {
      stationName: station.name,
      vehicleType,
      status: 'Feeder Chosen',
      headline: `Feeder / Drop-off selected for ${station.name}`,
      recommendation: station.feederRecommendation,
      nearestParkAndRideHub: null,
    };
  }

  const level = vehicleType === '2W' ? station.parking2W : station.parking4W;
  const hub = vehicleType === '4W' ? findNearestParkAndRideHub(station.id) : null;

  if (level === 'Available') {
    return {
      stationName: station.name,
      vehicleType,
      status: 'Available',
      headline: `${vehicleType} parking available at ${station.name}`,
      recommendation: station.parkingNote,
      nearestParkAndRideHub: null,
    };
  }

  if (level === 'Limited') {
    return {
      stationName: station.name,
      vehicleType,
      status: 'Limited',
      headline: `Tight ${vehicleType} slots at ${station.name}`,
      recommendation: `${station.parkingNote} ${station.feederRecommendation}`,
      nearestParkAndRideHub: hub,
    };
  }

  return {
    stationName: station.name,
    vehicleType,
    status: 'None',
    headline: `No ${vehicleType} metro parking at ${station.name}`,
    recommendation: `${station.parkingNote} Recommended alternative: ${station.feederRecommendation}`,
    nearestParkAndRideHub: hub,
  };
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function findClosestStationInIds(
  lat: number,
  lng: number,
  stationIds: string[],
  includeSkipped = false
): {station: MetroStation; distanceMeters: number} | null {
  const candidates = stationIds
    .map((id) => STATIONS[id])
    .filter(
      (st): st is MetroStation =>
        Boolean(st) && (includeSkipped || st.operationalStatus === 'Operational')
    );

  if (candidates.length === 0) return null;

  let closest = candidates[0];
  let minDistance = haversineDistanceMeters(lat, lng, closest.lat, closest.lng);

  for (let i = 1; i < candidates.length; i++) {
    const candidate = candidates[i];
    const dist = haversineDistanceMeters(lat, lng, candidate.lat, candidate.lng);
    if (dist < minDistance) {
      minDistance = dist;
      closest = candidate;
    }
  }

  return {station: closest, distanceMeters: minDistance};
}

export function findClosestStationOnLine(
  lat: number,
  lng: number,
  lineId: LineId
): {station: MetroStation; distanceMeters: number} {
  const result = findClosestStationInIds(lat, lng, METRO_LINES[lineId].stationIds, false);
  if (!result) {
    throw new Error(`No operational stations found on line ${lineId}`);
  }
  return result;
}

export interface GpsRouteMatchInput {
  lat: number;
  lng: number;
  orderedStationIds: string[];
  currentStopIdx: number;
  destinationId: string;
  corridorRadiusMeters?: number;
}

export interface GpsRouteMatchResult {
  nearestStation: MetroStation;
  nearestIdx: number;
  resolvedStopIdx: number;
  distanceToNearestMeters: number;
  distanceToNextStopMeters: number | null;
  distanceToDestinationMeters: number | null;
  inCorridor: boolean;
  heldPreviousStopForStability: boolean;
}

export function evaluateGpsRouteMatch({
  lat,
  lng,
  orderedStationIds,
  currentStopIdx,
  destinationId,
  corridorRadiusMeters = 1200,
}: GpsRouteMatchInput): GpsRouteMatchResult | null {
  if (orderedStationIds.length === 0) return null;

  const closest = findClosestStationInIds(lat, lng, orderedStationIds, true);
  if (!closest) return null;

  const nearestIdx = orderedStationIds.indexOf(closest.station.id);
  const safeCurIdx = Math.max(0, Math.min(currentStopIdx, orderedStationIds.length - 1));
  const currentStation = STATIONS[orderedStationIds[safeCurIdx]];
  const distToCurrent = currentStation
    ? haversineDistanceMeters(lat, lng, currentStation.lat, currentStation.lng)
    : Infinity;

  // Hysteresis: avoid jittering 1 stop backwards unless GPS is decisively (>200m) closer
  let resolvedStopIdx = nearestIdx;
  let heldPreviousStopForStability = false;
  if (
    nearestIdx === safeCurIdx - 1 &&
    distToCurrent - closest.distanceMeters < 200
  ) {
    resolvedStopIdx = safeCurIdx;
    heldPreviousStopForStability = true;
  }

  const nextStation =
    resolvedStopIdx + 1 < orderedStationIds.length
      ? STATIONS[orderedStationIds[resolvedStopIdx + 1]]
      : null;
  const distanceToNextStopMeters = nextStation
    ? haversineDistanceMeters(lat, lng, nextStation.lat, nextStation.lng)
    : null;

  const destStation = STATIONS[destinationId];
  const distanceToDestinationMeters = destStation
    ? haversineDistanceMeters(lat, lng, destStation.lat, destStation.lng)
    : null;

  return {
    nearestStation: closest.station,
    nearestIdx,
    resolvedStopIdx,
    distanceToNearestMeters: closest.distanceMeters,
    distanceToNextStopMeters,
    distanceToDestinationMeters,
    inCorridor: closest.distanceMeters <= corridorRadiusMeters,
    heldPreviousStopForStability,
  };
}

export function formatDistanceLabel(meters: number | null): string {
  if (meters === null || !Number.isFinite(meters)) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export interface PreArrivalEvaluation {
  shouldAlert: boolean;
  isAtDestination: boolean;
  stopsRemaining: number;
  previousStopName: string | null;
}

export function evaluatePreArrival(
  orderedStationIds: string[],
  currentStationId: string,
  destinationId: string
): PreArrivalEvaluation {
  const curIdx = orderedStationIds.indexOf(currentStationId);
  const destIdx = orderedStationIds.indexOf(destinationId);

  if (curIdx === -1 || destIdx === -1) {
    return {
      shouldAlert: false,
      isAtDestination: false,
      stopsRemaining: -1,
      previousStopName: null,
    };
  }

  const remaining = destIdx - curIdx;
  if (remaining === 1) {
    return {
      shouldAlert: true,
      isAtDestination: false,
      stopsRemaining: 1,
      previousStopName: STATIONS[currentStationId]?.name ?? null,
    };
  }

  if (remaining === 0) {
    return {
      shouldAlert: true,
      isAtDestination: true,
      stopsRemaining: 0,
      previousStopName:
        curIdx > 0 ? STATIONS[orderedStationIds[curIdx - 1]]?.name ?? null : null,
    };
  }

  return {
    shouldAlert: false,
    isAtDestination: false,
    stopsRemaining: remaining,
    previousStopName: null,
  };
}

export function buildSpokenCueText(
  destination: MetroStation,
  language: CueLanguage,
  isAtDestination: boolean
): string {
  if (language === 'mr') {
    return isAtDestination
      ? `पुढील स्टेशन ${destination.marathiName} आले आहे. कृपया बाहेर पडण्याची तयारी करा. ${destination.exitGateHint}`
      : `सावधान! पुढचा थांबा ${destination.marathiName} आहे. एका स्टेशननंतर उतरण्याची तयारी करा.`;
  }
  if (language === 'hi') {
    return isAtDestination
      ? `आपका गंतव्य स्टेशन ${destination.hindiName} आ गया है। कृपया उतरने के लिए तैयार रहें।`
      : `ध्यान दें! अगला स्टेशन ${destination.hindiName} है। एक स्टॉप बाद उतरने के लिए तैयार हो जाएं।`;
  }
  return isAtDestination
    ? `Arriving at ${destination.name}. Prepare to exit now. ${destination.exitGateHint}`
    : `Heads up! Next stop is ${destination.name}. One stop before arrival, move toward the exit doors.`;
}
