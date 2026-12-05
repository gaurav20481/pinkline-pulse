import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessOriginParking,
  buildSpokenCueText,
  evaluateGpsRouteMatch,
  evaluatePreArrival,
  findClosestStationInIds,
  formatDistanceLabel,
  haversineDistanceMeters,
  planMetroRoute,
} from './transitLogic';
import {METRO_LINES, PINK_LINE_SKIPPED_NAMES, STATIONS} from '../data/puneMetroData';

test('Pink Line December 2026 has 19 Operational stations and exactly 4 Skipped stations', () => {
  const pinkStations = METRO_LINES.pink.stationIds.map((id) => STATIONS[id]);
  const operational = pinkStations.filter((s) => s.operationalStatus === 'Operational');
  const skipped = pinkStations.filter((s) => s.operationalStatus === 'Skipped / Under Construction');

  assert.equal(operational.length, 19);
  assert.equal(skipped.length, 4);
  assert.deepEqual(
    skipped.map((s) => s.name),
    [...PINK_LINE_SKIPPED_NAMES]
  );
});

test('same-line trip has zero transfers and does not require two QR tickets', () => {
  const route = planMetroRoute('vanaz', 'ramwadi');
  assert.equal(route.segments.length, 1);
  assert.equal(route.interchangeStation, null);
  assert.equal(route.requiresTwoQRTickets, false);
  assert.equal(route.totalStops, 15);
  assert.equal(route.estimatedFareInr, 30);
});

test('Pink Line to Purple Line via District Court flags Two-QR interchange rule and skips 4 stops', () => {
  const route = planMetroRoute('hinjewadi-phase-1', 'swargate');
  assert.equal(route.segments.length, 2);
  assert.equal(route.interchangeStation?.id, 'district-court');
  assert.equal(route.requiresTwoQRTickets, true);
  assert.ok(route.twoQRReason?.toLowerCase().includes('two separate qr tickets'));
  assert.equal(route.orderedStationIds[0], 'hinjewadi-phase-1');
  assert.equal(route.orderedStationIds[route.orderedStationIds.length - 1], 'swargate');
  assert.equal(route.skippedStations.length, 4);
});

test('Purple Line to Aqua Line via District Court does NOT require two QR tickets', () => {
  const route = planMetroRoute('pcmc', 'ramwadi');
  assert.equal(route.interchangeStation?.id, 'district-court');
  assert.equal(route.requiresTwoQRTickets, false);
  assert.equal(route.twoQRReason, null);
});

test('4W parking assistant recommends Mahalunge Sports Complex hub when boarding at Hinjawadi Phase-I', () => {
  const assessment = assessOriginParking('hinjewadi-phase-1', '4W');
  assert.equal(assessment.status, 'None');
  assert.ok(
    assessment.nearestParkAndRideHub?.includes(
      'Shree Shiv Chhatrapati Sports Complex Mahalunge'
    )
  );
});

test('2W parking assistant confirms availability at PCMC', () => {
  const assessment = assessOriginParking('pcmc', '2W');
  assert.equal(assessment.status, 'Available');
  assert.equal(assessment.nearestParkAndRideHub, null);
});

test('evaluatePreArrival triggers 1 stop before District Court skipping Shivaji Nagar (Pink Line)', () => {
  const route = planMetroRoute('mahalunge-sports-complex', 'district-court');
  const ordered = route.orderedStationIds;
  // Last operational stop before District Court (Interchange) is Agriculture College
  const oneStopBefore = ordered[ordered.length - 2];
  assert.equal(oneStopBefore, 'agriculture-college');

  const twoStopsBefore = ordered[ordered.length - 3];
  const early = evaluatePreArrival(ordered, twoStopsBefore, 'district-court');
  assert.equal(early.shouldAlert, false);
  assert.equal(early.stopsRemaining, 2);

  const preArrival = evaluatePreArrival(ordered, oneStopBefore, 'district-court');
  assert.equal(preArrival.shouldAlert, true);
  assert.equal(preArrival.isAtDestination, false);
  assert.equal(preArrival.stopsRemaining, 1);

  const arrived = evaluatePreArrival(ordered, 'district-court', 'district-court');
  assert.equal(arrived.shouldAlert, true);
  assert.equal(arrived.isAtDestination, true);
});

test('haversineDistanceMeters calculates accurate distance between adjacent stations', () => {
  const dist = haversineDistanceMeters(
    STATIONS['shivajinagar'].lat,
    STATIONS['shivajinagar'].lng,
    STATIONS['district-court'].lat,
    STATIONS['district-court'].lng
  );
  assert.ok(dist > 600 && dist < 1400, `Expected ~950m, got ${dist}m`);
});

test('buildSpokenCueText produces localized Marathi, Hindi, and English cues', () => {
  const dest = STATIONS['district-court'];
  assert.ok(buildSpokenCueText(dest, 'mr', false).includes(dest.marathiName));
  assert.ok(buildSpokenCueText(dest, 'hi', false).includes(dest.hindiName));
  assert.ok(buildSpokenCueText(dest, 'en', false).includes('One stop before arrival'));
});

test('evaluateGpsRouteMatch tracks cross-line stops, corridor proximity, and anti-jitter hysteresis', () => {
  const route = planMetroRoute('hinjewadi-phase-1', 'swargate');
  const mandai = STATIONS['mandai'];

  // Rider is near Mandai (Purple Line second leg of a Pink->Purple trip)
  const onPurpleLeg = evaluateGpsRouteMatch({
    lat: mandai.lat,
    lng: mandai.lng,
    orderedStationIds: route.orderedStationIds,
    currentStopIdx: 0,
    destinationId: 'swargate',
  });
  assert.ok(onPurpleLeg);
  assert.equal(onPurpleLeg.nearestStation.id, 'mandai');
  assert.equal(onPurpleLeg.inCorridor, true);
  assert.ok(
    onPurpleLeg.distanceToDestinationMeters !== null &&
      onPurpleLeg.distanceToDestinationMeters > 800 &&
      onPurpleLeg.distanceToDestinationMeters < 1800
  );

  // Far away coordinate (outside Pune metro corridor) marks inCorridor = false
  const farAway = evaluateGpsRouteMatch({
    lat: 19.076,
    lng: 72.8777,
    orderedStationIds: route.orderedStationIds,
    currentStopIdx: 2,
    destinationId: 'swargate',
  });
  assert.ok(farAway);
  assert.equal(farAway.inCorridor, false);

  // Anti-jitter: midpoint slightly closer (<200m diff) to previous stop holds current index
  const curIdx = route.orderedStationIds.indexOf('kasba-peth');
  const prevStop = STATIONS[route.orderedStationIds[curIdx - 1]];
  const curStop = STATIONS[route.orderedStationIds[curIdx]];
  const jitterLat = curStop.lat * 0.48 + prevStop.lat * 0.52;
  const jitterLng = curStop.lng * 0.48 + prevStop.lng * 0.52;

  const held = evaluateGpsRouteMatch({
    lat: jitterLat,
    lng: jitterLng,
    orderedStationIds: route.orderedStationIds,
    currentStopIdx: curIdx,
    destinationId: 'swargate',
  });
  assert.ok(held);
  assert.equal(held.resolvedStopIdx, curIdx);
  assert.equal(held.heldPreviousStopForStability, true);
});

test('findClosestStationInIds and formatDistanceLabel handle station sets and distances cleanly', () => {
  const match = findClosestStationInIds(
    STATIONS['district-court'].lat,
    STATIONS['district-court'].lng,
    ['maan', 'district-court', 'ramwadi']
  );
  assert.ok(match);
  assert.equal(match.station.id, 'district-court');
  assert.equal(match.distanceMeters, 0);
  assert.equal(formatDistanceLabel(420), '420 m');
  assert.equal(formatDistanceLabel(2450), '2.5 km');
  assert.equal(formatDistanceLabel(null), '—');
});
