import type { GeoCoord, ProjectedPoint } from './types';

/**
 * Single consistent Coordinate Reference System (CRS) for the entire 1789 simulation.
 * Cosine-corrected equirectangular projection anchored near Northern-Central Vietnam (refLat = 18.80°N),
 * using 1 km = 2.0 SVG world units so aspect ratio, compass bearings, and distances remain
 * distortion-free across Campaign Overview and Tactical View.
 */
export const CRS_ORIGIN_LAT = 21.35;
export const CRS_ORIGIN_LNG = 104.50;
export const CRS_REF_LAT_DEG = 18.80;
export const KM_PER_DEG_LAT = 111.132;
export const KM_PER_DEG_LNG = 111.320 * Math.cos((CRS_REF_LAT_DEG * Math.PI) / 180);
export const WORLD_UNITS_PER_KM = 2.0;

export function projectCoord(coord: GeoCoord): ProjectedPoint {
  const xKm = (coord.lng - CRS_ORIGIN_LNG) * KM_PER_DEG_LNG;
  const yKm = (CRS_ORIGIN_LAT - coord.lat) * KM_PER_DEG_LAT;
  return {
    x: xKm * WORLD_UNITS_PER_KM,
    y: yKm * WORLD_UNITS_PER_KM,
  };
}

export function unprojectPoint(pt: ProjectedPoint): GeoCoord {
  const xKm = pt.x / WORLD_UNITS_PER_KM;
  const yKm = pt.y / WORLD_UNITS_PER_KM;
  return {
    lat: CRS_ORIGIN_LAT - yKm / KM_PER_DEG_LAT,
    lng: CRS_ORIGIN_LNG + xKm / KM_PER_DEG_LNG,
  };
}

export function haversineDistanceKm(a: GeoCoord, b: GeoCoord): number {
  const R = 6371.0;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function polylineDistanceKm(waypoints: GeoCoord[]): number {
  if (waypoints.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < waypoints.length; i++) {
    total += haversineDistanceKm(waypoints[i - 1], waypoints[i]);
  }
  return total;
}

export function interpolatePolyline(
  waypoints: GeoCoord[],
  rawProgress: number
): { coord: GeoCoord; headingDeg: number } {
  if (waypoints.length === 0) {
    return { coord: { lat: 0, lng: 0 }, headingDeg: 0 };
  }
  if (waypoints.length === 1) {
    return { coord: waypoints[0], headingDeg: 0 };
  }

  const t = Math.max(0, Math.min(1, rawProgress));
  const segLengths: number[] = [];
  let totalLength = 0;

  for (let i = 1; i < waypoints.length; i++) {
    const p1 = projectCoord(waypoints[i - 1]);
    const p2 = projectCoord(waypoints[i]);
    const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    segLengths.push(len);
    totalLength += len;
  }

  if (totalLength === 0) {
    return { coord: waypoints[waypoints.length - 1], headingDeg: 0 };
  }

  const targetDist = t * totalLength;
  let accumulated = 0;

  for (let i = 0; i < segLengths.length; i++) {
    const segLen = segLengths[i];
    if (accumulated + segLen >= targetDist || i === segLengths.length - 1) {
      const localT = segLen > 0 ? Math.max(0, Math.min(1, (targetDist - accumulated) / segLen)) : 1;
      const a = waypoints[i];
      const b = waypoints[i + 1];
      const pa = projectCoord(a);
      const pb = projectCoord(b);
      const headingDeg = (Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180) / Math.PI;
      return {
        coord: {
          lat: a.lat + (b.lat - a.lat) * localT,
          lng: a.lng + (b.lng - a.lng) * localT,
        },
        headingDeg,
      };
    }
    accumulated += segLen;
  }

  return { coord: waypoints[waypoints.length - 1], headingDeg: 0 };
}

/**
 * Splits a projected polyline into completed (0..progress) and upcoming (progress..1) point arrays.
 */
export function splitPolylineAtProgress(
  waypoints: GeoCoord[],
  rawProgress: number
): { completed: ProjectedPoint[]; upcoming: ProjectedPoint[] } {
  const projected = waypoints.map(projectCoord);
  if (projected.length < 2) {
    return { completed: projected, upcoming: [] };
  }
  const t = Math.max(0, Math.min(1, rawProgress));
  if (t <= 0) {
    return { completed: [], upcoming: projected };
  }
  if (t >= 1) {
    return { completed: projected, upcoming: [] };
  }

  const segLengths: number[] = [];
  let total = 0;
  for (let i = 1; i < projected.length; i++) {
    const len = Math.hypot(projected[i].x - projected[i - 1].x, projected[i].y - projected[i - 1].y);
    segLengths.push(len);
    total += len;
  }

  if (total === 0) {
    return { completed: projected, upcoming: [] };
  }

  const target = t * total;
  let acc = 0;
  const completed: ProjectedPoint[] = [projected[0]];
  const upcoming: ProjectedPoint[] = [];

  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i];
    if (acc + len >= target) {
      const localT = len > 0 ? (target - acc) / len : 1;
      const splitPt: ProjectedPoint = {
        x: projected[i].x + (projected[i + 1].x - projected[i].x) * localT,
        y: projected[i].y + (projected[i + 1].y - projected[i].y) * localT,
      };
      completed.push(splitPt);
      upcoming.push(splitPt);
      for (let j = i + 1; j < projected.length; j++) {
        upcoming.push(projected[j]);
      }
      break;
    } else {
      completed.push(projected[i + 1]);
      acc += len;
    }
  }

  return { completed, upcoming };
}

export interface ViewBoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function boundsToViewBox(
  minLat: number,
  maxLat: number,
  minLng: number,
  maxLng: number,
  paddingKm = 15,
  targetAspect = 1.25
): ViewBoxRect {
  const nw = projectCoord({ lat: maxLat, lng: minLng });
  const se = projectCoord({ lat: minLat, lng: maxLng });
  const pad = paddingKm * WORLD_UNITS_PER_KM;

  let x = nw.x - pad;
  let y = nw.y - pad;
  let w = se.x - nw.x + pad * 2;
  let h = se.y - nw.y + pad * 2;

  const currentAspect = w / h;
  if (currentAspect < targetAspect) {
    const nextW = h * targetAspect;
    x -= (nextW - w) / 2;
    w = nextW;
  } else if (currentAspect > targetAspect) {
    const nextH = w / targetAspect;
    y -= (nextH - h) / 2;
    h = nextH;
  }

  return { x, y, w, h };
}

export function pointsToSvgPath(pts: ProjectedPoint[]): string {
  if (pts.length === 0) return '';
  return pts
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(2)},${p.y.toFixed(2)}`)
    .join(' ');
}
