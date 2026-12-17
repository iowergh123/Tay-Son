import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Map as MapIcon, Maximize2, Minimize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import type {
  CampaignScenario,
  DerivedRouteSnapshot,
  DerivedUnitSnapshot,
  LayerVisibility,
  Locale,
  MapScaleMode,
  SimulationSnapshot,
} from '../simulation/types';
import {
  WORLD_UNITS_PER_KM,
  boundsToViewBox,
  pointsToSvgPath,
  projectCoord,
  splitPolylineAtProgress,
  type ViewBoxRect,
} from '../simulation/geo';
import { ROUTE_STYLES, UNIT_STATE_META, renderArrowheadShape, t } from './mapStyles';
import { Battlefield3D, type Battlefield3DHandle } from './Battlefield3D';

interface CampaignMapProps {
  scenario: CampaignScenario;
  snapshot: SimulationSnapshot;
  locale: Locale;
  scaleMode: MapScaleMode;
  is3DMode: boolean;
  isPlaying: boolean;
  visibility: LayerVisibility;
  selectedUnitId: string;
  selectedRouteId: string | null;
  isFocusMode: boolean;
  onSelectUnit: (unitId: string) => void;
  onSelectRoute: (routeId: string | null) => void;
  onToggleScaleMode: (mode: MapScaleMode) => void;
  onToggle3DMode: (next3D: boolean) => void;
  onToggleFocusMode: () => void;
}

const OVERVIEW_BOUNDS = {
  minLat: 16.05,
  maxLat: 21.45,
  minLng: 104.55,
  maxLng: 108.55,
};

const DEFAULT_TACTICAL_BOUNDS = {
  min_lat: 20.12,
  max_lat: 21.08,
  min_lng: 105.62,
  max_lng: 106.06,
};

function computeNiceScaleKm(viewBoxWidthWorld: number): { km: number; worldLen: number } {
  const totalKm = viewBoxWidthWorld / WORLD_UNITS_PER_KM;
  const targetKm = totalKm * 0.16;
  const steps = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 150, 200];
  let best = steps[0];
  for (const s of steps) {
    if (s <= targetKm * 1.25) best = s;
  }
  return { km: best, worldLen: best * WORLD_UNITS_PER_KM };
}

function getSegmentAngle(pts: Array<{ x: number; y: number }>): { tipX: number; tipY: number; angleDeg: number } | null {
  if (pts.length < 2) return null;
  const tip = pts[pts.length - 1];
  let prev = pts[pts.length - 2];
  for (let i = pts.length - 2; i >= 0; i--) {
    const d = Math.hypot(tip.x - pts[i].x, tip.y - pts[i].y);
    if (d > 0.001) {
      prev = pts[i];
      break;
    }
  }
  const angleDeg = (Math.atan2(tip.y - prev.y, tip.x - prev.x) * 180) / Math.PI;
  return { tipX: tip.x, tipY: tip.y, angleDeg };
}

export const CampaignMap: React.FC<CampaignMapProps> = ({
  scenario,
  snapshot,
  locale,
  scaleMode,
  is3DMode,
  isPlaying,
  visibility,
  selectedUnitId,
  selectedRouteId,
  isFocusMode,
  onSelectUnit,
  onSelectRoute,
  onToggleScaleMode,
  onToggle3DMode,
  onToggleFocusMode,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const threeDRef = useRef<Battlefield3DHandle | null>(null);
  const [stageAspect, setStageAspect] = useState(1.25);

  const baseViewBox = useMemo<ViewBoxRect>(() => {
    if (scaleMode === 'overview') {
      return boundsToViewBox(
        OVERVIEW_BOUNDS.minLat,
        OVERVIEW_BOUNDS.maxLat,
        OVERVIEW_BOUNDS.minLng,
        OVERVIEW_BOUNDS.maxLng,
        24,
        stageAspect
      );
    }
    return boundsToViewBox(
      DEFAULT_TACTICAL_BOUNDS.min_lat,
      DEFAULT_TACTICAL_BOUNDS.max_lat,
      DEFAULT_TACTICAL_BOUNDS.min_lng,
      DEFAULT_TACTICAL_BOUNDS.max_lng,
      4.5,
      stageAspect
    );
  }, [scaleMode, stageAspect]);

  const [viewBox, setViewBox] = useState<ViewBoxRect>(baseViewBox);
  const viewBoxRef = useRef<ViewBoxRect>(baseViewBox);
  viewBoxRef.current = viewBox;
  const camRafRef = useRef<number | null>(null);
  const prevAspectRef = useRef<number>(stageAspect);
  const isFirstMountRef = useRef<boolean>(true);
  const dragRef = useRef<{
    clientX: number;
    clientY: number;
    startVb: ViewBoxRect;
    scaleX: number;
    scaleY: number;
  } | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  function cancelCameraTween() {
    if (camRafRef.current !== null) {
      cancelAnimationFrame(camRafRef.current);
      camRafRef.current = null;
    }
  }

  useEffect(() => {
    return () => cancelCameraTween();
  }, []);

  // Smoothly morph camera framing when switching Overview <-> Tactical or active event focus changes
  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      setViewBox(baseViewBox);
      return;
    }
    if (Math.abs(stageAspect - prevAspectRef.current) > 0.002) {
      prevAspectRef.current = stageAspect;
      cancelCameraTween();
      setViewBox(baseViewBox);
      return;
    }

    const startVb = viewBoxRef.current;
    const dw = Math.abs(baseViewBox.w - startVb.w);
    const dx = Math.abs(baseViewBox.x - startVb.x);
    const dy = Math.abs(baseViewBox.y - startVb.y);
    if (dw < 0.25 && dx < 0.25 && dy < 0.25) {
      setViewBox(baseViewBox);
      return;
    }

    cancelCameraTween();
    const durationMs = 720;
    const startTs = performance.now();

    const tickCam = (now: number) => {
      const u = Math.min(1, (now - startTs) / durationMs);
      const ease = 1 - Math.pow(1 - u, 3);
      setViewBox({
        x: startVb.x + (baseViewBox.x - startVb.x) * ease,
        y: startVb.y + (baseViewBox.y - startVb.y) * ease,
        w: startVb.w + (baseViewBox.w - startVb.w) * ease,
        h: startVb.h + (baseViewBox.h - startVb.h) * ease,
      });
      if (u < 1) {
        camRafRef.current = requestAnimationFrame(tickCam);
      } else {
        camRafRef.current = null;
      }
    };

    camRafRef.current = requestAnimationFrame(tickCam);
  }, [baseViewBox, stageAspect]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setStageAspect(width / height);
        }
      }
    });
    ro.observe(svg);
    return () => ro.disconnect();
  }, []);

  // Uniform scale factor keeping symbols/strokes crisp in CSS pixels across Overview and Tactical zoom
  const s = Math.max(0.01, Math.min(1.8, viewBox.w / 860));
  const isTacticalZoom = scaleMode === 'tactical' || viewBox.w < 360;

  const scaleBar = useMemo(() => computeNiceScaleKm(viewBox.w), [viewBox.w]);

  const selectedRouteObj: DerivedRouteSnapshot | undefined = useMemo(() => {
    if (selectedRouteId) {
      return snapshot.routes.find((r) => r.route.route_id === selectedRouteId);
    }
    const unit = snapshot.units.find((u) => u.unit_id === selectedUnitId);
    if (unit?.route_id) {
      return snapshot.routes.find((r) => r.route.route_id === unit.route_id);
    }
    return undefined;
  }, [selectedRouteId, selectedUnitId, snapshot.routes, snapshot.units]);

  function zoomBy(factor: number, centerWorldX = viewBox.x + viewBox.w / 2, centerWorldY = viewBox.y + viewBox.h / 2) {
    cancelCameraTween();
    const minW = 9.3;
    const maxW = 1400;
    const nextW = Math.max(minW, Math.min(maxW, viewBox.w * factor));
    const nextH = nextW / stageAspect;
    const rx = (centerWorldX - viewBox.x) / viewBox.w;
    const ry = (centerWorldY - viewBox.y) / viewBox.h;
    setViewBox({
      x: centerWorldX - rx * nextW,
      y: centerWorldY - ry * nextH,
      w: nextW,
      h: nextH,
    });
  }

  function handlePointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return;
    const target = e.target as Element | null;
    if (target?.closest('[data-interactive="true"]')) return;
    cancelCameraTween();
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    dragRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startVb: viewBox,
      scaleX: viewBox.w / Math.max(1, rect.width),
      scaleY: viewBox.h / Math.max(1, rect.height),
    };
    setIsPanning(true);
    svg.setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const d = dragRef.current;
    if (!d) return;
    const dx = (e.clientX - d.clientX) * d.scaleX;
    const dy = (e.clientY - d.clientY) * d.scaleY;
    setViewBox({
      ...d.startVb,
      x: d.startVb.x - dx,
      y: d.startVb.y - dy,
    });
  }

  function handlePointerUp(e: React.PointerEvent<SVGSVGElement>) {
    if (dragRef.current) {
      dragRef.current = null;
      setIsPanning(false);
      try {
        svgRef.current?.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if already released
      }
    }
  }

  function handleWheel(e: React.WheelEvent<SVGSVGElement>) {
    e.preventDefault();
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ry = (e.clientY - rect.top) / Math.max(1, rect.height);
    const worldX = viewBox.x + rx * viewBox.w;
    const worldY = viewBox.y + ry * viewBox.h;
    zoomBy(e.deltaY < 0 ? 0.86 : 1.16, worldX, worldY);
  }

  // Latitude & longitude graticule lines for CRS transparency
  const graticuleLats = isTacticalZoom ? [20.2, 20.4, 20.6, 20.8, 21.0] : [16, 17, 18, 19, 20, 21];
  const graticuleLngs = isTacticalZoom ? [105.6, 105.8, 106.0] : [105, 106, 107, 108];

  const thangLongObj = snapshot.tactical_objects.find((o) => o.object.object_id === 'obj_thang_long_citadel');
  const isLiberated = snapshot.thang_long_status === 'tay_son_liberated';
  const thangLongPt = projectCoord(scenario.locations.find((l) => l.location_id === 'thang_long')!.coord);

  // Determine which location labels to display cleanly at the current scale
  const overviewPlaceIds = new Set(['phu_xuan', 'nghe_an', 'bien_son', 'tam_diep', 'thang_long']);

  return (
    <div className="relative flex flex-col flex-1 min-w-0 min-h-0 bg-[#E8EFE4]">
      {/* Map top bar: Scale Switch + Landmark status + Projection & Zoom controls */}
      <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-1.5 border-b border-stone-300 bg-[#F7F4EC] px-2.5 py-1.5 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <div
            role="group"
            aria-label={locale === 'en' ? 'Map Scale Mode' : 'Tỷ lệ bản đồ'}
            className="inline-flex rounded-md border border-stone-300 bg-stone-200/70 p-0.5 shrink-0"
          >
            <button
              type="button"
              onClick={() => onToggleScaleMode('overview')}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                scaleMode === 'overview'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              {locale === 'en' ? 'Campaign Overview' : 'Toàn cảnh chiến dịch'}
            </button>
            <button
              type="button"
              onClick={() => onToggleScaleMode('tactical')}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                scaleMode === 'tactical'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              {locale === 'en' ? 'Tactical View' : 'Cận cảnh tác chiến'}
            </button>
          </div>

          <span
            data-testid="thang-long-status-banner"
            className={`hidden 2xl:inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${
              isLiberated
                ? 'border-rose-300 bg-rose-50 text-rose-900'
                : 'border-slate-300 bg-white text-slate-700'
            }`}
          >
            <span aria-hidden="true">{isLiberated ? '★' : '◈'}</span>
            <span>
              {locale === 'en'
                ? isLiberated
                  ? 'Thang Long: Liberated'
                  : 'Thang Long: Qing Occupied'
                : isLiberated
                  ? 'Thăng Long: Đã giải phóng'
                  : 'Thăng Long: Quân Thanh đóng'}
            </span>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <div
            role="group"
            aria-label={locale === 'en' ? 'Projection Mode' : 'Chế độ hiển thị'}
            className="inline-flex rounded-md border border-stone-300 bg-stone-200/70 p-0.5"
          >
            <button
              type="button"
              data-testid="toggle-2d-btn"
              aria-pressed={!is3DMode}
              onClick={() => onToggle3DMode(false)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                !is3DMode ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{locale === 'en' ? '2D Map' : 'Bản đồ 2D'}</span>
            </button>
            <button
              type="button"
              data-testid="toggle-3d-btn"
              aria-pressed={is3DMode}
              onClick={() => onToggle3DMode(true)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                is3DMode ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Box className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{locale === 'en' ? '3D RTS' : 'Sa bàn 3D'}</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="map-zoom-in-btn"
            onClick={() => {
              if (is3DMode) {
                threeDRef.current?.zoomBy(1.28);
              } else {
                zoomBy(0.78);
              }
            }}
            aria-label={locale === 'en' ? 'Zoom in map' : 'Phóng to bản đồ'}
            className="inline-flex h-8 w-8 items-center justify-center rounded border border-stone-300 bg-white text-slate-700 hover:bg-stone-100"
            title={locale === 'en' ? 'Zoom in' : 'Phóng to'}
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-testid="map-zoom-out-btn"
            onClick={() => {
              if (is3DMode) {
                threeDRef.current?.zoomBy(0.78);
              } else {
                zoomBy(1.28);
              }
            }}
            aria-label={locale === 'en' ? 'Zoom out map' : 'Thu nhỏ bản đồ'}
            className="inline-flex h-8 w-8 items-center justify-center rounded border border-stone-300 bg-white text-slate-700 hover:bg-stone-100"
            title={locale === 'en' ? 'Zoom out' : 'Thu nhỏ'}
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-testid="map-zoom-reset-btn"
            onClick={() => {
              if (is3DMode) {
                threeDRef.current?.resetCamera();
              } else {
                cancelCameraTween();
                setViewBox(baseViewBox);
              }
            }}
            aria-label={locale === 'en' ? 'Reset map camera' : 'Đưa góc nhìn về mặc định'}
            className="inline-flex h-8 w-8 items-center justify-center rounded border border-stone-300 bg-white text-slate-700 hover:bg-stone-100"
            title={locale === 'en' ? 'Reset camera' : 'Mặc định'}
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onToggleFocusMode}
            aria-label={isFocusMode ? 'Exit map focus mode' : 'Expand map workspace'}
            className={`inline-flex h-8 items-center gap-1.5 rounded border px-2.5 text-xs font-semibold whitespace-nowrap ${
              isFocusMode
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-stone-300 bg-white text-slate-700 hover:bg-stone-100'
            }`}
          >
            {isFocusMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span className="hidden md:inline">
              {isFocusMode
                ? locale === 'en'
                  ? 'Show Inspector'
                  : 'Hiện bảng tin'
                : locale === 'en'
                  ? 'Expand Map'
                  : 'Mở rộng bản đồ'}
            </span>
          </button>
        </div>
      </div>

      {/* Main Battlefield Stage: 3D RTS Canvas OR 2D Geographic SVG */}
      {is3DMode ? (
        <Battlefield3D
          ref={threeDRef}
          scenario={scenario}
          snapshot={snapshot}
          locale={locale}
          scaleMode={scaleMode}
          visibility={visibility}
          selectedUnitId={selectedUnitId}
          isPlaying={isPlaying}
          onSelectUnit={onSelectUnit}
          onToggleScaleMode={onToggleScaleMode}
        />
      ) : (
      <div className="relative flex-1 min-h-0 overflow-hidden select-none">
        <svg
          ref={svgRef}
          data-testid="battlefield-map-svg"
          data-scale-mode={scaleMode}
          data-thang-long-status={snapshot.thang_long_status}
          viewBox={`${viewBox.x.toFixed(2)} ${viewBox.y.toFixed(2)} ${viewBox.w.toFixed(2)} ${viewBox.h.toFixed(2)}`}
          preserveAspectRatio="xMidYMid meet"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          role="img"
          aria-label={t(scenario.title, locale)}
          className={`h-full w-full touch-none bg-[#EEF3E6] ${isPanning ? 'cursor-grabbing' : 'cursor-grab'}`}
        >
          {/* 1. Base landmass + Sea + Graticule */}
          <g aria-hidden="true">
            <rect
              x={viewBox.x - 1000}
              y={viewBox.y - 1000}
              width={viewBox.w + 2000}
              height={viewBox.h + 2000}
              fill="#EFF4E8"
            />

            {/* Sea polygon rendered regardless of terrain toggle for clear geography */}
            {scenario.terrain
              .filter((f) => f.category === 'sea')
              .map((sea) => {
                const d = pointsToSvgPath(sea.coords.map(projectCoord)) + ' Z';
                return (
                  <path
                    key={sea.terrain_id}
                    d={d}
                    fill="#D3E8F3"
                    stroke="#7EB1CD"
                    strokeWidth={1.6 * s}
                  />
                );
              })}

            {/* Geographic coordinate grid */}
            {graticuleLats.map((lat) => {
              const p1 = projectCoord({ lat, lng: 103.5 });
              const p2 = projectCoord({ lat, lng: 109.5 });
              return (
                <g key={`lat-${lat}`}>
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke="#94A3B8"
                    strokeOpacity="0.28"
                    strokeWidth={0.9 * s}
                    strokeDasharray={`${4 * s} ${6 * s}`}
                  />
                </g>
              );
            })}
            {graticuleLngs.map((lng) => {
              const p1 = projectCoord({ lat: 21.8, lng });
              const p2 = projectCoord({ lat: 15.8, lng });
              return (
                <line
                  key={`lng-${lng}`}
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke="#94A3B8"
                  strokeOpacity="0.28"
                  strokeWidth={0.9 * s}
                  strokeDasharray={`${4 * s} ${6 * s}`}
                />
              );
            })}
          </g>

          {/* 2. Terrain Layer (Mountains, Hills, Plains, Forests, Marshes/Lakes) */}
          {visibility.terrain && (
            <g data-testid="layer-terrain">
              {scenario.terrain
                .filter((f) => f.geometry_type === 'polygon' && f.category !== 'sea')
                .map((feat) => {
                  const d = pointsToSvgPath(feat.coords.map(projectCoord)) + ' Z';
                  const styleMap: Record<string, { fill: string; stroke: string; opacity: number }> = {
                    plain: { fill: '#E4EED7', stroke: '#C6D7B4', opacity: 0.75 },
                    mountain: { fill: '#C8D3B8', stroke: '#92A27E', opacity: 0.85 },
                    hill: { fill: '#D4DEC2', stroke: '#9CAE86', opacity: 0.82 },
                    forest: { fill: '#BDD5AF', stroke: '#87AC79', opacity: 0.68 },
                    marsh_lake: { fill: '#B6D9DC', stroke: '#5C98A3', opacity: 0.85 },
                  };
                  const st = styleMap[feat.category] ?? styleMap.plain;
                  const centroid = feat.coords.reduce(
                    (acc, c) => ({ lat: acc.lat + c.lat / feat.coords.length, lng: acc.lng + c.lng / feat.coords.length }),
                    { lat: 0, lng: 0 }
                  );
                  const cp = projectCoord(centroid);
                  return (
                    <g key={feat.terrain_id}>
                      <path
                        d={d}
                        fill={st.fill}
                        fillOpacity={st.opacity}
                        stroke={st.stroke}
                        strokeWidth={1.3 * s}
                        strokeDasharray={feat.category === 'marsh_lake' ? `${4 * s} ${3 * s}` : undefined}
                      />
                      {visibility.labels &&
                        feat.category !== 'plain' &&
                        (feat.category !== 'marsh_lake' || isTacticalZoom) && (
                          <text
                            x={cp.x}
                            y={
                              feat.category === 'marsh_lake' && feat.terrain_id === 'dam_muc_marsh'
                                ? cp.y + 18 * s
                                : feat.category === 'marsh_lake' && feat.terrain_id === 'west_lake_thang_long'
                                  ? cp.y - 12 * s
                                  : cp.y
                            }
                            textAnchor="middle"
                            fontSize={9.5 * s}
                            fontWeight="600"
                            fill={feat.category === 'marsh_lake' ? '#24626D' : '#53684B'}
                            fillOpacity="0.82"
                            paintOrder="stroke"
                            stroke="#F2F6EC"
                            strokeWidth={2.4 * s}
                          >
                            {t(feat.name, locale)}
                          </text>
                        )}
                    </g>
                  );
                })}
            </g>
          )}

          {/* 3. Rivers Layer */}
          {visibility.rivers && (
            <g data-testid="layer-rivers">
              {scenario.terrain
                .filter((f) => f.category === 'river')
                .map((river) => {
                  const pts = river.coords.map(projectCoord);
                  const d = pointsToSvgPath(pts);
                  const widthWorld = Math.max(2.5 * s, (river.width_km ?? 0.9) * WORLD_UNITS_PER_KM);
                  const mid = pts[Math.floor(pts.length / 2)];
                  return (
                    <g key={river.terrain_id}>
                      <path
                        d={d}
                        fill="none"
                        stroke="#579EC4"
                        strokeWidth={widthWorld + 1.6 * s}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity="0.55"
                      />
                      <path
                        d={d}
                        fill="none"
                        stroke="#85C7E8"
                        strokeWidth={widthWorld}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity="0.92"
                      />
                      {visibility.labels && mid && (
                        <text
                          x={mid.x + 6 * s}
                          y={mid.y - 6 * s}
                          fontSize={10 * s}
                          fontStyle="italic"
                          fontWeight="600"
                          fill="#1D668F"
                          paintOrder="stroke"
                          stroke="#EEF6FA"
                          strokeWidth={2.8 * s}
                        >
                          {t(river.name, locale)}
                        </text>
                      )}
                    </g>
                  );
                })}
            </g>
          )}

          {/* 4. Routes & Arrows Layer (Strictly separated from unit markers) */}
          {visibility.routes && (
            <g data-testid="layer-routes">
              {snapshot.routes.map((rSnap) => {
                if (rSnap.visibility === 'future') return null;
                const { route, visibility: rVis, completed_progress } = rSnap;
                const style = ROUTE_STYLES[route.semantic_type];
                const isSelected = selectedRouteObj?.route.route_id === route.route_id;

                const { completed, upcoming } = splitPolylineAtProgress(
                  route.waypoints,
                  rVis === 'completed' ? 1 : completed_progress
                );

                const completedPath = pointsToSvgPath(completed);
                const upcomingPath = pointsToSvgPath(upcoming);
                const headPts = completed.length >= 2 ? completed : upcoming;
                const headAngle = getSegmentAngle(headPts);
                const arrowhead = headAngle
                  ? renderArrowheadShape(
                      style.arrowhead,
                      style.color,
                      headAngle.tipX,
                      headAngle.tipY,
                      headAngle.angleDeg,
                      s * (isSelected ? 1.18 : 1.0)
                    )
                  : null;

                const dashArrayScaled = style.dashArray
                  ? style.dashArray
                      .split(' ')
                      .map((n) => (Number(n) * s).toFixed(2))
                      .join(' ')
                  : undefined;

                const routeOpacity = rVis === 'active' ? 1 : 0.45;

                return (
                  <g
                    key={route.route_id}
                    data-interactive="true"
                    data-route-id={route.route_id}
                    data-route-type={route.semantic_type}
                    onClick={() => onSelectRoute(route.route_id)}
                    className="cursor-pointer"
                    opacity={isSelected ? 1 : routeOpacity}
                  >
                    {/* Upcoming segment preview */}
                    {upcoming.length >= 2 && (
                      <path
                        d={upcomingPath}
                        fill="none"
                        stroke={style.color}
                        strokeOpacity={0.3}
                        strokeWidth={style.strokeWidth * 0.85 * s}
                        strokeDasharray={`${5 * s} ${6 * s}`}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Highlight halo when selected */}
                    {isSelected && completed.length >= 2 && (
                      <path
                        d={completedPath}
                        fill="none"
                        stroke="#FDE68A"
                        strokeWidth={(style.strokeWidth + 4.5) * s}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity="0.85"
                      />
                    )}

                    {/* Completed / traversed route segment */}
                    {completed.length >= 2 && (
                      <path
                        d={completedPath}
                        fill="none"
                        stroke={style.color}
                        strokeWidth={style.strokeWidth * s}
                        strokeDasharray={dashArrayScaled}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Hit target for easy clicking */}
                    <path
                      d={pointsToSvgPath(route.waypoints.map(projectCoord))}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={16 * s}
                    />

                    {/* Crisp directional arrowhead matching LegendPanel 1:1 */}
                    {arrowhead &&
                      (arrowhead.type === 'polygon' ? (
                        <polygon
                          points={arrowhead.points}
                          fill={arrowhead.fill}
                          stroke={arrowhead.stroke}
                          strokeWidth={arrowhead.strokeWidth}
                          strokeLinejoin="round"
                        />
                      ) : (
                        <polyline
                          points={arrowhead.points}
                          fill={arrowhead.fill}
                          stroke={arrowhead.stroke}
                          strokeWidth={arrowhead.strokeWidth}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      ))}
                  </g>
                );
              })}
            </g>
          )}

          {/* 5. Tactical Objects (Forts, Camps, Passes, Bridges — NEVER reusing Thang Long symbol) */}
          <g data-testid="layer-tactical-objects">
            {snapshot.tactical_objects
              .filter((o) => o.object.category !== 'citadel')
              .map(({ object, status }) => {
                const pt = projectCoord(object.coord);
                const showInOverview =
                  object.category === 'pass' || object.object_id === 'obj_tam_diep_pass';
                if (!isTacticalZoom && !showInOverview) return null;

                return (
                  <g key={object.object_id} transform={`translate(${pt.x}, ${pt.y})`}>
                    {object.category === 'fort' && (
                      <g>
                        <path
                          d={`M${-9 * s} ${7 * s} V${-4 * s} H${-5 * s} V${-8 * s} H${-1 * s} V${-4 * s} H${1 * s} V${-8 * s} H${5 * s} V${-4 * s} H${9 * s} V${7 * s} Z`}
                          fill={status === 'captured' ? '#64748B' : '#D97706'}
                          stroke={status === 'captured' ? '#1E293B' : '#78350F'}
                          strokeWidth={1.6 * s}
                          strokeLinejoin="round"
                        />
                        {status === 'captured' && (
                          <path
                            d={`M${-5 * s} ${-3 * s} L${5 * s} ${5 * s} M${5 * s} ${-3 * s} L${-5 * s} ${5 * s}`}
                            stroke="#F8FAFC"
                            strokeWidth={1.8 * s}
                            strokeLinecap="round"
                          />
                        )}
                      </g>
                    )}

                    {object.category === 'camp' && (
                      <polygon
                        points={`0,${-8 * s} ${8 * s},${6 * s} ${-8 * s},${6 * s}`}
                        fill="#FEF3C7"
                        stroke="#92400E"
                        strokeWidth={1.6 * s}
                      />
                    )}

                    {object.category === 'pass' && (
                      <path
                        d={`M${-8 * s} ${4 * s} L0 ${-6 * s} L${8 * s} ${4 * s}`}
                        fill="none"
                        stroke="#78350F"
                        strokeWidth={3 * s}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {(object.category === 'bridge' || object.category === 'ferry') && (
                      <g>
                        <line
                          x1={-12 * s}
                          y1={0}
                          x2={status === 'severed' ? -3 * s : 12 * s}
                          y2={0}
                          stroke={status === 'severed' ? '#B91C1C' : '#57534E'}
                          strokeWidth={3.2 * s}
                          strokeLinecap="round"
                        />
                        {status === 'severed' && (
                          <>
                            <line
                              x1={4 * s}
                              y1={3 * s}
                              x2={12 * s}
                              y2={1 * s}
                              stroke="#B91C1C"
                              strokeWidth={3.2 * s}
                              strokeLinecap="round"
                            />
                            <path
                              d={`M${-3 * s} ${-6 * s} L${3 * s} ${6 * s} M${3 * s} ${-6 * s} L${-3 * s} ${6 * s}`}
                              stroke="#DC2626"
                              strokeWidth={2 * s}
                              strokeLinecap="round"
                            />
                          </>
                        )}
                      </g>
                    )}
                  </g>
                );
              })}
          </g>

          {/* 6. Location Markers & Labels */}
          <g data-testid="layer-locations">
            {scenario.locations
              .filter((loc) => !loc.is_primary_landmark)
              .map((loc) => {
                if (!isTacticalZoom && !overviewPlaceIds.has(loc.location_id)) return null;
                const pt = projectCoord(loc.coord);
                const isMajor = overviewPlaceIds.has(loc.location_id);
                const anchor = loc.label_anchor ?? 'right';
                const labelDx = anchor === 'left' ? -10 * s : anchor === 'right' ? 10 * s : 0;
                const labelDy = anchor === 'top' ? -10 * s : anchor === 'bottom' ? 14 * s : 4 * s;
                const textAnchor = anchor === 'left' ? 'end' : anchor === 'right' ? 'start' : 'middle';
                return (
                  <g key={loc.location_id} transform={`translate(${pt.x}, ${pt.y})`}>
                    <circle
                      r={(isMajor ? 6.5 : 4.2) * s}
                      fill="#FFFBEB"
                      stroke="#475569"
                      strokeWidth={1.6 * s}
                    />
                    <circle r={(isMajor ? 2.5 : 1.7) * s} fill="#991B1B" />
                    {visibility.labels && (
                      <g transform={`translate(${labelDx}, ${labelDy})`}>
                        <text
                          textAnchor={textAnchor}
                          fontSize={(isMajor ? 12.5 : 10.5) * s}
                          fontWeight={isMajor ? '700' : '600'}
                          fill="#1E293B"
                          paintOrder="stroke"
                          stroke="#F8FAFC"
                          strokeWidth={3.5 * s}
                          strokeLinejoin="round"
                        >
                          {t(loc.name, locale)}
                          {loc.certainty !== 'confirmed' ? ' *' : ''}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
          </g>

          {/* 7. PRIMARY LANDMARK: THANG LONG IMPERIAL CITADEL (Highest visual priority & unique emblem) */}
          <g
            data-testid="landmark-thang-long"
            data-status={thangLongObj?.status ?? 'intact'}
            transform={`translate(${thangLongPt.x}, ${thangLongPt.y})`}
          >
            {/* Restrained outer halo */}
            <circle
              r={27 * s}
              fill={isLiberated ? '#FEE2E2' : '#FEF3C7'}
              fillOpacity="0.65"
              stroke={isLiberated ? '#B91C1C' : '#92400E'}
              strokeWidth={2 * s}
              strokeDasharray={isLiberated ? undefined : `${5 * s} ${3 * s}`}
            />
            <circle
              r={19 * s}
              fill={isLiberated ? '#FEF2F2' : '#FFFBEB'}
              stroke={isLiberated ? '#991B1B' : '#78350F'}
              strokeWidth={2.4 * s}
            />
            {/* Unique 8-point Imperial Citadel star symbol */}
            <polygon
              points={`0,${-13 * s} ${3.8 * s},${-4.2 * s} ${13 * s},${-4.2 * s} ${5.8 * s},${1.8 * s} ${8.5 * s},${11 * s} 0,${5.8 * s} ${-8.5 * s},${11 * s} ${-5.8 * s},${1.8 * s} ${-13 * s},${-4.2 * s} ${-3.8 * s},${-4.2 * s}`}
              fill={isLiberated ? '#B91C1C' : '#1E3A8A'}
              stroke="#FFFFFF"
              strokeWidth={1.6 * s}
              strokeLinejoin="round"
            />
            {visibility.labels && (
              <g transform={`translate(0, ${-33 * s})`}>
                <text
                  textAnchor="middle"
                  fontSize={16 * s}
                  fontWeight="800"
                  letterSpacing={0.6 * s}
                  fill={isLiberated ? '#991B1B' : '#0F172A'}
                  paintOrder="stroke"
                  stroke="#FFFFFF"
                  strokeWidth={4.5 * s}
                  strokeLinejoin="round"
                >
                  {locale === 'en' ? 'THANG LONG' : 'THĂNG LONG'}
                </text>
                <text
                  y={13 * s}
                  textAnchor="middle"
                  fontSize={10 * s}
                  fontWeight="700"
                  fill={isLiberated ? '#B91C1C' : '#475569'}
                  paintOrder="stroke"
                  stroke="#FFFFFF"
                  strokeWidth={3.5 * s}
                >
                  {isLiberated
                    ? locale === 'en'
                      ? 'LIBERATED · CITADEL SECURED'
                      : 'ĐÃ GIẢI PHÓNG · HOÀNG THÀNH'
                    : locale === 'en'
                      ? 'IMPERIAL CITADEL · OBJECTIVE'
                      : 'HOÀNG THÀNH · MỤC TIÊU'}
                </text>
              </g>
            )}
          </g>

          {/* 8. Independent Unit Markers Layer */}
          {visibility.units && (
            <g data-testid="layer-units">
              {snapshot.units
                .filter((unit) => {
                  if (isTacticalZoom) return true;
                  // In Campaign Overview, keep strategic formations visible without piling tactical-only sub-garrisons on Thang Long
                  const overviewStrategic = new Set([
                    'tay_son_main',
                    'tay_son_van_so',
                    'tay_son_navy',
                    'qing_hq_sun',
                  ]);
                  return overviewStrategic.has(unit.unit_id) || unit.unit_id === selectedUnitId;
                })
                .map((unit: DerivedUnitSnapshot) => {
                  const pt = projectCoord(unit.current_position);
                  const isSelected = unit.unit_id === selectedUnitId;
                  const isTaySon = unit.faction === 'tay_son';
                  const stateMeta = UNIT_STATE_META[unit.state];
                  const isCaptured = unit.state === 'CAPTURED';

                  // Offset Qing HQ slightly southeast of Thang Long Citadel emblem so the Citadel star stays fully visible
                  const citadelOffsetX =
                    unit.unit_id === 'qing_hq_sun' && unit.state === 'HOLD' && unit.current_position.lat > 21.03
                      ? 22 * s
                      : 0;
                  const citadelOffsetY =
                    unit.unit_id === 'qing_hq_sun' && unit.state === 'HOLD' && unit.current_position.lat > 21.03
                      ? 14 * s
                      : 0;

                  const unitRadius = (isSelected ? 12.5 : 10) * s;

                  return (
                    <g
                      key={unit.unit_id}
                      data-interactive="true"
                      data-testid={`unit-marker-${unit.unit_id}`}
                      data-unit-state={unit.state}
                      transform={`translate(${pt.x + citadelOffsetX}, ${pt.y + citadelOffsetY})`}
                      onClick={() => onSelectUnit(unit.unit_id)}
                      className="cursor-pointer"
                      opacity={isCaptured ? 0.58 : 1}
                    >
                    {/* Selection ring */}
                    {isSelected && (
                      <circle
                        r={unitRadius + 5 * s}
                        fill="none"
                        stroke="#F59E0B"
                        strokeWidth={2.8 * s}
                      />
                    )}

                    {/* Faction shape: Circle for Tay Son, Square for Qing */}
                    {isTaySon ? (
                      <circle
                        r={unitRadius}
                        fill={unit.state === 'OBJECTIVE_SECURED' ? '#991B1B' : '#B91C1C'}
                        stroke="#FFFFFF"
                        strokeWidth={2.2 * s}
                      />
                    ) : (
                      <rect
                        x={-unitRadius}
                        y={-unitRadius}
                        width={unitRadius * 2}
                        height={unitRadius * 2}
                        rx={2.5 * s}
                        fill={isCaptured ? '#64748B' : '#1E3A8A'}
                        stroke="#FFFFFF"
                        strokeWidth={2.2 * s}
                      />
                    )}

                    {/* Unit short code */}
                    <text
                      y={1 * s}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fontSize={9 * s}
                      fontWeight="800"
                      fill="#FFFFFF"
                    >
                      {unit.short_code}
                    </text>

                    {/* Explicit State label for selected unit or active FIGHT/MOVE units in tactical zoom */}
                    {(isSelected || (isTacticalZoom && unit.state !== 'HOLD')) && (
                      <g transform={`translate(0, ${unitRadius + 11 * s})`}>
                        <text
                          textAnchor="middle"
                          fontSize={9.2 * s}
                          fontWeight="700"
                          fill={isTaySon ? '#7F1D1D' : '#1E3A8A'}
                          paintOrder="stroke"
                          stroke="#FFFFFF"
                          strokeWidth={3.2 * s}
                        >
                          {`${stateMeta.symbol} ${unit.state}`}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </g>
          )}
        </svg>

        {/* North Compass Indicator (top-right inside map canvas) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-3 top-3 flex flex-col items-center rounded border border-stone-300/90 bg-white/90 px-2 py-1.5 text-slate-700 shadow-xs"
        >
          <span className="text-[10px] font-bold tracking-wider">N</span>
          <span className="text-xs leading-none">▲</span>
        </div>

        {/* Active Route Distance Callout (top-left, clear of southern tactical forts) */}
        {selectedRouteObj && (
          <div
            data-testid="route-distance-callout"
            className="pointer-events-auto absolute top-3 left-3 max-w-[calc(100%-64px)] sm:max-w-sm rounded-md border border-stone-300 bg-white/95 px-3 py-2 text-xs text-slate-800 shadow-xs"
          >
            <div className="flex items-center justify-between gap-2 font-bold text-slate-900">
              <span className="truncate">{t(selectedRouteObj.route.name, locale)}</span>
              <button
                type="button"
                onClick={() => onSelectRoute(null)}
                className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 shrink-0"
                aria-label="Close route distance callout"
              >
                ✕
              </button>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono-tabular text-[11px] text-slate-700">
              <span>
                {locale === 'en' ? 'Straight-line:' : 'Đường chim bay:'}{' '}
                <strong>{selectedRouteObj.route.distances.straight_line_km} km</strong>
              </span>
              {selectedRouteObj.route.distances.land_route_km && (
                <span>
                  {locale === 'en' ? 'Est. Land:' : 'Đường bộ:'}{' '}
                  <strong>~{selectedRouteObj.route.distances.land_route_km} km</strong>
                </span>
              )}
              {selectedRouteObj.route.distances.river_route_km && (
                <span>
                  {locale === 'en' ? 'Est. River/Sea:' : 'Đường thủy:'}{' '}
                  <strong>~{selectedRouteObj.route.distances.river_route_km} km</strong>
                </span>
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-600 leading-snug">
              {t(selectedRouteObj.route.distances.distance_note, locale)}
            </div>
          </div>
        )}

        {/* Geographic Scale Bar (bottom-left inside map canvas) */}
        <div className="pointer-events-none absolute bottom-3 left-3 max-w-[calc(100%-24px)]">
          <div className="inline-flex items-center gap-2.5 rounded border border-stone-300/90 bg-white/95 px-2.5 py-1.5 text-[11px] text-slate-700 shadow-xs">
            <div className="flex items-center gap-1.5 font-mono-tabular font-semibold whitespace-nowrap shrink-0">
              <span
                className="inline-block h-1.5 border-b-2 border-l-2 border-r-2 border-slate-800"
                style={{ width: `${Math.max(28, Math.min(96, (scaleBar.worldLen / viewBox.w) * 380))}px` }}
              />
              <span>{scaleBar.km} km</span>
            </div>
            <span className="text-stone-300 hidden sm:inline" aria-hidden="true">|</span>
            <span className="hidden sm:inline whitespace-nowrap">
              {locale === 'en'
                ? 'CRS 18.8°N · * Est. / Reconstruction'
                : 'Hệ tọa độ 18.8°B · * Ước lượng'}
            </span>
          </div>
        </div>
      </div>
      )}
    </div>
  );
};
