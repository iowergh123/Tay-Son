import { projectCoord, WORLD_UNITS_PER_KM, type ViewBoxRect } from '../../simulation/geo';
import type {
  CampaignScenario,
  DerivedTacticalObjectSnapshot,
  DerivedUnitSnapshot,
  GeoCoord,
  LayerVisibility,
  Locale,
  MapScaleMode,
  SimulationSnapshot,
} from '../../simulation/types';
import { UNIT_STATE_META, t } from '../mapStyles';

export interface Projected3DPoint {
  x: number;
  y: number;
  depth: number;
  s: number;
}

export type Project3DFn = (wx: number, wy: number, wz?: number) => Projected3DPoint;
export type TerrainZFn = (wx: number, wy: number) => number;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function seeded(n: number): number {
  const v = Math.sin(n * 127.1 + 31.7) * 43758.5453;
  return v - Math.floor(v);
}

function fillPoly3D(
  ctx: CanvasRenderingContext2D,
  proj: Project3DFn,
  verts: Array<[number, number, number]>,
  fill: string,
  stroke?: string,
  lineWidth = 1
) {
  if (verts.length < 3) return;
  const pts = verts.map(([x, y, z]) => proj(x, y, z));
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function strokePolyline3D(
  ctx: CanvasRenderingContext2D,
  pts: Projected3DPoint[],
  color: string,
  width: number,
  dash: number[] = []
) {
  if (pts.length < 2) return;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash(dash);
  ctx.stroke();
  ctx.restore();
}

interface PrismFaceColors {
  north: string;
  east: string;
  south: string;
  west: string;
  top: string;
  stroke: string;
  topStroke?: string;
}

/**
 * Orbit-safe 3D rectangular prism: projects all 8 corners, renders ONLY front-facing
 * vertical walls (determined directly from projection depth gradients), then draws the
 * top face. Guarantees solid 3D geometry from any 360° camera yaw/pitch.
 */
function drawPrism3D(
  ctx: CanvasRenderingContext2D,
  proj: Project3DFn,
  wx: number,
  wy: number,
  zBottom: number,
  zTop: number,
  hw: number,
  hd: number,
  colors: PrismFaceColors,
  lineWidth = 1.1
): { isFront: [boolean, boolean, boolean, boolean] } {
  const b: Array<[number, number, number]> = [
    [wx - hw, wy - hd, zBottom],
    [wx + hw, wy - hd, zBottom],
    [wx + hw, wy + hd, zBottom],
    [wx - hw, wy + hd, zBottom],
  ];
  const t: Array<[number, number, number]> = [
    [wx - hw, wy - hd, zTop],
    [wx + hw, wy - hd, zTop],
    [wx + hw, wy + hd, zTop],
    [wx - hw, wy + hd, zTop],
  ];

  const dCenter = proj(wx, wy, zBottom).depth;
  const dEast = proj(wx + 1, wy, zBottom).depth - dCenter;
  const dSouth = proj(wx, wy + 1, zBottom).depth - dCenter;

  // 0: North (-Y), 1: East (+X), 2: South (+Y), 3: West (-X)
  const isFront: [boolean, boolean, boolean, boolean] = [
    -dSouth > 1e-5,
    dEast > 1e-5,
    dSouth > 1e-5,
    -dEast > 1e-5,
  ];

  const wallDefs: Array<{
    idx: number;
    verts: Array<[number, number, number]>;
    fill: string;
    depth: number;
  }> = [
    {
      idx: 0,
      verts: [b[0], b[1], t[1], t[0]],
      fill: colors.north,
      depth: proj(wx, wy - hd, (zBottom + zTop) * 0.5).depth,
    },
    {
      idx: 1,
      verts: [b[1], b[2], t[2], t[1]],
      fill: colors.east,
      depth: proj(wx + hw, wy, (zBottom + zTop) * 0.5).depth,
    },
    {
      idx: 2,
      verts: [b[2], b[3], t[3], t[2]],
      fill: colors.south,
      depth: proj(wx, wy + hd, (zBottom + zTop) * 0.5).depth,
    },
    {
      idx: 3,
      verts: [b[3], b[0], t[0], t[3]],
      fill: colors.west,
      depth: proj(wx - hw, wy, (zBottom + zTop) * 0.5).depth,
    },
  ];

  wallDefs
    .filter((w) => isFront[w.idx])
    .sort((a, bFace) => a.depth - bFace.depth)
    .forEach((w) => {
      fillPoly3D(ctx, proj, w.verts, w.fill, colors.stroke, lineWidth);
    });

  fillPoly3D(ctx, proj, t, colors.top, colors.topStroke ?? colors.stroke, lineWidth);
  return { isFront };
}

/**
 * Draw an orbit-safe 3D arched gate embedded flush onto a wall face in world space.
 */
function drawWallArchGate3D(
  ctx: CanvasRenderingContext2D,
  proj: Project3DFn,
  wx: number,
  wy: number,
  wz: number,
  gateHalfW: number,
  gateH: number
) {
  const archPts = [
    proj(wx - gateHalfW, wy, wz),
    proj(wx - gateHalfW, wy, wz + gateH * 0.58),
    proj(wx - gateHalfW * 0.62, wy, wz + gateH * 0.9),
    proj(wx, wy, wz + gateH),
    proj(wx + gateHalfW * 0.62, wy, wz + gateH * 0.9),
    proj(wx + gateHalfW, wy, wz + gateH * 0.58),
    proj(wx + gateHalfW, wy, wz),
  ];
  ctx.fillStyle = '#29201a';
  ctx.strokeStyle = '#5c4938';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(archPts[0].x, archPts[0].y);
  for (let i = 1; i < archPts.length; i++) {
    ctx.lineTo(archPts[i].x, archPts[i].y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

/**
 * Draw sculpted 3D sand-table side skirts (wooden frame + earthen cutaway slab edges)
 * so the terrain reads unambiguously as a physical 3D military diorama.
 */
export function drawSandTableBase(
  ctx: CanvasRenderingContext2D,
  vb: ViewBoxRect,
  terrainZ: TerrainZFn,
  proj: Project3DFn,
  reliefScale: number
) {
  const depthBase = -reliefScale * 0.42;
  const steps = 12;
  const edges: Array<{
    pts: Array<[number, number]>;
    depth: number;
    topFill: string;
    rimStroke: string;
  }> = [];

  const sampleEdge = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    topFill: string,
    rimStroke: string
  ) => {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      pts.push([x0 + (x1 - x0) * u, y0 + (y1 - y0) * u]);
    }
    const mid = pts[Math.floor(steps / 2)];
    edges.push({
      pts,
      depth: proj(mid[0], mid[1], 0).depth,
      topFill,
      rimStroke,
    });
  };

  sampleEdge(vb.x, vb.y, vb.x + vb.w, vb.y, '#4c4031', '#a68756');
  sampleEdge(vb.x + vb.w, vb.y, vb.x + vb.w, vb.y + vb.h, '#5d4d3a', '#b6935d');
  sampleEdge(vb.x + vb.w, vb.y + vb.h, vb.x, vb.y + vb.h, '#6d5942', '#cfa96c');
  sampleEdge(vb.x, vb.y + vb.h, vb.x, vb.y, '#564736', '#b18f5b');

  edges.sort((a, b) => a.depth - b.depth);

  // Draw back-most two walls BEFORE terrain, and front-most two walls AFTER or clean full plinth
  for (const edge of edges) {
    const topPts = edge.pts.map(([x, y]) => proj(x, y, terrainZ(x, y)));
    const botPts = edge.pts.map(([x, y]) => proj(x, y, depthBase));

    // Drop shadow onto command table
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(topPts[0].x, topPts[0].y);
    for (const p of topPts) ctx.lineTo(p.x, p.y);
    for (let i = botPts.length - 1; i >= 0; i--) ctx.lineTo(botPts[i].x, botPts[i].y);
    ctx.closePath();
    ctx.fillStyle = edge.topFill;
    ctx.fill();
    ctx.strokeStyle = '#33281d';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Brass / oak table bevel lip
    const trimPts = edge.pts.map(([x, y]) => proj(x, y, depthBase * 0.72));
    strokePolyline3D(ctx, trimPts, '#c59e5e', 2.4);
    strokePolyline3D(ctx, topPts, edge.rimStroke, 1.6);
    ctx.restore();
  }
}

export function drawFarmlandAndRoads(
  ctx: CanvasRenderingContext2D,
  scenario: CampaignScenario,
  vb: ViewBoxRect,
  mode: MapScaleMode,
  zoom: number,
  terrainZ: TerrainZFn,
  proj: Project3DFn
) {
  // Subtle rice paddy / field patches near major delta towns
  const fieldSpots: GeoCoord[] =
    mode === 'overview'
      ? [
          { lat: 16.52, lng: 107.45 },
          { lat: 18.75, lng: 105.6 },
          { lat: 20.22, lng: 105.88 },
          { lat: 20.92, lng: 105.77 },
        ]
      : [
          { lat: 20.52, lng: 105.82 },
          { lat: 20.84, lng: 105.74 },
          { lat: 20.9, lng: 105.89 },
          { lat: 20.98, lng: 105.78 },
        ];

  const pw = vb.w * (mode === 'overview' ? 0.045 : 0.055);
  const ph = vb.w * (mode === 'overview' ? 0.032 : 0.04);
  for (let i = 0; i < fieldSpots.length; i++) {
    const c = projectCoord(fieldSpots[i]);
    if (c.x < vb.x || c.x > vb.x + vb.w || c.y < vb.y || c.y > vb.y + vb.h) continue;
    const verts: Array<[number, number, number]> = [
      [c.x - pw, c.y - ph * 0.8, terrainZ(c.x - pw, c.y - ph * 0.8) + 0.3],
      [c.x + pw * 0.85, c.y - ph, terrainZ(c.x + pw * 0.85, c.y - ph) + 0.3],
      [c.x + pw, c.y + ph * 0.75, terrainZ(c.x + pw, c.y + ph * 0.75) + 0.3],
      [c.x - pw * 0.8, c.y + ph, terrainZ(c.x - pw * 0.8, c.y + ph) + 0.3],
    ];
    fillPoly3D(ctx, proj, verts, 'rgba(196, 182, 114, 0.34)', 'rgba(126, 136, 79, 0.35)', 1);
  }

  // Historic Mandarin Road (Đường Thiên Lý) base ribbon linking major campaign stops
  const corridorCoords: GeoCoord[] =
    mode === 'overview'
      ? [
          { lat: 16.4637, lng: 107.5909 },
          { lat: 17.48, lng: 106.6 },
          { lat: 18.6796, lng: 105.6813 },
          { lat: 20.138, lng: 105.908 },
          { lat: 20.8975, lng: 105.8435 },
          { lat: 21.0352, lng: 105.8342 },
        ]
      : [
          { lat: 20.138, lng: 105.908 },
          { lat: 20.335, lng: 105.898 },
          { lat: 20.545, lng: 105.915 },
          { lat: 20.735, lng: 105.875 },
          { lat: 20.8975, lng: 105.8435 },
          { lat: 20.942, lng: 105.845 },
          { lat: 21.0352, lng: 105.8342 },
        ];

  const roadWorldPts = corridorCoords.map((co) => projectCoord(co));
  const roadW = Math.max(3, 5.5 * Math.min(1.8, Math.sqrt(zoom)));
  const minY = vb.y - vb.h * 0.35;
  const maxY = vb.y + vb.h * 1.35;
  const clampedRoad: Projected3DPoint[] = [];
  for (let i = 0; i < roadWorldPts.length; i++) {
    const p = roadWorldPts[i];
    if (p.y >= minY && p.y <= maxY) {
      clampedRoad.push(proj(p.x, p.y, terrainZ(p.x, p.y) + 0.45));
    } else if (i + 1 < roadWorldPts.length && roadWorldPts[i + 1].y >= minY && roadWorldPts[i + 1].y <= maxY) {
      const n = roadWorldPts[i + 1];
      const ty = p.y < minY ? minY : maxY;
      const u = (ty - p.y) / (n.y - p.y);
      const ix = p.x + (n.x - p.x) * u;
      clampedRoad.push(proj(ix, ty, terrainZ(ix, ty) + 0.45));
    } else if (i > 0 && roadWorldPts[i - 1].y >= minY && roadWorldPts[i - 1].y <= maxY) {
      const prev = roadWorldPts[i - 1];
      const ty = p.y < minY ? minY : maxY;
      const u = (ty - prev.y) / (p.y - prev.y);
      const ix = prev.x + (p.x - prev.x) * u;
      clampedRoad.push(proj(ix, ty, terrainZ(ix, ty) + 0.45));
    }
  }
  strokePolyline3D(ctx, clampedRoad, 'rgba(118, 92, 54, 0.45)', roadW + 2.5);
  strokePolyline3D(ctx, clampedRoad, 'rgba(235, 212, 159, 0.85)', roadW, [8, 5]);

  // Village roofs when zoomed in or in Tactical View (scaled with effective zoomed span)
  if (mode === 'tactical' || zoom >= 1.65) {
    const effectiveSpan = vb.w / Math.max(1, zoom);
    const villageHalf = clamp(effectiveSpan * 0.0085, 0.78, 1.45);
    const hamlets: GeoCoord[] = [
      { lat: 20.87, lng: 105.78 },
      { lat: 20.885, lng: 105.875 },
      { lat: 20.96, lng: 105.79 },
      { lat: 21.015, lng: 105.805 },
      { lat: 20.75, lng: 105.84 },
    ];
    for (let i = 0; i < hamlets.length; i++) {
      const hw = projectCoord(hamlets[i]);
      if (hw.x < vb.x || hw.x > vb.x + vb.w || hw.y < vb.y || hw.y > vb.y + vb.h) continue;
      drawVillageHouse3D(ctx, proj, hw.x, hw.y, terrainZ(hw.x, hw.y), villageHalf);
    }
  }
  void scenario;
}

function drawVillageHouse3D(
  ctx: CanvasRenderingContext2D,
  proj: Project3DFn,
  wx: number,
  wy: number,
  wz: number,
  halfSpan: number
) {
  const hw = halfSpan;
  const hd = halfSpan * 0.72;
  const hWall = halfSpan * 0.85;
  const hRoof = halfSpan * 1.45;

  ctx.save();
  drawPrism3D(
    ctx,
    proj,
    wx,
    wy,
    wz,
    wz + hWall,
    hw * 0.92,
    hd * 0.92,
    {
      north: '#bfa87e',
      east: '#cfb98d',
      south: '#dfcb9f',
      west: '#c9b285',
      top: '#b39a6f',
      stroke: '#684632',
    },
    0.9
  );

  // Depth-sorted 4-slope pitched roof
  const r0: [number, number, number] = [wx - hw * 1.06, wy - hd * 1.06, wz + hWall];
  const r1: [number, number, number] = [wx + hw * 1.06, wy - hd * 1.06, wz + hWall];
  const r2: [number, number, number] = [wx + hw * 1.06, wy + hd * 1.06, wz + hWall];
  const r3: [number, number, number] = [wx - hw * 1.06, wy + hd * 1.06, wz + hWall];
  const aL: [number, number, number] = [wx - hw * 0.45, wy, wz + hRoof];
  const aR: [number, number, number] = [wx + hw * 0.45, wy, wz + hRoof];

  const slopes: Array<{ verts: Array<[number, number, number]>; fill: string; depth: number }> = [
    { verts: [r0, r1, aR, aL], fill: '#7f5137', depth: proj(wx, wy - hd * 0.5, wz + (hWall + hRoof) * 0.5).depth },
    { verts: [r1, r2, aR], fill: '#8e5c3f', depth: proj(wx + hw * 0.7, wy, wz + (hWall + hRoof) * 0.5).depth },
    { verts: [r3, r2, aR, aL], fill: '#a16b4b', depth: proj(wx, wy + hd * 0.5, wz + (hWall + hRoof) * 0.5).depth },
    { verts: [r0, r3, aL], fill: '#946142', depth: proj(wx - hw * 0.7, wy, wz + (hWall + hRoof) * 0.5).depth },
  ];
  slopes.sort((a, b) => a.depth - b.depth);
  for (const s of slopes) {
    fillPoly3D(ctx, proj, s.verts, s.fill, '#684632', 0.9);
  }
  strokePolyline3D(ctx, [proj(...aL), proj(...aR)], '#ead09e', 1.3);
  ctx.restore();
}

export function drawMountainTrees3D(
  ctx: CanvasRenderingContext2D,
  scenario: CampaignScenario,
  vb: ViewBoxRect,
  terrainZ: TerrainZFn,
  proj: Project3DFn
) {
  const forestZones = scenario.terrain.filter((f) => f.category === 'forest');
  for (let zIdx = 0; zIdx < forestZones.length; zIdx++) {
    const f = forestZones[zIdx];
    const c = f.coords.reduce(
      (acc, p) => ({
        lat: acc.lat + p.lat / f.coords.length,
        lng: acc.lng + p.lng / f.coords.length,
      }),
      { lat: 0, lng: 0 }
    );
    const cw = projectCoord(c);
    for (let i = 0; i < 16; i++) {
      const wx = cw.x + (seeded(i + zIdx * 31) - 0.5) * vb.w * 0.14;
      const wy = cw.y + (seeded(i + 97 + zIdx * 31) - 0.5) * vb.h * 0.14;
      if (wx < vb.x || wx > vb.x + vb.w || wy < vb.y || wy > vb.y + vb.h) continue;
      const p = proj(wx, wy, terrainZ(wx, wy));
      const sc = p.s * (0.75 + seeded(i + 150) * 0.45);
      ctx.save();
      ctx.fillStyle = 'rgba(34, 58, 40, 0.22)';
      ctx.beginPath();
      ctx.ellipse(p.x + 2 * sc, p.y + 1.5 * sc, 5.5 * sc, 2.3 * sc, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#6f5236';
      ctx.lineWidth = Math.max(1.2, 1.8 * sc);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x, p.y - 8 * sc);
      ctx.stroke();

      ctx.fillStyle = '#42704a';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 22 * sc);
      ctx.lineTo(p.x - 7.5 * sc, p.y - 6.5 * sc);
      ctx.lineTo(p.x + 7.5 * sc, p.y - 6.5 * sc);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#6e9c63';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 18 * sc);
      ctx.lineTo(p.x - 5.5 * sc, p.y - 6.5 * sc);
      ctx.lineTo(p.x + 2.5 * sc, p.y - 6.5 * sc);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
}

/**
 * Screen-space bounding-box tracker to guarantee labels never pile on top of each other.
 */
export interface LabelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function tryReserveLabel(
  boxes: LabelBox[],
  cx: number,
  baselineY: number,
  width: number,
  height: number,
  align: CanvasTextAlign = 'center'
): boolean {
  const pad = 4;
  const x1 = align === 'center' ? cx - width / 2 : align === 'right' ? cx - width : cx;
  const x2 = x1 + width;
  const y1 = baselineY - height;
  const y2 = baselineY + 3;
  for (const b of boxes) {
    if (!(x2 + pad < b.x1 || x1 - pad > b.x2 || y2 + pad < b.y1 || y1 - pad > b.y2)) {
      return false;
    }
  }
  boxes.push({ x1, y1, x2, y2 });
  return true;
}

function clampLabelAnchorX(
  cx: number,
  width: number,
  align: CanvasTextAlign,
  viewportWidth: number
): number {
  const margin = 8;
  if (viewportWidth <= margin * 2) return cx;
  if (align === 'left') {
    return clamp(cx, margin, Math.max(margin, viewportWidth - margin - width));
  }
  if (align === 'right') {
    return clamp(cx, margin + width, viewportWidth - margin);
  }
  const half = width / 2;
  return clamp(cx, margin + half, Math.max(margin + half, viewportWidth - margin - half));
}

export interface PendingObjectLabel {
  priority: number;
  kind: 'citadel' | 'fort' | 'bridge' | 'camp';
  x: number;
  y: number;
  text: string;
  subText?: string;
  color: string;
  sc: number;
  align: CanvasTextAlign;
  force?: boolean;
  fallbacks?: Array<{ x: number; y: number; align: CanvasTextAlign }>;
}

/**
 * True 3D extruded fort diorama with orbit-safe stone walls, 3D crenellation cubes,
 * perspective arched gate, pennant flagpole, burnt capture state & smoke puffs.
 */
export function drawExtrudedFort3D(
  ctx: CanvasRenderingContext2D,
  proj: Project3DFn,
  wx: number,
  wy: number,
  wz: number,
  halfSpanWorld: number,
  label: string,
  status: 'intact' | 'captured' | 'severed' | 'secured',
  animPhase: number,
  showLabel: boolean,
  pendingLabels?: PendingObjectLabel[]
) {
  const captured = status === 'captured';
  const hw = halfSpanWorld;
  const hd = halfSpanWorld * 0.74;
  const hWall = halfSpanWorld * 0.96;

  const ground = proj(wx, wy, wz);
  const sc = ground.s;

  const b0 = proj(wx - hw, wy - hd, wz);
  const b1 = proj(wx + hw, wy - hd, wz);
  const spanPx = Math.max(12, Math.hypot(b1.x - b0.x, b1.y - b0.y));

  ctx.save();
  // Ground shadow
  ctx.fillStyle = 'rgba(28, 36, 26, 0.26)';
  ctx.beginPath();
  ctx.ellipse(ground.x + 2, ground.y + 3, spanPx * 0.66, spanPx * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();

  // Earthen moat / outer berm apron
  fillPoly3D(
    ctx,
    proj,
    [
      [wx - hw * 1.24, wy - hd * 1.24, wz + 0.06],
      [wx + hw * 1.24, wy - hd * 1.24, wz + 0.06],
      [wx + hw * 1.24, wy + hd * 1.24, wz + 0.06],
      [wx - hw * 1.24, wy + hd * 1.24, wz + 0.06],
    ],
    captured ? 'rgba(110, 96, 88, 0.32)' : 'rgba(166, 134, 86, 0.36)',
    captured ? '#57534e' : '#926c3b',
    1.1
  );

  // Orbit-safe 3D outer rampart prism
  const { isFront } = drawPrism3D(
    ctx,
    proj,
    wx,
    wy,
    wz,
    wz + hWall,
    hw,
    hd,
    {
      north: captured ? '#5b534f' : '#856e4d',
      east: captured ? '#635954' : '#967c57',
      south: captured ? '#87766e' : '#c6a470',
      west: captured ? '#6f6560' : '#a88c63',
      top: captured ? '#a08c81' : '#e4d0a1',
      stroke: '#4a3f30',
      topStroke: '#5b4d3a',
    },
    1.2
  );

  // Inner courtyard sunken pit
  const iw = hw * 0.62;
  const id = hd * 0.58;
  fillPoly3D(
    ctx,
    proj,
    [
      [wx - iw, wy - id, wz + hWall + 0.06],
      [wx + iw, wy - id, wz + hWall + 0.06],
      [wx + iw, wy + id, wz + hWall + 0.06],
      [wx - iw, wy + id, wz + hWall + 0.06],
    ],
    captured ? '#6e5e56' : '#9e8457',
    '#5b4d3a',
    0.8
  );

  // Perspective South Gatehouse arch on South wall ONLY when South wall faces the camera
  if (isFront[2]) {
    drawWallArchGate3D(ctx, proj, wx, wy + hd, wz, hw * 0.22, hWall * 0.7);
  }

  // True 3D merlon cubes along parapet perimeter sorted back-to-front by 3D depth
  const mZ0 = wz + hWall;
  const mZ1 = wz + hWall + hWall * 0.24;
  const mSize = hw * 0.09;
  const merlons: Array<{ mx: number; my: number; depth: number }> = [];
  for (let i = 0; i < 4; i++) {
    const u = -0.78 + (i / 3) * 1.56;
    merlons.push({ mx: wx + u * hw, my: wy - hd * 0.91, depth: proj(wx + u * hw, wy - hd * 0.91, mZ0).depth });
    merlons.push({ mx: wx + u * hw, my: wy + hd * 0.91, depth: proj(wx + u * hw, wy + hd * 0.91, mZ0).depth });
  }
  for (const v of [-0.42, 0.42]) {
    merlons.push({ mx: wx - hw * 0.91, my: wy + v * hd, depth: proj(wx - hw * 0.91, wy + v * hd, mZ0).depth });
    merlons.push({ mx: wx + hw * 0.91, my: wy + v * hd, depth: proj(wx + hw * 0.91, wy + v * hd, mZ0).depth });
  }
  merlons.sort((a, b) => a.depth - b.depth);
  for (const m of merlons) {
    drawPrism3D(
      ctx,
      proj,
      m.mx,
      m.my,
      mZ0,
      mZ1,
      mSize,
      mSize,
      {
        north: captured ? '#5b534f' : '#8d7552',
        east: captured ? '#69605b' : '#9c835e',
        south: captured ? '#7d7068' : '#b89866',
        west: captured ? '#69605b' : '#9c835e',
        top: captured ? '#a8968b' : '#ebd9ad',
        stroke: '#4a3f30',
      },
      0.75
    );
  }

  // Pennant flagpole on bastion rampart
  const poleBase = proj(wx + hw * 0.35, wy - hd * 0.15, wz + hWall);
  const poleTop = proj(wx + hw * 0.35, wy - hd * 0.15, wz + hWall * 2.5);
  ctx.strokeStyle = '#4a3826';
  ctx.lineWidth = Math.max(1.4, 1.9 * sc);
  ctx.beginPath();
  ctx.moveTo(poleBase.x, poleBase.y);
  ctx.lineTo(poleTop.x, poleTop.y);
  ctx.stroke();

  const wave = Math.sin(animPhase * 3.5) * 1.8 * sc;
  const flagLen = clamp(spanPx * 0.34, 10, 20);
  const flagHt = clamp(spanPx * 0.2, 6, 10);
  ctx.fillStyle = captured ? '#b91c1c' : '#1e4b7a';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(poleTop.x, poleTop.y);
  ctx.lineTo(poleTop.x + flagLen, poleTop.y + flagHt * 0.4 + wave * 0.35);
  ctx.lineTo(poleTop.x, poleTop.y + flagHt);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (captured) {
    for (let i = 0; i < 4; i++) {
      const smoke = proj(wx - hw * 0.25 + i * hw * 0.18, wy, wz + hWall * (1.25 + i * 0.38));
      ctx.fillStyle = `rgba(72, 66, 60, ${0.24 - i * 0.04})`;
      ctx.beginPath();
      ctx.arc(smoke.x + Math.sin(animPhase * 2 + i) * 2.5, smoke.y, (2.8 + i * 1.1) * sc, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (showLabel && pendingLabels) {
    const topPts = [
      proj(wx - hw, wy - hd, wz + hWall * 1.25),
      proj(wx + hw, wy - hd, wz + hWall * 1.25),
      proj(wx + hw, wy + hd, wz + hWall * 1.25),
      proj(wx - hw, wy + hd, wz + hWall * 1.25),
      poleTop,
    ];
    const minScreenY = Math.min(...topPts.map((pt) => pt.y));
    const maxScreenY = Math.max(...topPts.map((pt) => pt.y));
    const anchor = proj(wx, wy, wz + hWall * 2.4);
    const sideOffset = Math.max(18, spanPx * 0.65) + 8 * sc;
    pendingLabels.push({
      priority: 2,
      kind: 'fort',
      x: anchor.x,
      y: Math.min(anchor.y, minScreenY - 5 * sc),
      text: label,
      color: captured ? '#44403c' : '#7c2d12',
      sc,
      align: 'center',
      fallbacks: [
        { x: ground.x + sideOffset, y: ground.y + 4 * sc, align: 'left' },
        { x: ground.x - sideOffset, y: ground.y + 4 * sc, align: 'right' },
        { x: ground.x, y: maxScreenY + 26 * sc, align: 'center' },
      ],
    });
  }
  ctx.restore();
}

/**
 * Primary Landmark: Multi-tier 3D Imperial Citadel of Thang Long (Hoàng Thành Thăng Long).
 * Distinct architecture, 360° orbit-safe walls/bastions/keep/hip-roof, and highest visual priority.
 */
export function drawImperialCitadel3D(
  ctx: CanvasRenderingContext2D,
  proj: Project3DFn,
  wx: number,
  wy: number,
  wz: number,
  halfSpanWorld: number,
  isLiberated: boolean,
  locale: Locale,
  animPhase: number,
  showLabel: boolean,
  pendingLabels?: PendingObjectLabel[]
) {
  const hw = halfSpanWorld * 1.5;
  const hd = halfSpanWorld * 1.16;
  const hOuter = halfSpanWorld * 0.88;
  const hInner = halfSpanWorld * 1.68;
  const hRoof = halfSpanWorld * 2.65;

  const ground = proj(wx, wy, wz);
  const sc = ground.s;

  ctx.save();
  // Restrained highlight halo on ground (Design Spec Section 3)
  fillPoly3D(
    ctx,
    proj,
    [
      [wx - hw * 1.36, wy - hd * 1.36, wz + 0.1],
      [wx + hw * 1.36, wy - hd * 1.36, wz + 0.1],
      [wx + hw * 1.36, wy + hd * 1.36, wz + 0.1],
      [wx - hw * 1.36, wy + hd * 1.36, wz + 0.1],
    ],
    isLiberated ? 'rgba(254, 226, 226, 0.58)' : 'rgba(254, 243, 199, 0.58)',
    isLiberated ? '#b91c1c' : '#92400e',
    1.9
  );

  // Outer Citadel Rampart (orbit-safe)
  const { isFront: outerFront } = drawPrism3D(
    ctx,
    proj,
    wx,
    wy,
    wz,
    wz + hOuter,
    hw,
    hd,
    {
      north: isLiberated ? '#6e1919' : '#293548',
      east: isLiberated ? '#7f1d1d' : '#334155',
      south: isLiberated ? '#b91c1c' : '#64748b',
      west: isLiberated ? '#991b1b' : '#475569',
      top: '#ebe3ca',
      stroke: '#f59e0b',
      topStroke: '#92400e',
    },
    1.3
  );

  // Inner courtyard paving
  fillPoly3D(
    ctx,
    proj,
    [
      [wx - hw * 0.78, wy - hd * 0.75, wz + hOuter + 0.05],
      [wx + hw * 0.78, wy - hd * 0.75, wz + hOuter + 0.05],
      [wx + hw * 0.78, wy + hd * 0.75, wz + hOuter + 0.05],
      [wx - hw * 0.78, wy + hd * 0.75, wz + hOuter + 0.05],
    ],
    '#d8cea9',
    '#a18852',
    0.9
  );

  // Đoan Môn South Gate arch projected in 3D on South rampart face if visible
  if (outerFront[2]) {
    drawWallArchGate3D(ctx, proj, wx, wy + hd, wz, hw * 0.18, hOuter * 0.72);
  }

  // Depth-sort the 4 Corner Watchtowers + Inner Dragon Keep so front bastions never disappear behind Keep
  const kw = hw * 0.52;
  const kd = hd * 0.46;
  const bw = hw * 0.16;
  const bh = hd * 0.16;
  const bastionZTop = wz + hOuter * 1.44;

  type CitadelSubPiece =
    | { kind: 'bastion'; cx: number; cy: number; depth: number }
    | { kind: 'keep'; depth: number };

  const pieces: CitadelSubPiece[] = [
    ...[
      [wx - hw * 0.86, wy - hd * 0.86],
      [wx + hw * 0.86, wy - hd * 0.86],
      [wx + hw * 0.86, wy + hd * 0.86],
      [wx - hw * 0.86, wy + hd * 0.86],
    ].map(([cx, cy]) => ({
      kind: 'bastion' as const,
      cx,
      cy,
      depth: proj(cx, cy, wz + hOuter).depth,
    })),
    {
      kind: 'keep' as const,
      depth: proj(wx, wy, wz + hOuter).depth,
    },
  ];
  pieces.sort((a, b) => a.depth - b.depth);

  let flagTopPt = proj(wx, wy, wz + hRoof + halfSpanWorld * 1.5);

  for (const piece of pieces) {
    if (piece.kind === 'bastion') {
      drawPrism3D(
        ctx,
        proj,
        piece.cx,
        piece.cy,
        wz + hOuter,
        bastionZTop,
        bw,
        bh,
        {
          north: isLiberated ? '#7f1d1d' : '#334155',
          east: isLiberated ? '#991b1b' : '#475569',
          south: isLiberated ? '#b91c1c' : '#64748b',
          west: isLiberated ? '#991b1b' : '#475569',
          top: '#fde68a',
          stroke: '#78350f',
        },
        0.95
      );
    } else {
      // Inner Dragon Terrace Keep (Điện Kính Thiên)
      drawPrism3D(
        ctx,
        proj,
        wx,
        wy,
        wz + hOuter,
        wz + hInner,
        kw,
        kd,
        {
          north: isLiberated ? '#7f1d1d' : '#172554',
          east: isLiberated ? '#991b1b' : '#1e3a8a',
          south: isLiberated ? '#dc2626' : '#2563eb',
          west: isLiberated ? '#b91c1c' : '#1d4ed8',
          top: isLiberated ? '#b91c1c' : '#1e3a8a',
          stroke: '#fde68a',
        },
        1.15
      );

      // 4-slope depth-sorted Curved Imperial Hip Roof
      const r0: [number, number, number] = [wx - kw * 1.18, wy - kd * 1.12, wz + hInner];
      const r1: [number, number, number] = [wx + kw * 1.18, wy - kd * 1.12, wz + hInner];
      const r2: [number, number, number] = [wx + kw * 1.18, wy + kd * 1.12, wz + hInner];
      const r3: [number, number, number] = [wx - kw * 1.18, wy + kd * 1.12, wz + hInner];
      const aL: [number, number, number] = [wx - kw * 0.52, wy, wz + hRoof];
      const aR: [number, number, number] = [wx + kw * 0.52, wy, wz + hRoof];

      const roofFaces: Array<{ verts: Array<[number, number, number]>; fill: string; depth: number }> = [
        {
          verts: [r0, r1, aR, aL],
          fill: isLiberated ? '#7f1d1d' : '#172554',
          depth: proj(wx, wy - kd * 0.55, wz + (hInner + hRoof) * 0.5).depth,
        },
        {
          verts: [r1, r2, aR],
          fill: isLiberated ? '#991b1b' : '#1e3a8a',
          depth: proj(wx + kw * 0.78, wy, wz + (hInner + hRoof) * 0.5).depth,
        },
        {
          verts: [r3, r2, aR, aL],
          fill: isLiberated ? '#b91c1c' : '#1d4ed8',
          depth: proj(wx, wy + kd * 0.55, wz + (hInner + hRoof) * 0.5).depth,
        },
        {
          verts: [r0, r3, aL],
          fill: isLiberated ? '#991b1b' : '#1e40af',
          depth: proj(wx - kw * 0.78, wy, wz + (hInner + hRoof) * 0.5).depth,
        },
      ];
      roofFaces.sort((a, b) => a.depth - b.depth);
      for (const rf of roofFaces) {
        fillPoly3D(ctx, proj, rf.verts, rf.fill, '#fde68a', 1.35);
      }

      // Golden roof ridge & victorious imperial banner
      const apexL = proj(...aL);
      const apexR = proj(...aR);
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(apexL.x, apexL.y);
      ctx.lineTo(apexR.x, apexR.y);
      ctx.stroke();

      const flagBase = proj(wx, wy, wz + hRoof);
      flagTopPt = proj(wx, wy, wz + hRoof + halfSpanWorld * 1.5);
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(flagBase.x, flagBase.y);
      ctx.lineTo(flagTopPt.x, flagTopPt.y);
      ctx.stroke();

      const wave = Math.sin(animPhase * 3.8) * 2.2 * sc;
      ctx.fillStyle = isLiberated ? '#dc2626' : '#1e3a8a';
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(flagTopPt.x, flagTopPt.y);
      ctx.lineTo(flagTopPt.x + 18 * sc, flagTopPt.y + 4.5 * sc + wave * 0.4);
      ctx.lineTo(flagTopPt.x, flagTopPt.y + 10 * sc);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  if (showLabel && pendingLabels) {
    const outerScreenPts = [
      proj(wx - hw, wy - hd, wz),
      proj(wx + hw, wy - hd, wz),
      proj(wx + hw, wy + hd, wz),
      proj(wx - hw, wy + hd, wz),
      proj(wx - hw, wy - hd, wz + hOuter),
      proj(wx + hw, wy - hd, wz + hOuter),
      proj(wx + hw, wy + hd, wz + hOuter),
      proj(wx - hw, wy + hd, wz + hOuter),
      flagTopPt,
    ];
    const minScreenY = Math.min(...outerScreenPts.map((pt) => pt.y));
    const maxScreenY = Math.max(...outerScreenPts.map((pt) => pt.y));
    const minScreenX = Math.min(...outerScreenPts.map((pt) => pt.x));
    const maxScreenX = Math.max(...outerScreenPts.map((pt) => pt.x));
    const title = locale === 'en' ? 'THANG LONG' : 'THĂNG LONG';
    const sub = isLiberated
      ? locale === 'en'
        ? '★ LIBERATED · IMPERIAL CITADEL'
        : '★ ĐÃ GIẢI PHÓNG · HOÀNG THÀNH'
      : locale === 'en'
        ? '◈ IMPERIAL CITADEL · OBJECTIVE'
        : '◈ HOÀNG THÀNH · MỤC TIÊU';

    pendingLabels.push({
      priority: 0,
      kind: 'citadel',
      x: flagTopPt.x,
      y: minScreenY - 6 * sc,
      text: title,
      subText: sub,
      color: isLiberated ? '#991b1b' : '#0f172a',
      sc,
      align: 'center',
      force: true,
      fallbacks: [
        { x: ground.x, y: maxScreenY + 34 * sc, align: 'center' },
        { x: maxScreenX + 14 * sc, y: ground.y, align: 'left' },
        { x: minScreenX - 14 * sc, y: ground.y, align: 'right' },
      ],
    });
  }
  ctx.restore();
}

export function drawBridge3D(
  ctx: CanvasRenderingContext2D,
  proj: Project3DFn,
  wx: number,
  wy: number,
  wz: number,
  halfSpanWorld: number,
  severed: boolean,
  label: string,
  showLabel: boolean,
  pendingLabels?: PendingObjectLabel[]
) {
  const hw = halfSpanWorld * 1.25;
  const p = proj(wx, wy, wz);
  const sc = p.s;
  ctx.save();
  if (!severed) {
    const a = proj(wx - hw, wy - hw * 0.25, wz + halfSpanWorld * 0.18);
    const b = proj(wx + hw, wy + hw * 0.25, wz + halfSpanWorld * 0.18);
    strokePolyline3D(ctx, [a, b], '#57422e', 5.2 * sc);
    strokePolyline3D(ctx, [a, b], '#e4c992', 2.2 * sc, [4 * sc, 3 * sc]);
  } else {
    const a1 = proj(wx - hw, wy - hw * 0.25, wz + halfSpanWorld * 0.18);
    const a2 = proj(wx - hw * 0.25, wy - hw * 0.05, wz + halfSpanWorld * 0.18);
    const b1 = proj(wx + hw * 0.25, wy + hw * 0.22, wz + halfSpanWorld * 0.18);
    const b2 = proj(wx + hw, wy + hw * 0.1, wz + halfSpanWorld * 0.18);
    strokePolyline3D(ctx, [a1, a2], '#991b1b', 4.8 * sc);
    strokePolyline3D(ctx, [b1, b2], '#991b1b', 4.8 * sc);
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 2.2 * sc;
    ctx.beginPath();
    ctx.moveTo(p.x - 5 * sc, p.y - 6 * sc);
    ctx.lineTo(p.x + 5 * sc, p.y + 6 * sc);
    ctx.moveTo(p.x + 5 * sc, p.y - 6 * sc);
    ctx.lineTo(p.x - 5 * sc, p.y + 6 * sc);
    ctx.stroke();
  }
  if (showLabel && pendingLabels) {
    const lab = proj(wx, wy, wz + halfSpanWorld * 0.95);
    pendingLabels.push({
      priority: 3,
      kind: 'bridge',
      x: lab.x + 12 * sc,
      y: lab.y - 4 * sc,
      text: label,
      color: severed ? '#991b1b' : '#334155',
      sc,
      align: 'left',
      fallbacks: [
        { x: lab.x - 12 * sc, y: lab.y - 4 * sc, align: 'right' },
      ],
    });
  }
  ctx.restore();
}

export function drawArticulatedSquad3D(
  ctx: CanvasRenderingContext2D,
  proj: Project3DFn,
  unit: DerivedUnitSnapshot,
  wx: number,
  wy: number,
  wz: number,
  isSelected: boolean,
  mode: MapScaleMode,
  zoom: number,
  animPhase: number,
  stateLabelBoxes?: LabelBox[]
): { unitId: string; x: number; y: number; r: number } {
  const center = proj(wx, wy, wz);
  const sc = center.s * 0.88;
  const isTaySon = unit.faction === 'tay_son';
  const isMoving = unit.state === 'MOVE';
  const isFighting = unit.state === 'FIGHT';
  const isCaptured = unit.state === 'CAPTURED';

  const cloth = isCaptured ? '#64748b' : isTaySon ? '#b91c1c' : '#1e3a8a';
  const dark = isCaptured ? '#475569' : isTaySon ? '#7f1d1d' : '#172554';
  const trim = isTaySon ? '#f59e0b' : '#cbd5e1';

  ctx.save();
  if (isSelected) {
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(center.x, center.y + 3 * sc, 21 * sc, 10 * sc, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  const count = isCaptured ? 3 : 6;
  const cols = 3;
  for (let i = 0; i < count; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const sx = center.x + (col - 1) * 8.4 * sc;
    const stride = isMoving ? Math.sin(animPhase * 7.5 + i * 1.15) * 2.2 * sc : 0;
    const swing = isFighting ? Math.sin(animPhase * 9 + i * 1.4) * 2.3 * sc : 0;
    const sy = center.y + (row - 0.5) * 5.2 * sc + stride * 0.4;

    ctx.save();
    ctx.globalAlpha = isCaptured ? 0.6 : 1;

    ctx.fillStyle = 'rgba(18, 28, 20, 0.24)';
    ctx.beginPath();
    ctx.ellipse(sx + 1.3 * sc, sy + 2.2 * sc, 4 * sc, 1.8 * sc, 0, 0, Math.PI * 2);
    ctx.fill();

    // Articulated legs
    ctx.strokeStyle = dark;
    ctx.lineWidth = Math.max(1.4, 1.9 * sc);
    ctx.beginPath();
    ctx.moveTo(sx - 1.4 * sc, sy - 2.8 * sc);
    ctx.lineTo(sx - 1.8 * sc, sy + 1.8 * sc + stride * 0.5);
    ctx.moveTo(sx + 1.4 * sc, sy - 2.8 * sc);
    ctx.lineTo(sx + 1.8 * sc, sy + 1.8 * sc - stride * 0.5);
    ctx.stroke();

    // Layered tunic & cross sash
    ctx.fillStyle = cloth;
    ctx.beginPath();
    ctx.moveTo(sx - 2.8 * sc, sy - 10 * sc);
    ctx.lineTo(sx + 2.8 * sc, sy - 10 * sc);
    ctx.lineTo(sx + 3.2 * sc, sy - 2.2 * sc);
    ctx.lineTo(sx - 3.2 * sc, sy - 2.2 * sc);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = trim;
    ctx.lineWidth = Math.max(0.85, 1.0 * sc);
    ctx.beginPath();
    ctx.moveTo(sx - 2 * sc, sy - 8.8 * sc);
    ctx.lineTo(sx + 2 * sc, sy - 3.5 * sc);
    ctx.stroke();

    // Shield
    ctx.fillStyle = isTaySon ? '#a16207' : '#64748b';
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.ellipse(sx - 3.1 * sc, sy - 6.4 * sc, 2 * sc, 2.9 * sc, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Head & helmet
    ctx.fillStyle = '#d6a47d';
    ctx.beginPath();
    ctx.arc(sx, sy - 12 * sc, 2 * sc, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = trim;
    ctx.beginPath();
    ctx.arc(sx, sy - 12.8 * sc, 2.3 * sc, Math.PI, 0);
    ctx.fill();

    // Spear
    ctx.strokeStyle = '#6b4d32';
    ctx.lineWidth = Math.max(1.0, 1.3 * sc);
    ctx.beginPath();
    ctx.moveTo(sx + 2.4 * sc, sy - 5.5 * sc);
    ctx.lineTo(sx + 4.1 * sc + swing, sy - 19 * sc);
    ctx.stroke();

    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = Math.max(0.95, 1.2 * sc);
    ctx.beginPath();
    ctx.moveTo(sx + 4.1 * sc + swing, sy - 19 * sc);
    ctx.lineTo(sx + 4.7 * sc + swing, sy - 22 * sc);
    ctx.stroke();

    if (isFighting && i % 2 === 0) {
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.92)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx + 2.6 * sc, sy - 20 * sc);
      ctx.lineTo(sx + 7 * sc, sy - 16.5 * sc);
      ctx.stroke();
    }

    ctx.restore();
  }

  // Commander badge
  const flagX = center.x;
  const flagY = center.y - 28 * sc;
  ctx.fillStyle = isCaptured ? '#64748b' : isTaySon ? '#991b1b' : '#1e3a8a';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(flagX - 14 * sc, flagY - 6.5 * sc, 28 * sc, 12.5 * sc, 3);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${Math.max(8, Math.round(8.8 * sc))}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(unit.short_code, flagX, flagY);

  if (isSelected || ((mode === 'tactical' || zoom >= 2.8) && unit.state !== 'HOLD')) {
    const stateMeta = UNIT_STATE_META[unit.state];
    const stateText = `${stateMeta.symbol} ${unit.state}`;
    const fontPx = Math.max(8, Math.round(8.5 * sc));
    ctx.font = `700 ${fontPx}px "Plus Jakarta Sans", sans-serif`;
    const stW = ctx.measureText(stateText).width;
    const stY = center.y + 13.5 * sc;
    const canDrawState =
      !stateLabelBoxes ||
      isSelected ||
      tryReserveLabel(stateLabelBoxes, center.x, stY + 2, stW + 6, fontPx + 3, 'center');
    if (canDrawState) {
      if (stateLabelBoxes && isSelected) {
        stateLabelBoxes.push({
          x1: center.x - (stW + 6) / 2,
          y1: stY - fontPx,
          x2: center.x + (stW + 6) / 2,
          y2: stY + 4,
        });
      }
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(stateText, center.x, stY);
      ctx.fillStyle = isTaySon ? '#7f1d1d' : '#1e3a8a';
      ctx.fillText(stateText, center.x, stY);
    }
  }

  ctx.restore();
  return {
    unitId: unit.unit_id,
    x: center.x,
    y: center.y - 9 * sc,
    r: 22 * sc,
  };
}

export interface PendingPlaceLabel {
  priority: number;
  x: number;
  y: number;
  text: string;
  isMajor: boolean;
  sc: number;
  align: CanvasTextAlign;
}

export interface ScenarioLabelLayerData {
  pendingLabels: PendingObjectLabel[];
  pendingPlaceLabels: PendingPlaceLabel[];
}

export function drawScenarioObjects3D(
  ctx: CanvasRenderingContext2D,
  scenario: CampaignScenario,
  snap: SimulationSnapshot,
  vb: ViewBoxRect,
  mode: MapScaleMode,
  zoom: number,
  vis: LayerVisibility,
  locale: Locale,
  terrainZ: TerrainZFn,
  proj: Project3DFn,
  animPhase: number
): ScenarioLabelLayerData {
  const showTacticalForts = mode === 'tactical' || zoom >= 2.6;
  const effectiveSpan = vb.w / Math.max(1, zoom);
  // When tactical forts are active (Tactical View OR zoomed-in Overview), cap architectural footprint in CRS world units
  // so nearby sites (Thang Long, Khuong Thuong, Nhi Ha, Ngoc Hoi, Dai Ang) never bloat or intersect!
  const fortHalfWorld = showTacticalForts
    ? clamp(effectiveSpan * 0.0135, 1.32, 1.75)
    : clamp(effectiveSpan * 0.0115, 2.2, 9.2);

  const TACTICAL_FORT_LOCATION_IDS = new Set([
    'gian_khau',
    'nhat_tao',
    'nguyet_quyet',
    'ha_hoi',
    'ngoc_hoi',
    'khuong_thuong',
    'van_dien',
    'dam_muc',
    'canh_dong_cung',
    'dai_ang',
    'nhi_ha_bridge',
  ]);
  const OVERVIEW_PLACE_IDS = new Set([
    'phu_xuan',
    'nghe_an',
    'bien_son',
    'tam_diep',
    'thang_long',
  ]);

  const pendingLabels: PendingObjectLabel[] = [];
  const pendingPlaceLabels: PendingPlaceLabel[] = [];

  // PASS 1: Render all 3D geometry (Citadel, Forts, Bridges, Camps) sorted back-to-front by 3D depth
  const objs = snap.tactical_objects
    .map((item: DerivedTacticalObjectSnapshot) => {
      const w = projectCoord(item.object.coord);
      const wz = terrainZ(w.x, w.y);
      const depth = proj(w.x, w.y, wz).depth;
      return { ...item, w, wz, depth };
    })
    .filter(({ w }) => w.x >= vb.x && w.x <= vb.x + vb.w && w.y >= vb.y && w.y <= vb.y + vb.h)
    .sort((a, b) => a.depth - b.depth);

  for (const { object, status, w, wz } of objs) {
    if (object.category === 'citadel') {
      drawImperialCitadel3D(
        ctx,
        proj,
        w.x,
        w.y,
        wz,
        fortHalfWorld * (showTacticalForts ? 1.15 : 1.24),
        snap.thang_long_status === 'tay_son_liberated',
        locale,
        animPhase,
        vis.labels,
        pendingLabels
      );
      continue;
    }

    if (object.category === 'fort') {
      if (!showTacticalForts) continue;
      drawExtrudedFort3D(
        ctx,
        proj,
        w.x,
        w.y,
        wz,
        fortHalfWorld,
        t(object.name, locale),
        status,
        animPhase,
        vis.labels,
        pendingLabels
      );
      continue;
    }

    if (object.category === 'bridge' || object.category === 'ferry') {
      if (!showTacticalForts) continue;
      drawBridge3D(
        ctx,
        proj,
        w.x,
        w.y,
        wz,
        fortHalfWorld,
        status === 'severed',
        t(object.name, locale),
        vis.labels,
        pendingLabels
      );
      continue;
    }

    if (object.category === 'camp' && showTacticalForts) {
      const p = proj(w.x, w.y, wz);
      const sc = p.s;
      ctx.save();
      ctx.fillStyle = '#fef3c7';
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 11 * sc);
      ctx.lineTo(p.x - 9 * sc, p.y + 3 * sc);
      ctx.lineTo(p.x + 9 * sc, p.y + 3 * sc);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      if (vis.labels) {
        pendingLabels.push({
          priority: 3,
          kind: 'camp',
          x: p.x,
          y: p.y - 14 * sc,
          text: t(object.name, locale),
          color: '#78350f',
          sc,
          align: 'center',
        });
      }
    }
  }

  // Location pins (rendered under squads and labels)
  for (const place of scenario.locations) {
    if (place.is_primary_landmark) continue;
    if (!showTacticalForts && !OVERVIEW_PLACE_IDS.has(place.location_id)) continue;
    if (showTacticalForts && TACTICAL_FORT_LOCATION_IDS.has(place.location_id)) continue;
    if (mode === 'tactical' && OVERVIEW_PLACE_IDS.has(place.location_id) && place.location_id !== 'tam_diep') {
      continue;
    }

    const w = projectCoord(place.coord);
    if (w.x < vb.x || w.x > vb.x + vb.w || w.y < vb.y || w.y > vb.y + vb.h) continue;
    const p = proj(w.x, w.y, terrainZ(w.x, w.y) + 0.5);
    const sc = p.s;
    const isMajor = OVERVIEW_PLACE_IDS.has(place.location_id);

    ctx.save();
    ctx.fillStyle = '#fffbeb';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(p.x, p.y, (isMajor ? 5.2 : 3.8) * sc, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#991b1b';
    ctx.beginPath();
    ctx.arc(p.x, p.y, (isMajor ? 2.2 : 1.5) * sc, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (vis.labels) {
      const align: CanvasTextAlign = place.label_anchor === 'left' ? 'right' : 'left';
      const dx = place.label_anchor === 'left' ? -8 * sc : 8 * sc;
      pendingPlaceLabels.push({
        priority: isMajor ? 1 : 4,
        x: p.x + dx,
        y: p.y + 3 * sc,
        text: `${t(place.name, locale)}${place.certainty !== 'confirmed' ? ' *' : ''}`,
        isMajor,
        sc,
        align,
      });
    }
  }

  return { pendingLabels, pendingPlaceLabels };
}

/**
 * Top-layer prioritized label overlay pass: draws AFTER all 3D buildings AND squad
 * figures so no roof, wall, or soldier sprite ever hides Thang Long or fort names, while
 * preReservedBoxes keeps labels clear of unit commander badges.
 */
export function drawScenarioLabelsOverlay3D(
  ctx: CanvasRenderingContext2D,
  layerData: ScenarioLabelLayerData,
  snap: SimulationSnapshot,
  vis: LayerVisibility,
  preReservedBoxes: LabelBox[] = [],
  viewportWidth = 1200
) {
  if (!vis.labels) return;
  const labelBoxes: LabelBox[] = [...preReservedBoxes];

  type UnifiedLabel =
    | { tag: 'obj'; item: PendingObjectLabel }
    | { tag: 'place'; item: PendingPlaceLabel };

  const allLabels: UnifiedLabel[] = [
    ...layerData.pendingLabels.map((item) => ({ tag: 'obj' as const, item })),
    ...layerData.pendingPlaceLabels.map((item) => ({ tag: 'place' as const, item })),
  ].sort((a, b) => a.item.priority - b.item.priority);

  for (const entry of allLabels) {
    if (entry.tag === 'obj') {
      const lab = entry.item;
      ctx.save();
      if (lab.kind === 'citadel' && lab.subText) {
        const titlePx = Math.round(13.5 * lab.sc);
        ctx.font = `900 ${titlePx}px "Plus Jakarta Sans", sans-serif`;
        const wTitle = ctx.measureText(lab.text).width;
        const subPx = Math.round(9.5 * lab.sc);
        ctx.font = `800 ${subPx}px "Plus Jakarta Sans", sans-serif`;
        const wSub = ctx.measureText(lab.subText).width;
        const maxW = Math.max(wTitle, wSub) + 12;

        const candidates = [
          { x: lab.x, y: lab.y, align: 'center' as CanvasTextAlign },
          ...(lab.fallbacks ?? []),
        ];
        let chosen = candidates[0];
        let placed = false;
        for (const cand of candidates) {
          const cx = clampLabelAnchorX(cand.x, maxW, cand.align, viewportWidth);
          if (tryReserveLabel(labelBoxes, cx, cand.y - 2, maxW, titlePx + subPx + 8, cand.align)) {
            chosen = { x: cx, y: cand.y, align: cand.align };
            placed = true;
            break;
          }
        }
        if (!placed) {
          const cx = clampLabelAnchorX(chosen.x, maxW, chosen.align, viewportWidth);
          chosen = { x: cx, y: chosen.y, align: chosen.align };
          labelBoxes.push({
            x1: cx - maxW / 2,
            y1: chosen.y - titlePx - subPx - 10,
            x2: cx + maxW / 2,
            y2: chosen.y + 3,
          });
        }

        ctx.textAlign = chosen.align;
        ctx.lineWidth = 4.4;
        ctx.strokeStyle = '#ffffff';
        ctx.font = `900 ${titlePx}px "Plus Jakarta Sans", sans-serif`;
        ctx.strokeText(lab.text, chosen.x, chosen.y - 14 * lab.sc);
        ctx.fillStyle = lab.color;
        ctx.fillText(lab.text, chosen.x, chosen.y - 14 * lab.sc);

        ctx.font = `800 ${subPx}px "Plus Jakarta Sans", sans-serif`;
        ctx.lineWidth = 3.8;
        ctx.strokeText(lab.subText, chosen.x, chosen.y - 1 * lab.sc);
        ctx.fillStyle = snap.thang_long_status === 'tay_son_liberated' ? '#b91c1c' : '#334155';
        ctx.fillText(lab.subText, chosen.x, chosen.y - 1 * lab.sc);
      } else {
        const isFort = lab.kind === 'fort';
        const fontPx = Math.round((isFort ? 11 : 9.5) * lab.sc);
        ctx.font = `${isFort ? '800' : '700'} ${fontPx}px "Plus Jakarta Sans", sans-serif`;
        const tw = ctx.measureText(lab.text).width;
        const candidates = [
          { x: lab.x, y: lab.y, align: lab.align },
          ...(lab.fallbacks ?? []),
        ];
        for (const cand of candidates) {
          const drawX = clampLabelAnchorX(cand.x, tw + 8, cand.align, viewportWidth);
          if (tryReserveLabel(labelBoxes, drawX, cand.y, tw + 8, fontPx + 4, cand.align)) {
            ctx.textAlign = cand.align;
            ctx.lineWidth = isFort ? 3.8 : 3.2;
            ctx.strokeStyle = '#fffdf7';
            ctx.strokeText(lab.text, drawX, cand.y);
            ctx.fillStyle = lab.color;
            ctx.fillText(lab.text, drawX, cand.y);
            break;
          }
        }
      }
      ctx.restore();
    } else {
      const pl = entry.item;
      ctx.save();
      const fontPx = Math.round((pl.isMajor ? 11.5 : 10) * pl.sc);
      ctx.font = `${pl.isMajor ? '800' : '700'} ${fontPx}px "Plus Jakarta Sans", sans-serif`;
      const tw = ctx.measureText(pl.text).width;
      const drawX = clampLabelAnchorX(pl.x, tw + 6, pl.align, viewportWidth);
      if (tryReserveLabel(labelBoxes, drawX, pl.y, tw + 6, fontPx + 4, pl.align)) {
        ctx.textAlign = pl.align;
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = '#ffffff';
        ctx.strokeText(pl.text, drawX, pl.y);
        ctx.fillStyle = '#1e293b';
        ctx.fillText(pl.text, drawX, pl.y);
      }
      ctx.restore();
    }
  }

  void WORLD_UNITS_PER_KM;
}
