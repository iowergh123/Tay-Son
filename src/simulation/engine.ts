import type {
  CampaignEvent,
  CampaignScenario,
  DerivedRouteSnapshot,
  DerivedTacticalObjectSnapshot,
  DerivedUnitSnapshot,
  GeoCoord,
  SimulationSnapshot,
  UnitDefinition,
  UnitState,
  UnitTimelineSegment,
} from './types';
import { interpolatePolyline } from './geo';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function getActiveEvent(scenario: CampaignScenario, clockTime: number): CampaignEvent {
  const t = clamp(clockTime, 0, scenario.duration);
  const events = scenario.events;
  for (let i = 0; i < events.length; i++) {
    const evt = events[i];
    if (t >= evt.start_time && (t < evt.end_time || i === events.length - 1)) {
      return evt;
    }
  }
  return events[events.length - 1];
}

/**
 * Returns the representative simulation clock target when stepping to event[index]
 * so marching columns smoothly complete their advance across that event's route.
 */
export function getEventStepTargetTime(scenario: CampaignScenario, eventIndex: number): number {
  const events = scenario.events;
  if (events.length === 0) return 0;
  const idx = Math.max(0, Math.min(events.length - 1, eventIndex));
  if (idx === 0) return events[0].start_time;
  if (idx === events.length - 1) return scenario.duration;
  return clamp(events[idx].end_time - 0.5, events[idx].start_time, events[idx].end_time);
}

function findUnitSegment(unit: UnitDefinition, clockTime: number): UnitTimelineSegment {
  const segs = unit.segments;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (clockTime >= s.state_start_time && (clockTime < s.state_end_time || i === segs.length - 1)) {
      return s;
    }
  }
  return segs[segs.length - 1];
}

/**
 * Deterministic unit evaluation:
 * - Only MOVE units with valid route + destination interpolate along route waypoints.
 * - On arrival (clockTime >= state_end_time or progress === 1), unit stops at destination
 *   and transitions to arrival_next_state (or DEPLOY/HOLD).
 * - HOLD, DEPLOY, FIGHT, CAPTURED, and OBJECTIVE_SECURED units never drift or animate along routes.
 */
export function deriveUnitSnapshot(
  unit: UnitDefinition,
  scenario: CampaignScenario,
  clockTime: number
): DerivedUnitSnapshot {
  const seg = findUnitSegment(unit, clockTime);
  const routeMap = new Map(scenario.routes.map((r) => [r.route_id, r]));
  const eventMap = new Map(scenario.events.map((e) => [e.event_id, e]));

  let currentPosition: GeoCoord = { ...seg.anchor_coord };
  let effectiveState: UnitState = seg.state;
  let progress = 0;
  let headingDeg = 0;

  if (seg.state === 'MOVE' && seg.route_id && seg.destination) {
    const route = routeMap.get(seg.route_id);
    if (route && route.waypoints.length >= 2) {
      const span = Math.max(0.0001, seg.state_end_time - seg.state_start_time);
      progress = clamp((clockTime - seg.state_start_time) / span, 0, 1);

      if (progress >= 1) {
        currentPosition = { ...seg.destination };
        const last = interpolatePolyline(route.waypoints, 1);
        headingDeg = last.headingDeg;
        if (seg.arrival_next_state) {
          effectiveState = seg.arrival_next_state;
        }
      } else {
        const interp = interpolatePolyline(route.waypoints, progress);
        currentPosition = interp.coord;
        headingDeg = interp.headingDeg;
      }
    }
  } else {
    // Stationary states: HOLD, DEPLOY, FIGHT, CAPTURED, OBJECTIVE_SECURED never drift.
    currentPosition = { ...seg.anchor_coord };
    progress = seg.state === 'OBJECTIVE_SECURED' || seg.state === 'CAPTURED' ? 1 : 0;
  }

  const seenEvents = new Set<string>();
  const eventHistory: DerivedUnitSnapshot['event_history'] = [];
  for (const s of unit.segments) {
    if (s.state_start_time <= clockTime && !seenEvents.has(s.event_id)) {
      seenEvents.add(s.event_id);
      const evt = eventMap.get(s.event_id);
      if (evt) {
        eventHistory.push({
          event_id: evt.event_id,
          sequence_index: evt.sequence_index,
          title: evt.title,
          time_label: evt.time_label,
          state: s.segment_id === seg.segment_id ? effectiveState : s.state,
          action_summary: s.action_summary,
        });
      }
    }
  }

  return {
    unit_id: unit.unit_id,
    unit_name: unit.unit_name,
    short_code: unit.short_code,
    faction: unit.faction,
    commander: unit.commander,
    role: unit.role,
    current_position: currentPosition,
    destination: seg.destination ? { ...seg.destination } : null,
    route_id: seg.route_id,
    state: effectiveState,
    state_start_time: seg.state_start_time,
    state_end_time: seg.state_end_time,
    event_id: seg.event_id,
    progress,
    heading_deg: headingDeg,
    objective_location_id: seg.objective_location_id,
    action_summary: seg.action_summary,
    certainty: seg.certainty,
    event_history: eventHistory,
  };
}

export function deriveSimulationSnapshot(
  scenario: CampaignScenario,
  rawClockTime: number
): SimulationSnapshot {
  const clockTime = clamp(rawClockTime, 0, scenario.duration);
  const activeEvent = getActiveEvent(scenario, clockTime);

  const units = scenario.units.map((u) => deriveUnitSnapshot(u, scenario, clockTime));
  const unitByRouteId = new Map<string, DerivedUnitSnapshot>();
  for (const u of units) {
    if (u.route_id) {
      unitByRouteId.set(u.route_id, u);
    }
  }

  const routes: DerivedRouteSnapshot[] = scenario.routes.map((route) => {
    if (clockTime < route.active_start_time) {
      return { route, visibility: 'future', completed_progress: 0 };
    }
    if (clockTime >= route.active_end_time) {
      return { route, visibility: 'completed', completed_progress: 1 };
    }
    const activeOwner = unitByRouteId.get(route.route_id);
    const span = Math.max(0.0001, route.active_end_time - route.active_start_time);
    const completedProgress =
      activeOwner && activeOwner.state === 'MOVE'
        ? activeOwner.progress
        : clamp((clockTime - route.active_start_time) / span, 0, 1);
    return {
      route,
      visibility: 'active',
      completed_progress: completedProgress,
    };
  });

  const liberationEvent = scenario.events[scenario.events.length - 1];
  const thangLongLiberated = clockTime >= liberationEvent.start_time + 2;

  const tacticalObjects: DerivedTacticalObjectSnapshot[] = scenario.tactical_objects.map((obj) => {
    if (obj.category === 'citadel') {
      return {
        object: obj,
        status: thangLongLiberated ? 'secured' : 'intact',
      };
    }
    if (obj.sever_time !== undefined && clockTime >= obj.sever_time) {
      return { object: obj, status: 'severed' };
    }
    if (obj.capture_time !== undefined && clockTime >= obj.capture_time) {
      return { object: obj, status: 'captured' };
    }
    return { object: obj, status: 'intact' };
  });

  return {
    clock_time: clockTime,
    active_event: activeEvent,
    thang_long_status: thangLongLiberated ? 'tay_son_liberated' : 'qing_occupied',
    units,
    routes,
    tactical_objects: tacticalObjects,
  };
}
