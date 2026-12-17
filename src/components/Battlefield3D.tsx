import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Compass, Hand, Orbit, RotateCcw } from 'lucide-react';
import type {
  CampaignScenario,
  LayerVisibility,
  Locale,
  MapScaleMode,
  SimulationSnapshot,
} from '../simulation/types';
import {
  WORLD_UNITS_PER_KM,
  boundsToViewBox,
  projectCoord,
  splitPolylineAtProgress,
  type ViewBoxRect,
} from '../simulation/geo';
import { ROUTE_STYLES } from './mapStyles';
import {
  drawArticulatedSquad3D,
  drawFarmlandAndRoads,
  drawMountainTrees3D,
  drawSandTableBase,
  drawScenarioLabelsOverlay3D,
  drawScenarioObjects3D,
  type LabelBox,
  type Project3DFn,
} from './battlefield3d/drawDiorama';

export interface Battlefield3DHandle {
  zoomBy: (factor: number) => void;
  resetCamera: () => void;
}

interface Battlefield3DProps {
  scenario: CampaignScenario;
  snapshot: SimulationSnapshot;
  locale: Locale;
  scaleMode: MapScaleMode;
  visibility: LayerVisibility;
  selectedUnitId: string;
  isPlaying: boolean;
  onSelectUnit: (unitId: string) => void;
  onToggleScaleMode: (mode: MapScaleMode) => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function clipSegmentToRect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): [number, number, number, number] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const checks: Array<[number, number]> = [
    [-dx, ax - minX],
    [dx, maxX - ax],
    [-dy, ay - minY],
    [dy, maxY - ay],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  return [ax + t0 * dx, ay + t0 * dy, ax + t1 * dx, ay + t1 * dy];
}

function clipPolylineToRect(
  pts: Array<{ x: number; y: number }>,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): Array<Array<{ x: number; y: number }>> {
  const runs: Array<Array<{ x: number; y: number }>> = [];
  let current: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const seg = clipSegmentToRect(
      pts[i].x,
      pts[i].y,
      pts[i + 1].x,
      pts[i + 1].y,
      minX,
      minY,
      maxX,
      maxY
    );
    if (!seg) {
      if (current.length >= 2) runs.push(current);
      current = [];
      continue;
    }
    const [x0, y0, x1, y1] = seg;
    if (current.length === 0) {
      current.push({ x: x0, y: y0 }, { x: x1, y: y1 });
    } else {
      const last = current[current.length - 1];
      if (Math.hypot(last.x - x0, last.y - y0) > 0.5) {
        if (current.length >= 2) runs.push(current);
        current = [{ x: x0, y: y0 }, { x: x1, y: y1 }];
      } else {
        current.push({ x: x1, y: y1 });
      }
    }
  }
  if (current.length >= 2) runs.push(current);
  return runs;
}

const OVERVIEW_STRATEGIC_UNITS = new Set([
  'tay_son_main',
  'tay_son_van_so',
  'tay_son_navy',
  'qing_hq_sun',
]);

type DragMode = 'pan' | 'orbit';

export const Battlefield3D = forwardRef<Battlefield3DHandle, Battlefield3DProps>(
  (
    {
      scenario,
      snapshot,
      locale,
      scaleMode,
      visibility,
      selectedUnitId,
      isPlaying,
      onSelectUnit,
      onToggleScaleMode,
    },
    ref
  ) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const redrawRef = useRef<() => void>(() => {});
    const onSelectUnitRef = useRef(onSelectUnit);
    onSelectUnitRef.current = onSelectUnit;
    const onToggleScaleModeRef = useRef(onToggleScaleMode);
    onToggleScaleModeRef.current = onToggleScaleMode;
    const suppressModeResetRef = useRef(false);

    const [dragMode, setDragMode] = useState<DragMode>('pan');
    const [zoomReadout, setZoomReadout] = useState<number>(1.0);
    const [activeFocusId, setActiveFocusId] = useState<string>('default');

    const dragModeRef = useRef<DragMode>(dragMode);
    dragModeRef.current = dragMode;

    const stateRef = useRef({
      snapshot,
      locale,
      scaleMode,
      visibility,
      selectedUnitId,
      isPlaying,
    });
    stateRef.current = {
      snapshot,
      locale,
      scaleMode,
      visibility,
      selectedUnitId,
      isPlaying,
    };

    const cameraRef = useRef({
      yaw: -0.26,
      pitch: 0.78,
      zoom: 1.0,
      panX: 0,
      panY: 0,
      targetYaw: -0.26,
      targetPitch: 0.78,
      targetZoom: 1.0,
      targetPanX: 0,
      targetPanY: 0,
      baseScale: 1,
      panLimitW: 480,
      panLimitH: 480,
      drag: null as null | {
        mode: DragMode;
        x: number;
        y: number;
        yaw: number;
        pitch: number;
        panX: number;
        panY: number;
      },
    });

    const unitHitsRef = useRef<Array<{ unitId: string; x: number; y: number; r: number }>>([]);

    function syncZoomReadout(nextTargetZoom: number) {
      setZoomReadout(Math.round(nextTargetZoom * 10) / 10);
    }

    function zoomBy(factor: number) {
      const cam = cameraRef.current;
      const next = clamp(cam.targetZoom * factor, 0.6, 36.0);
      cam.targetZoom = next;
      syncZoomReadout(next);
      redrawRef.current();
    }

    function resetCamera() {
      const cam = cameraRef.current;
      cam.targetYaw = -0.26;
      cam.targetPitch = 0.78;
      cam.targetZoom = 1.0;
      cam.targetPanX = 0;
      cam.targetPanY = 0;
      setActiveFocusId('default');
      syncZoomReadout(1.0);
      redrawRef.current();
    }

    function focusOnLocation(locId: string) {
      const loc = scenario.locations.find((l) => l.location_id === locId);
      if (!loc) return;

      const tacticalTargets = new Set(['thang_long', 'ngoc_hoi', 'khuong_thuong']);
      const targetMode: MapScaleMode = tacticalTargets.has(locId) ? 'tactical' : 'overview';

      if (stateRef.current.scaleMode !== targetMode) {
        suppressModeResetRef.current = true;
        onToggleScaleModeRef.current(targetMode);
      }

      const bounds =
        targetMode === 'overview'
          ? { min_lat: 16.05, max_lat: 21.45, min_lng: 104.55, max_lng: 108.55 }
          : { min_lat: 20.12, max_lat: 21.08, min_lng: 105.62, max_lng: 106.06 };
      const canvas = canvasRef.current;
      const aspect = canvas
        ? Math.max(0.75, canvas.clientWidth / Math.max(1, canvas.clientHeight))
        : 1.25;
      const vb = boundsToViewBox(
        bounds.min_lat,
        bounds.max_lat,
        bounds.min_lng,
        bounds.max_lng,
        targetMode === 'overview' ? 24 : 5,
        aspect
      );
      const centerX = vb.x + vb.w / 2;
      const centerY = vb.y + vb.h / 2;
      const pt = projectCoord(loc.coord);

      const cam = cameraRef.current;
      cam.targetPanX = pt.x - centerX;
      cam.targetPanY = pt.y - centerY;
      const desiredWorldWidth = locId === 'thang_long' ? 32 : 38;
      cam.targetZoom =
        targetMode === 'tactical' ? clamp(vb.w / desiredWorldWidth, 1.35, 3.2) : 2.5;
      setActiveFocusId(locId);
      syncZoomReadout(cam.targetZoom);
      redrawRef.current();
    }

    useImperativeHandle(ref, () => ({
      zoomBy,
      resetCamera,
    }));

    // Reset pan offset cleanly when switching Overview <-> Tactical via top toggle bar
    const prevModeRef = useRef<MapScaleMode>(scaleMode);
    useEffect(() => {
      if (prevModeRef.current !== scaleMode) {
        prevModeRef.current = scaleMode;
        if (suppressModeResetRef.current) {
          suppressModeResetRef.current = false;
          return;
        }
        cameraRef.current.targetPanX = 0;
        cameraRef.current.targetPanY = 0;
        cameraRef.current.targetZoom = 1.0;
        setActiveFocusId('default');
        syncZoomReadout(1.0);
        redrawRef.current();
      }
    }, [scaleMode]);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      let width = 0;
      let height = 0;
      let dpr = 1;
      let rafId = 0;
      let animPhase = 0;
      let lastNow = performance.now();
      let lastClockTime = stateRef.current.snapshot.clock_time;
      let smoothVb: ViewBoxRect | null = null;

      const resize = () => {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        width = rect.width;
        height = rect.height;
        dpr = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };

      const draw = (now: number) => {
        rafId = 0;
        const dt = Math.min(0.05, Math.max(0.008, (now - lastNow) / 1000));
        lastNow = now;

        const {
          snapshot: snap,
          locale: loc,
          scaleMode: mode,
          visibility: vis,
          selectedUnitId: selId,
          isPlaying: playing,
        } = stateRef.current;

        const clockDelta = Math.abs(snap.clock_time - lastClockTime);
        lastClockTime = snap.clock_time;
        if (playing) {
          animPhase += dt;
        } else if (clockDelta > 0.001) {
          animPhase += Math.min(0.2, clockDelta * 0.45);
        }

        if (!width || !height) {
          resize();
          if (!width || !height) return;
        }

        const cam = cameraRef.current;
        const bounds =
          mode === 'overview'
            ? { min_lat: 16.05, max_lat: 21.45, min_lng: 104.55, max_lng: 108.55 }
            : { min_lat: 20.12, max_lat: 21.08, min_lng: 105.62, max_lng: 106.06 };

        const aspect = Math.max(0.75, width / Math.max(1, height));
        const targetVb = boundsToViewBox(
          bounds.min_lat,
          bounds.max_lat,
          bounds.min_lng,
          bounds.max_lng,
          mode === 'overview' ? 24 : 5,
          aspect
        );

        let isAnimatingCam = false;
        if (!smoothVb) {
          smoothVb = { ...targetVb };
        } else {
          const vbDiff =
            Math.abs(targetVb.x - smoothVb.x) +
            Math.abs(targetVb.y - smoothVb.y) +
            Math.abs(targetVb.w - smoothVb.w) +
            Math.abs(targetVb.h - smoothVb.h);
          if (vbDiff > 0.5) {
            const alpha = 1 - Math.exp(-dt * 8);
            smoothVb = {
              x: smoothVb.x + (targetVb.x - smoothVb.x) * alpha,
              y: smoothVb.y + (targetVb.y - smoothVb.y) * alpha,
              w: smoothVb.w + (targetVb.w - smoothVb.w) * alpha,
              h: smoothVb.h + (targetVb.h - smoothVb.h) * alpha,
            };
            isAnimatingCam = true;
          } else {
            smoothVb = { ...targetVb };
          }
        }

        // Smooth camera zoom, pan, and orbit interpolation
        const camLerp = 1 - Math.exp(-dt * 10);
        const camDiff =
          Math.abs(cam.targetZoom - cam.zoom) +
          Math.abs(cam.targetYaw - cam.yaw) * 4 +
          Math.abs(cam.targetPitch - cam.pitch) * 4 +
          (Math.abs(cam.targetPanX - cam.panX) + Math.abs(cam.targetPanY - cam.panY)) /
            Math.max(1, smoothVb.w);
        if (camDiff > 0.008 && cam.drag === null) {
          cam.zoom += (cam.targetZoom - cam.zoom) * camLerp;
          cam.yaw += (cam.targetYaw - cam.yaw) * camLerp;
          cam.pitch += (cam.targetPitch - cam.pitch) * camLerp;
          cam.panX += (cam.targetPanX - cam.panX) * camLerp;
          cam.panY += (cam.targetPanY - cam.panY) * camLerp;
          isAnimatingCam = true;
        } else if (cam.drag === null) {
          cam.zoom = cam.targetZoom;
          cam.yaw = cam.targetYaw;
          cam.pitch = cam.targetPitch;
          cam.panX = cam.targetPanX;
          cam.panY = cam.targetPanY;
        }

        const vb = smoothVb;
        cam.panLimitW = vb.w * 0.55;
        cam.panLimitH = vb.h * 0.55;
        const centerX = vb.x + vb.w / 2 + cam.panX;
        const centerY = vb.y + vb.h / 2 + cam.panY;
        const baseFitScale = (Math.min(width, height * 1.15) / vb.w) * 0.92;
        const baseScale = baseFitScale * cam.zoom;
        cam.baseScale = baseScale;
        const reliefHeightScale = vb.w * 0.125;
        // Keep text & soldier figures crisp and uncrowded across zoom levels while 3D forts scale naturally with world geometry
        const uiSpriteScale = clamp(((baseFitScale * vb.w) / 760) * Math.pow(cam.zoom, 0.2), 0.85, 1.35);

        const terrainZ = (wx: number, wy: number): number => {
          const nx = (wx - vb.x) / vb.w;
          const ny = (wy - vb.y) / vb.h;
          let z =
            0.04 +
            0.016 * Math.sin(nx * 12) * Math.cos(ny * 10) +
            0.01 * Math.sin((nx + ny) * 9);
          if (mode === 'overview') {
            const westSlope = Math.max(0, 0.45 - nx);
            z += westSlope * 1.5;
            const tamDiep = Math.exp(-(((nx - 0.38) / 0.14) ** 2 + ((ny - 0.25) / 0.1) ** 2));
            z += tamDiep * 0.42;
          } else {
            const westHills = Math.max(0, 0.28 - nx);
            z += westHills * 1.2;
            const ridge = Math.exp(-(((nx - 0.18) / 0.18) ** 2 + ((ny - 0.35) / 0.25) ** 2));
            z += ridge * 0.4;
          }
          return Math.max(0, z * reliefHeightScale);
        };

        const proj: Project3DFn = (wx: number, wy: number, wz = 0) => {
          const dx = wx - centerX;
          const dy = wy - centerY;
          const co = Math.cos(cam.yaw);
          const si = Math.sin(cam.yaw);
          const rx = dx * co - dy * si;
          const ry = dx * si + dy * co;
          const cp = Math.cos(cam.pitch);
          const sp = Math.sin(cam.pitch);
          return {
            x: width * 0.5 + rx * baseScale,
            y: height * 0.52 + (ry * sp - wz * cp) * baseScale,
            depth: ry * cp + wz * sp,
            s: uiSpriteScale,
          };
        };

        // Tactical command room backdrop framing the physical sand-table diorama
        ctx.clearRect(0, 0, width, height);
        const bg = ctx.createRadialGradient(
          width * 0.5,
          height * 0.42,
          width * 0.12,
          width * 0.5,
          height * 0.5,
          Math.max(width, height) * 0.85
        );
        bg.addColorStop(0, '#cadbe0');
        bg.addColorStop(0.55, '#9ab2b3');
        bg.addColorStop(1, '#313a36');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);

        // 1. Sculpted 3D Sand-Table plinth skirts (cutaway sides)
        drawSandTableBase(ctx, vb, terrainZ, proj, reliefHeightScale);

        // 2. Elevated 3D Terrain Mesh
        const cols = 22;
        const rows = 18;
        const stepX = vb.w / cols;
        const stepY = vb.h / rows;
        const tris: Array<{ pts: Array<{ x: number; y: number }>; depth: number; hNorm: number }> = [];

        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const x0 = vb.x + c * stepX;
            const y0 = vb.y + r * stepY;
            const x1 = x0 + stepX;
            const y1 = y0 + stepY;
            const z00 = terrainZ(x0, y0);
            const z10 = terrainZ(x1, y0);
            const z11 = terrainZ(x1, y1);
            const z01 = terrainZ(x0, y1);

            const p00 = proj(x0, y0, z00);
            const p10 = proj(x1, y0, z10);
            const p11 = proj(x1, y1, z11);
            const p01 = proj(x0, y1, z01);

            tris.push({
              pts: [p00, p10, p11],
              depth: (p00.depth + p10.depth + p11.depth) / 3,
              hNorm: clamp((z00 + z10 + z11) / (3 * reliefHeightScale), 0, 1),
            });
            tris.push({
              pts: [p00, p11, p01],
              depth: (p00.depth + p11.depth + p01.depth) / 3,
              hNorm: clamp((z00 + z11 + z01) / (3 * reliefHeightScale), 0, 1),
            });
          }
        }

        tris.sort((a, b) => a.depth - b.depth);
        for (const tri of tris) {
          const minTriX = Math.min(tri.pts[0].x, tri.pts[1].x, tri.pts[2].x);
          const maxTriX = Math.max(tri.pts[0].x, tri.pts[1].x, tri.pts[2].x);
          const minTriY = Math.min(tri.pts[0].y, tri.pts[1].y, tri.pts[2].y);
          const maxTriY = Math.max(tri.pts[0].y, tri.pts[1].y, tri.pts[2].y);
          if (maxTriX < -20 || minTriX > width + 20 || maxTriY < -20 || minTriY > height + 20) {
            continue;
          }
          ctx.beginPath();
          ctx.moveTo(tri.pts[0].x, tri.pts[0].y);
          ctx.lineTo(tri.pts[1].x, tri.pts[1].y);
          ctx.lineTo(tri.pts[2].x, tri.pts[2].y);
          ctx.closePath();
          if (vis.terrain) {
            const rr = Math.round(224 - tri.hNorm * 56);
            const gg = Math.round(235 - tri.hNorm * 36);
            const bb = Math.round(194 - tri.hNorm * 38);
            ctx.fillStyle = `rgb(${rr},${gg},${bb})`;
          } else {
            ctx.fillStyle = '#e7ecd8';
          }
          ctx.fill();
          ctx.strokeStyle = 'rgba(116, 140, 100, 0.16)';
          ctx.lineWidth = 0.6;
          ctx.stroke();
        }

        // Clip ground-projected water, marshes, fields, and roads neatly to the sand-table footprint
        const slabCorners = [
          proj(vb.x, vb.y, terrainZ(vb.x, vb.y)),
          proj(vb.x + vb.w, vb.y, terrainZ(vb.x + vb.w, vb.y)),
          proj(vb.x + vb.w, vb.y + vb.h, terrainZ(vb.x + vb.w, vb.y + vb.h)),
          proj(vb.x, vb.y + vb.h, terrainZ(vb.x, vb.y + vb.h)),
        ];
        ctx.save();
        ctx.beginPath();
        slabCorners.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.closePath();
        ctx.clip();

        // 3. Real East Sea / Gulf of Tonkin coastline (skip when zoomed inland outside sea bounds)
        const cMinX = vb.x - vb.w * 0.25;
        const cMinY = vb.y - vb.h * 0.25;
        const cMaxX = vb.x + vb.w * 1.25;
        const cMaxY = vb.y + vb.h * 1.25;

        for (const sea of scenario.terrain.filter((f) => f.category === 'sea')) {
          const wPts = sea.coords.map((co) => projectCoord(co));
          let sMinX = Infinity, sMaxX = -Infinity, sMinY = Infinity, sMaxY = -Infinity;
          for (const wp of wPts) {
            if (wp.x < sMinX) sMinX = wp.x;
            if (wp.x > sMaxX) sMaxX = wp.x;
            if (wp.y < sMinY) sMinY = wp.y;
            if (wp.y > sMaxY) sMaxY = wp.y;
          }
          if (sMaxX < cMinX || sMinX > cMaxX || sMaxY < cMinY || sMinY > cMaxY) continue;
          const pts = wPts.map((w) => proj(w.x, w.y, 0.1));
          if (pts.length < 3) continue;
          ctx.save();
          ctx.beginPath();
          pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.closePath();
          ctx.fillStyle = 'rgba(174, 218, 238, 0.94)';
          ctx.fill();
          ctx.strokeStyle = '#6ca7c6';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }

        // 4. Farmland patches, Mandarin Road ribbon & village huts
        if (vis.terrain) {
          drawFarmlandAndRoads(ctx, scenario, vb, mode, cam.zoom, terrainZ, proj);
        }

        // 5. Marshes & Lakes
        if (vis.terrain) {
          for (const feat of scenario.terrain.filter((f) => f.category === 'marsh_lake')) {
            const wPts = feat.coords.map((co) => projectCoord(co));
            let mMinX = Infinity, mMaxX = -Infinity, mMinY = Infinity, mMaxY = -Infinity;
            for (const wp of wPts) {
              if (wp.x < mMinX) mMinX = wp.x;
              if (wp.x > mMaxX) mMaxX = wp.x;
              if (wp.y < mMinY) mMinY = wp.y;
              if (wp.y > mMaxY) mMaxY = wp.y;
            }
            if (mMaxX < cMinX || mMinX > cMaxX || mMaxY < cMinY || mMinY > cMaxY) continue;
            const pts = wPts.map((w) => proj(w.x, w.y, terrainZ(w.x, w.y) + reliefHeightScale * 0.02));
            if (pts.length < 3) continue;
            ctx.beginPath();
            pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
            ctx.closePath();
            ctx.fillStyle = 'rgba(130, 189, 200, 0.8)';
            ctx.fill();
            ctx.strokeStyle = '#4e8994';
            ctx.lineWidth = 1.4;
            ctx.stroke();
          }
        }

        // 6. Rivers (clipped to sand-table slab so offscreen paths don't bloat software rasterization)
        if (vis.rivers) {
          for (const river of scenario.terrain.filter((f) => f.category === 'river')) {
            const runs = clipPolylineToRect(river.coords.map(projectCoord), cMinX, cMinY, cMaxX, cMaxY);
            const rw = Math.max(4, Math.min(56, (river.width_km ?? 0.9) * WORLD_UNITS_PER_KM * baseScale * 0.95));
            for (const run of runs) {
              const pts = run.map((w) => proj(w.x, w.y, terrainZ(w.x, w.y) + reliefHeightScale * 0.03));
              if (pts.length < 2) continue;
              ctx.save();
              ctx.beginPath();
              pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
              ctx.strokeStyle = '#4b92b8';
              ctx.lineWidth = rw + 2.4;
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              ctx.stroke();
              ctx.strokeStyle = '#8ad0eb';
              ctx.lineWidth = rw;
              ctx.stroke();
              ctx.restore();
            }
          }
        }
        ctx.restore(); // End terrain slab clip

        // 7. Layered Conifer Clusters on forested terrain
        if (vis.terrain) {
          drawMountainTrees3D(ctx, scenario, vb, terrainZ, proj);
        }

        // 8. Tactical Routes & Arrows (clipped cleanly to slab bounds; 1:1 synced with Legend & SimulationSnapshot)
        if (vis.routes) {
          for (const rSnap of snap.routes) {
            if (rSnap.visibility === 'future') continue;
            const style = ROUTE_STYLES[rSnap.route.semantic_type];
            const { completed, upcoming } = splitPolylineAtProgress(
              rSnap.route.waypoints,
              rSnap.visibility === 'completed' ? 1 : rSnap.completed_progress
            );

            const mapPts = (arr: Array<{ x: number; y: number }>) =>
              arr.map((pt) => proj(pt.x, pt.y, terrainZ(pt.x, pt.y) + reliefHeightScale * 0.055));

            const arrowScale = clamp(Math.sqrt(cam.zoom), 0.95, 1.35);

            const upcRuns = clipPolylineToRect(upcoming, cMinX, cMinY, cMaxX, cMaxY);
            for (const run of upcRuns) {
              const upc3D = mapPts(run);
              if (upc3D.length < 2) continue;
              ctx.save();
              ctx.beginPath();
              upc3D.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
              ctx.strokeStyle = style.color;
              ctx.globalAlpha = 0.34;
              ctx.lineWidth = style.strokeWidth * 0.85 * arrowScale;
              ctx.setLineDash([5, 6]);
              ctx.stroke();
              ctx.restore();
            }

            const compRuns = clipPolylineToRect(completed, cMinX, cMinY, cMaxX, cMaxY);
            for (const run of compRuns) {
              const comp3D = mapPts(run);
              if (comp3D.length < 2) continue;
              ctx.save();
              ctx.beginPath();
              comp3D.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
              ctx.globalAlpha = rSnap.visibility === 'active' ? 1 : 0.5;
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = (style.strokeWidth + 2.4) * arrowScale;
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              ctx.stroke();

              ctx.strokeStyle = style.color;
              ctx.lineWidth = style.strokeWidth * arrowScale;
              if (style.dashArray) {
                ctx.setLineDash(style.dashArray.split(' ').map(Number));
              }
              ctx.stroke();
              ctx.restore();
            }

            // Draw directional arrowhead at the tip of completed route if visible inside sand-table bounds
            if (completed.length >= 2) {
              const tipWorld = completed[completed.length - 1];
              if (tipWorld.x >= cMinX && tipWorld.x <= cMaxX && tipWorld.y >= cMinY && tipWorld.y <= cMaxY) {
                const prevWorld = completed[completed.length - 2];
                const b = proj(tipWorld.x, tipWorld.y, terrainZ(tipWorld.x, tipWorld.y) + reliefHeightScale * 0.055);
                const a = proj(prevWorld.x, prevWorld.y, terrainZ(prevWorld.x, prevWorld.y) + reliefHeightScale * 0.055);
                const ang = Math.atan2(b.y - a.y, b.x - a.x);
                ctx.save();
                ctx.globalAlpha = rSnap.visibility === 'active' ? 1 : 0.5;
                ctx.translate(b.x, b.y);
                ctx.rotate(ang);
                ctx.scale(arrowScale, arrowScale);
                ctx.fillStyle = style.arrowhead === 'hollow' ? '#ffffff' : style.color;
                ctx.strokeStyle = style.arrowhead === 'hollow' ? style.color : '#ffffff';
                ctx.lineWidth = 1.6;
                ctx.beginPath();
                if (style.arrowhead === 'chevron') {
                  ctx.moveTo(-12, -6.5);
                  ctx.lineTo(0, 0);
                  ctx.lineTo(-12, 6.5);
                  ctx.strokeStyle = style.color;
                  ctx.lineWidth = 2.6;
                  ctx.stroke();
                } else {
                  ctx.moveTo(0, 0);
                  ctx.lineTo(-14, -7);
                  ctx.lineTo(-10, 0);
                  ctx.lineTo(-14, 7);
                  ctx.closePath();
                  ctx.fill();
                  ctx.stroke();
                }
                ctx.restore();
              }
            }
          }
        }

        // Pre-compute visible 3D squad coordinates & reserve their badge rectangles so fort/place labels never collide with units
        const squadRenderList: Array<{
          unit: SimulationSnapshot['units'][number];
          wx: number;
          wy: number;
          wz: number;
        }> = [];
        const unitLabelReservations: LabelBox[] = [];

        if (vis.units) {
          const visibleUnits = snap.units.filter((unit) => {
            if (mode === 'tactical' || cam.zoom >= 3.2) return true;
            return OVERVIEW_STRATEGIC_UNITS.has(unit.unit_id) || unit.unit_id === selId;
          });

          const effectiveSpan = vb.w / Math.max(1, cam.zoom);
          const worldSep = clamp(effectiveSpan * 0.025, 2.2, 22);
          for (const unit of visibleUnits) {
            const w = projectCoord(unit.current_position);
            if (w.x < vb.x || w.x > vb.x + vb.w || w.y < vb.y || w.y > vb.y + vb.h) continue;
            const wz = terrainZ(w.x, w.y);

            const atThangLong = unit.current_position.lat > 21.02 && unit.current_position.lng < 105.87;
            const atPhuXuan = unit.current_position.lat < 16.52 && unit.state === 'DEPLOY';
            let wx = w.x;
            let wy = w.y;
            if (unit.unit_id === 'qing_hq_sun' && atThangLong && unit.state === 'HOLD') {
              wx += worldSep * 1.15;
              wy += worldSep * 0.65;
            } else if (unit.unit_id === 'tay_son_van_so' && atThangLong && unit.state === 'HOLD') {
              wx -= worldSep * 1.15;
              wy += worldSep * 0.65;
            } else if (unit.unit_id === 'tay_son_main' && atPhuXuan) {
              wx -= worldSep * 0.75;
            } else if (unit.unit_id === 'tay_son_navy' && atPhuXuan) {
              wx += worldSep * 0.75;
              wy += worldSep * 0.35;
            } else if (unit.state === 'HOLD' && (mode === 'tactical' || cam.zoom >= 2.6)) {
              wy += worldSep * 0.85;
            }

            squadRenderList.push({ unit, wx, wy, wz });
          }

          squadRenderList.sort((a, b) => proj(a.wx, a.wy, a.wz).depth - proj(b.wx, b.wy, b.wz).depth);
          for (const item of squadRenderList) {
            const p = proj(item.wx, item.wy, item.wz);
            const usc = p.s * 0.88;
            unitLabelReservations.push({
              x1: p.x - 16 * usc,
              y1: p.y - 36 * usc,
              x2: p.x + 16 * usc,
              y2: p.y + 8 * usc,
            });
          }
        }

        // 9. Extruded 3D Citadels, Forts, Bridges & Pins
        const labelLayerData = drawScenarioObjects3D(
          ctx,
          scenario,
          snap,
          vb,
          mode,
          cam.zoom,
          vis,
          loc,
          terrainZ,
          proj,
          animPhase
        );

        // 10. Articulated 3D Soldier Squads driven strictly by SimulationSnapshot
        const squadAndLabelBoxes: LabelBox[] = [...unitLabelReservations];
        const nextHits: Array<{ unitId: string; x: number; y: number; r: number }> = [];
        for (const item of squadRenderList) {
          nextHits.push(
            drawArticulatedSquad3D(
              ctx,
              proj,
              item.unit,
              item.wx,
              item.wy,
              item.wz,
              item.unit.unit_id === selId,
              mode,
              cam.zoom,
              animPhase,
              squadAndLabelBoxes
            )
          );
        }
        unitHitsRef.current = nextHits;

        // 11. Top-layer Landmark & Fort Labels (always crisp above buildings & squad bodies, avoiding unit badges)
        drawScenarioLabelsOverlay3D(
          ctx,
          labelLayerData,
          snap,
          vis,
          squadAndLabelBoxes,
          width
        );

        if (playing || cam.drag !== null || isAnimatingCam) {
          rafId = requestAnimationFrame(draw);
        }
      };

      const scheduleDraw = () => {
        if (!rafId) {
          rafId = requestAnimationFrame(draw);
        }
      };
      redrawRef.current = scheduleDraw;

      const ro = new ResizeObserver(() => {
        resize();
        scheduleDraw();
      });
      ro.observe(canvas);
      resize();
      scheduleDraw();

      return () => {
        if (rafId) cancelAnimationFrame(rafId);
        ro.disconnect();
      };
    }, [scenario]);

    useEffect(() => {
      redrawRef.current();
    }, [snapshot, locale, scaleMode, visibility, selectedUnitId, isPlaying]);

    function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;

      for (const hit of unitHitsRef.current) {
        if (Math.hypot(px - hit.x, py - hit.y) <= hit.r) {
          onSelectUnitRef.current(hit.unitId);
          return;
        }
      }

      const modeForDrag: DragMode =
        e.shiftKey || e.button === 2 ? 'orbit' : dragModeRef.current;
      const cam = cameraRef.current;
      cam.drag = {
        mode: modeForDrag,
        x: e.clientX,
        y: e.clientY,
        yaw: cam.yaw,
        pitch: cam.pitch,
        panX: cam.panX,
        panY: cam.panY,
      };
      canvas.setPointerCapture(e.pointerId);
      redrawRef.current();
    }

    function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
      const cam = cameraRef.current;
      const d = cam.drag;
      if (!d) return;

      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;

      if (d.mode === 'orbit') {
        cam.yaw = d.yaw + dx * 0.006;
        cam.pitch = clamp(d.pitch + dy * 0.004, 0.42, 1.28);
        cam.targetYaw = cam.yaw;
        cam.targetPitch = cam.pitch;
      } else {
        // Screen drag -> inverse 2D rotation into CRS world pan coordinates
        const scale = Math.max(0.25, cam.baseScale);
        const sp = Math.max(0.35, Math.sin(cam.pitch));
        const sx = -dx / scale;
        const sy = -dy / (scale * sp);
        const co = Math.cos(cam.yaw);
        const si = Math.sin(cam.yaw);
        const worldDx = sx * co + sy * si;
        const worldDy = -sx * si + sy * co;
        cam.panX = clamp(d.panX + worldDx, -cam.panLimitW, cam.panLimitW);
        cam.panY = clamp(d.panY + worldDy, -cam.panLimitH, cam.panLimitH);
        cam.targetPanX = cam.panX;
        cam.targetPanY = cam.panY;
        setActiveFocusId('custom');
      }
      redrawRef.current();
    }

    function handlePointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
      cameraRef.current.drag = null;
      try {
        canvasRef.current?.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      redrawRef.current();
    }

    function handleWheel(e: React.WheelEvent<HTMLCanvasElement>) {
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1.15 : 0.87);
    }

    const quickSpots: Array<{ id: string; label: { en: string; vi: string } }> = [
      { id: 'thang_long', label: { en: 'Thang Long Citadel', vi: 'Thành Thăng Long' } },
      { id: 'ngoc_hoi', label: { en: 'Ngoc Hoi Fort', vi: 'Đồn Ngọc Hồi' } },
      { id: 'khuong_thuong', label: { en: 'Dong Da Fort', vi: 'Đồn Đống Đa' } },
      { id: 'tam_diep', label: { en: 'Tam Diep Pass', vi: 'Tam Điệp' } },
      { id: 'phu_xuan', label: { en: 'Phu Xuan', vi: 'Phú Xuân' } },
    ];

    return (
      <div className="relative flex-1 min-h-0 overflow-hidden bg-[#2b3431]">
        <canvas
          ref={canvasRef}
          data-testid="battlefield-3d-canvas"
          data-scale-mode={scaleMode}
          data-zoom={zoomReadout.toFixed(1)}
          data-thang-long-status={snapshot.thang_long_status}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          aria-label={locale === 'en' ? '3D Isometric RTS Battlefield' : 'Sa bàn 3D RTS'}
          className={`h-full w-full touch-none ${
            dragMode === 'orbit' ? 'cursor-move' : 'cursor-grab active:cursor-grabbing'
          }`}
        />

        {/* Top-left Quick Location Focus Jumps for clear inspection of forts & cities */}
        <div
          role="group"
          aria-label={locale === 'en' ? 'Focus 3D Location' : 'Phóng tới địa điểm'}
          className="pointer-events-auto absolute left-3 top-3 flex max-w-[calc(100%-80px)] flex-wrap items-center gap-1 rounded-md border border-stone-400/80 bg-[#FAF7F0]/95 p-1 shadow-xs"
        >
          <button
            type="button"
            onClick={resetCamera}
            className={`rounded px-2 py-1 text-[11px] font-semibold transition-colors ${
              activeFocusId === 'default'
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:bg-stone-200/70'
            }`}
          >
            {locale === 'en' ? 'Full Table' : 'Toàn bàn'}
          </button>
          {quickSpots.map((spot) => (
            <button
              key={spot.id}
              type="button"
              data-testid={`focus-3d-${spot.id}`}
              onClick={() => focusOnLocation(spot.id)}
              className={`rounded px-2 py-1 text-[11px] font-semibold transition-colors ${
                activeFocusId === spot.id
                  ? 'bg-rose-800 text-white'
                  : 'text-slate-700 hover:bg-stone-200/70'
              }`}
            >
              {spot.label[locale]}
            </button>
          ))}
        </div>

        {/* Top-right North Compass & Zoom Level Indicator */}
        <div className="pointer-events-none absolute right-3 top-3 flex flex-col items-end gap-1.5">
          <div className="flex items-center gap-2 rounded border border-stone-300/90 bg-white/95 px-2.5 py-1 text-slate-800 shadow-xs">
            <Compass className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
            <span className="font-mono-tabular text-[11px] font-bold">
              Zoom {zoomReadout.toFixed(1)}×
            </span>
          </div>
        </div>

        {/* Bottom Interactive Drag Mode + Zoom Reset Controls */}
        <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label={locale === 'en' ? '3D Drag Mode' : 'Chế độ kéo chuột 3D'}
            className="pointer-events-auto inline-flex items-center gap-0.5 rounded-md border border-stone-300 bg-white/95 p-0.5 shadow-xs"
          >
            <button
              type="button"
              data-testid="3d-drag-pan"
              aria-pressed={dragMode === 'pan'}
              onClick={() => setDragMode('pan')}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold ${
                dragMode === 'pan' ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-stone-100'
              }`}
            >
              <Hand className="h-3 w-3" aria-hidden="true" />
              <span>{locale === 'en' ? 'Pan Map' : 'Kéo bản đồ'}</span>
            </button>
            <button
              type="button"
              data-testid="3d-drag-orbit"
              aria-pressed={dragMode === 'orbit'}
              onClick={() => setDragMode('orbit')}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold ${
                dragMode === 'orbit'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-700 hover:bg-stone-100'
              }`}
            >
              <Orbit className="h-3 w-3" aria-hidden="true" />
              <span>{locale === 'en' ? 'Orbit Angle' : 'Xoay góc 3D'}</span>
            </button>
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5">
            <span className="hidden md:inline rounded border border-stone-300 bg-white/95 px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow-xs">
              {locale === 'en'
                ? 'Scroll to zoom · Shift+Drag to orbit · Click squad'
                : 'Cuộn để phóng · Giữ Shift+Kéo để xoay · Nhấn đội quân'}
            </span>
            <button
              type="button"
              onClick={resetCamera}
              className="inline-flex items-center gap-1.5 rounded border border-stone-300 bg-white/95 px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-stone-100 shadow-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{locale === 'en' ? 'Reset 3D' : 'Đặt lại 3D'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
);

Battlefield3D.displayName = 'Battlefield3D';
