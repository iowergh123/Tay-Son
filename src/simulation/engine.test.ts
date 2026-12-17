import test from 'node:test';
import assert from 'node:assert/strict';
import { QUANG_TRUNG_SCENARIO, COORDS } from '../data/campaignScenario';
import { deriveSimulationSnapshot, getEventStepTargetTime } from './engine';
import { haversineDistanceKm, projectCoord } from './geo';
import { validateScenario } from './validator';
import type { CampaignScenario } from './types';

test('scenario passes validation with zero errors', () => {
  const issues = validateScenario(QUANG_TRUNG_SCENARIO);
  const errors = issues.filter((i) => i.severity === 'error');
  assert.deepEqual(errors, []);
});

test('geographic projection preserves credible relative positions and ~541 km Phu Xuan to Thang Long distance', () => {
  const distKm = haversineDistanceKm(COORDS.phu_xuan, COORDS.thang_long);
  assert.ok(distKm > 530 && distKm < 555, `Expected ~541 km, got ${distKm.toFixed(1)}`);

  const px = projectCoord(COORDS.phu_xuan);
  const na = projectCoord(COORDS.nghe_an);
  const td = projectCoord(COORDS.tam_diep);
  const tl = projectCoord(COORDS.thang_long);

  // Northward progression: y decreases monotonically as latitude increases
  assert.ok(tl.y < td.y && td.y < na.y && na.y < px.y, 'Locations must order South-to-North');
  // Phu Xuan (107.6E) is east of Thang Long (105.84E)
  assert.ok(px.x > tl.x, 'Phu Xuan must lie east of Thang Long');
});

test('HOLD unit remains strictly stationary across playback timestamps', () => {
  const snapshots = [0, 5, 15, 25, 35, 45, 55, 65, 75, 85, 95].map((t) =>
    deriveSimulationSnapshot(QUANG_TRUNG_SCENARIO, t)
  );
  const positions = snapshots.map((snap) => {
    const qhq = snap.units.find((u) => u.unit_id === 'qing_hq_sun');
    assert.ok(qhq);
    assert.equal(qhq.state, 'HOLD');
    return qhq.current_position;
  });

  for (const pos of positions) {
    assert.equal(pos.lat, COORDS.thang_long.lat);
    assert.equal(pos.lng, COORDS.thang_long.lng);
  }
});

test('MOVE unit follows assigned route and stops cleanly at destination on arrival', () => {
  const midSnap = deriveSimulationSnapshot(QUANG_TRUNG_SCENARIO, 15);
  const qtMid = midSnap.units.find((u) => u.unit_id === 'tay_son_main');
  assert.ok(qtMid);
  assert.equal(qtMid.state, 'MOVE');
  assert.equal(qtMid.route_id, 'route_px_na');
  assert.ok(qtMid.progress > 0.45 && qtMid.progress < 0.55);
  assert.ok(qtMid.current_position.lat > COORDS.phu_xuan.lat);
  assert.ok(qtMid.current_position.lat < COORDS.nghe_an.lat);

  // At t=20, arrives at Nghe An and transitions to DEPLOY
  const arrivalSnap = deriveSimulationSnapshot(QUANG_TRUNG_SCENARIO, 20);
  const qtArrival = arrivalSnap.units.find((u) => u.unit_id === 'tay_son_main');
  assert.ok(qtArrival);
  assert.equal(qtArrival.state, 'DEPLOY');
  assert.equal(qtArrival.current_position.lat, COORDS.nghe_an.lat);
  assert.equal(qtArrival.current_position.lng, COORDS.nghe_an.lng);
});

test('deterministic seeking and replaying yields identical snapshots', () => {
  const s1 = deriveSimulationSnapshot(QUANG_TRUNG_SCENARIO, 84.5);
  const s2 = deriveSimulationSnapshot(QUANG_TRUNG_SCENARIO, 115);
  const s3 = deriveSimulationSnapshot(QUANG_TRUNG_SCENARIO, 84.5);

  assert.notDeepEqual(s1.active_event.event_id, s2.active_event.event_id);
  assert.deepEqual(s1, s3);
});

test('Thang Long landmark transitions to liberated at final liberation event', () => {
  const beforeSnap = deriveSimulationSnapshot(QUANG_TRUNG_SCENARIO, 95);
  assert.equal(beforeSnap.thang_long_status, 'qing_occupied');

  const finalSnap = deriveSimulationSnapshot(QUANG_TRUNG_SCENARIO, 120);
  assert.equal(finalSnap.thang_long_status, 'tay_son_liberated');
  const qtFinal = finalSnap.units.find((u) => u.unit_id === 'tay_son_main');
  assert.ok(qtFinal);
  assert.equal(qtFinal.state, 'OBJECTIVE_SECURED');
});

test('validator flags missing destination, invalid route reference, and overlapping time ranges', () => {
  const broken: CampaignScenario = structuredClone(QUANG_TRUNG_SCENARIO);
  broken.units[0].segments[1].destination = null;
  broken.units[0].segments[1].route_id = 'nonexistent_route';
  broken.units[0].segments[2].state_start_time = 15; // overlaps segment[1] end at 20

  const issues = validateScenario(broken);
  const codes = new Set(issues.map((i) => i.code));
  assert.ok(codes.has('MISSING_DESTINATION'));
  assert.ok(codes.has('INVALID_ROUTE_REF'));
  assert.ok(codes.has('OVERLAPPING_TIME_RANGE'));
});

test('getEventStepTargetTime maps every step cleanly inside its event and advances final liberation to duration', () => {
  const evts = QUANG_TRUNG_SCENARIO.events;
  assert.equal(getEventStepTargetTime(QUANG_TRUNG_SCENARIO, 0), 0);
  assert.equal(getEventStepTargetTime(QUANG_TRUNG_SCENARIO, evts.length - 1), QUANG_TRUNG_SCENARIO.duration);

  for (let i = 0; i < evts.length; i++) {
    const target = getEventStepTargetTime(QUANG_TRUNG_SCENARIO, i);
    const snap = deriveSimulationSnapshot(QUANG_TRUNG_SCENARIO, target);
    assert.equal(snap.active_event.event_id, evts[i].event_id);
  }
});
