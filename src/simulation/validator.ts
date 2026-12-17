import type { CampaignScenario, UnitState, ValidationIssue } from './types';
import { haversineDistanceKm } from './geo';

const VALID_UNIT_STATES = new Set<UnitState>([
  'HOLD',
  'MOVE',
  'DEPLOY',
  'FIGHT',
  'CAPTURED',
  'OBJECTIVE_SECURED',
]);

function isValidCoord(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function validateScenario(scenario: CampaignScenario): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  const locationIds = new Set<string>();
  for (const loc of scenario.locations) {
    locationIds.add(loc.location_id);
    if (!isValidCoord(loc.coord.lat, loc.coord.lng)) {
      issues.push({
        code: 'INVALID_COORDINATE',
        severity: 'error',
        entity_id: loc.location_id,
        message: `Location "${loc.location_id}" has invalid coordinates.`,
      });
    }
  }

  const unitIds = new Set<string>(scenario.units.map((u) => u.unit_id));
  const routeMap = new Map(scenario.routes.map((r) => [r.route_id, r]));

  for (const route of scenario.routes) {
    if (route.waypoints.length < 2) {
      issues.push({
        code: 'INVALID_ROUTE_GEOMETRY',
        severity: 'error',
        entity_id: route.route_id,
        message: `Route "${route.route_id}" must contain at least 2 waypoints.`,
      });
    }
    if (!unitIds.has(route.owner_unit_id)) {
      issues.push({
        code: 'INVALID_UNIT_REF',
        severity: 'error',
        entity_id: route.route_id,
        message: `Route "${route.route_id}" references unknown unit "${route.owner_unit_id}".`,
      });
    }
    for (const wp of route.waypoints) {
      if (!isValidCoord(wp.lat, wp.lng)) {
        issues.push({
          code: 'INVALID_COORDINATE',
          severity: 'error',
          entity_id: route.route_id,
          message: `Route "${route.route_id}" has invalid waypoint coordinates.`,
        });
      }
    }
  }

  const eventIds = new Set<string>();
  for (const evt of scenario.events) {
    eventIds.add(evt.event_id);
    if (!locationIds.has(evt.primary_location_id)) {
      issues.push({
        code: 'INVALID_LOCATION_REF',
        severity: 'error',
        entity_id: evt.event_id,
        message: `Event "${evt.event_id}" references unknown location "${evt.primary_location_id}".`,
      });
    }
    for (const uid of evt.participating_unit_ids) {
      if (!unitIds.has(uid)) {
        issues.push({
          code: 'INVALID_UNIT_REF',
          severity: 'error',
          entity_id: evt.event_id,
          message: `Event "${evt.event_id}" references unknown unit "${uid}".`,
        });
      }
    }
  }

  for (const obj of scenario.tactical_objects) {
    if (!locationIds.has(obj.location_id)) {
      issues.push({
        code: 'INVALID_LOCATION_REF',
        severity: 'error',
        entity_id: obj.object_id,
        message: `Tactical object "${obj.object_id}" references unknown location "${obj.location_id}".`,
      });
    }
  }

  for (const unit of scenario.units) {
    const sorted = [...unit.segments].sort((a, b) => a.state_start_time - b.state_start_time);

    for (let i = 0; i < sorted.length; i++) {
      const seg = sorted[i];

      if (!VALID_UNIT_STATES.has(seg.state)) {
        issues.push({
          code: 'UNDEFINED_STATE',
          severity: 'error',
          entity_id: `${unit.unit_id}:${seg.segment_id}`,
          message: `Unit "${unit.unit_id}" segment "${seg.segment_id}" uses undefined state "${String(seg.state)}".`,
        });
      }

      if (seg.state_end_time <= seg.state_start_time) {
        issues.push({
          code: 'OVERLAPPING_TIME_RANGE',
          severity: 'error',
          entity_id: `${unit.unit_id}:${seg.segment_id}`,
          message: `Unit "${unit.unit_id}" segment "${seg.segment_id}" has invalid time bounds [${seg.state_start_time}, ${seg.state_end_time}].`,
        });
      }

      if (!locationIds.has(seg.objective_location_id)) {
        issues.push({
          code: 'INVALID_LOCATION_REF',
          severity: 'error',
          entity_id: `${unit.unit_id}:${seg.segment_id}`,
          message: `Unit "${unit.unit_id}" segment "${seg.segment_id}" references unknown objective "${seg.objective_location_id}".`,
        });
      }

      if (seg.state === 'MOVE') {
        if (!seg.destination) {
          issues.push({
            code: 'MISSING_DESTINATION',
            severity: 'error',
            entity_id: `${unit.unit_id}:${seg.segment_id}`,
            message: `MOVE segment "${seg.segment_id}" on unit "${unit.unit_id}" is missing a destination.`,
          });
        }
        if (!seg.route_id || !routeMap.has(seg.route_id)) {
          issues.push({
            code: 'INVALID_ROUTE_REF',
            severity: 'error',
            entity_id: `${unit.unit_id}:${seg.segment_id}`,
            message: `MOVE segment "${seg.segment_id}" on unit "${unit.unit_id}" references missing or invalid route "${seg.route_id}".`,
          });
        } else if (seg.destination) {
          const route = routeMap.get(seg.route_id)!;
          const lastWp = route.waypoints[route.waypoints.length - 1];
          const deltaKm = haversineDistanceKm(lastWp, seg.destination);
          if (deltaKm > 2.5) {
            issues.push({
              code: 'INVALID_ROUTE_GEOMETRY',
              severity: 'warning',
              entity_id: `${unit.unit_id}:${seg.segment_id}`,
              message: `MOVE segment "${seg.segment_id}" destination differs from route "${route.route_id}" endpoint by ${deltaKm.toFixed(1)} km.`,
            });
          }
        }
      } else if (seg.route_id && !routeMap.has(seg.route_id)) {
        issues.push({
          code: 'INVALID_ROUTE_REF',
          severity: 'error',
          entity_id: `${unit.unit_id}:${seg.segment_id}`,
          message: `Segment "${seg.segment_id}" on unit "${unit.unit_id}" references invalid route "${seg.route_id}".`,
        });
      }

      if (i > 0) {
        const prev = sorted[i - 1];
        if (seg.state_start_time < prev.state_end_time) {
          issues.push({
            code: 'OVERLAPPING_TIME_RANGE',
            severity: 'error',
            entity_id: `${unit.unit_id}:${seg.segment_id}`,
            message: `Unit "${unit.unit_id}" segments "${prev.segment_id}" and "${seg.segment_id}" have overlapping time ranges.`,
          });
        } else if (seg.state_start_time > prev.state_end_time) {
          issues.push({
            code: 'TIME_GAP',
            severity: 'warning',
            entity_id: `${unit.unit_id}:${seg.segment_id}`,
            message: `Unit "${unit.unit_id}" has a time gap between ${prev.state_end_time} and ${seg.state_start_time}.`,
          });
        }
      }
    }
  }

  return issues;
}
