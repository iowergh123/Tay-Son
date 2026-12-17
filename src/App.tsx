import React, { useEffect, useMemo, useRef, useState } from 'react';
import { QUANG_TRUNG_SCENARIO } from './data/campaignScenario';
import { deriveSimulationSnapshot, getEventStepTargetTime } from './simulation/engine';
import { validateScenario } from './simulation/validator';
import type { LayerVisibility, Locale, MapScaleMode } from './simulation/types';
import { CampaignMap } from './components/CampaignMap';
import { ArrowLegendPanel } from './components/ArrowLegendPanel';
import { UnitInspectorPanel } from './components/UnitInspectorPanel';
import { SimulationControls } from './components/SimulationControls';

const BASE_SIM_UNITS_PER_SEC = 3.2;

function easeInOutCubic(u: number): number {
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

export default function App() {
  const [clockTime, setClockTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(1);
  const [locale, setLocale] = useState<Locale>('en');
  const [scaleMode, setScaleMode] = useState<MapScaleMode>('overview');
  const [is3DMode, setIs3DMode] = useState<boolean>(false);
  const [selectedUnitId, setSelectedUnitId] = useState<string>('tay_son_main');
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [isFocusMode, setIsFocusMode] = useState<boolean>(false);
  const [isMorphing, setIsMorphing] = useState<boolean>(false);
  const clockTimeRef = useRef<number>(0);
  clockTimeRef.current = clockTime;
  const morphRef = useRef<{
    rafId: number;
    targetTime: number;
    targetEventIdx: number;
  } | null>(null);
  const [legendCompact, setLegendCompact] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );
  const [visibility, setVisibility] = useState<LayerVisibility>({
    terrain: true,
    rivers: true,
    labels: true,
    units: true,
    routes: true,
    legend: true,
  });

  const validationIssues = useMemo(() => validateScenario(QUANG_TRUNG_SCENARIO), []);
  const snapshot = useMemo(
    () => deriveSimulationSnapshot(QUANG_TRUNG_SCENARIO, clockTime),
    [clockTime]
  );

  const activeEventIndex = useMemo(
    () =>
      Math.max(
        0,
        QUANG_TRUNG_SCENARIO.events.findIndex(
          (e) => e.event_id === snapshot.active_event.event_id
        )
      ),
    [snapshot.active_event.event_id]
  );

  // Track previous event recommended_scale so crossing Phase I <-> Phase II adapts map scale smoothly
  const prevRecommendedScaleRef = useRef<MapScaleMode>(snapshot.active_event.recommended_scale);
  useEffect(() => {
    const rec = snapshot.active_event.recommended_scale;
    if (rec !== prevRecommendedScaleRef.current) {
      prevRecommendedScaleRef.current = rec;
      setScaleMode(rec);
    }
  }, [snapshot.active_event.recommended_scale]);

  // Single authoritative simulation clock loop (strictly frozen when isPlaying === false)
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      setClockTime((prev) => {
        const next = prev + dtSec * BASE_SIM_UNITS_PER_SEC * speed;
        if (next >= QUANG_TRUNG_SCENARIO.duration) {
          setIsPlaying(false);
          return QUANG_TRUNG_SCENARIO.duration;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, speed]);

  function cancelMorph() {
    if (morphRef.current) {
      cancelAnimationFrame(morphRef.current.rafId);
      morphRef.current = null;
      setIsMorphing(false);
    }
  }

  useEffect(() => {
    return () => {
      if (morphRef.current) cancelAnimationFrame(morphRef.current.rafId);
    };
  }, []);

  function animateClockTo(targetTime: number, targetEventIdx: number) {
    cancelMorph();
    setIsPlaying(false);
    const clampedTarget = Math.max(0, Math.min(QUANG_TRUNG_SCENARIO.duration, targetTime));
    const startTime = clockTimeRef.current;
    const delta = clampedTarget - startTime;
    if (Math.abs(delta) < 0.05) {
      setClockTime(clampedTarget);
      return;
    }

    const durationMs = Math.max(600, Math.min(1350, Math.abs(delta) * 75));
    const startTs = performance.now();
    setIsMorphing(true);

    const step = (now: number) => {
      const u = Math.min(1, (now - startTs) / durationMs);
      const next = startTime + delta * easeInOutCubic(u);
      setClockTime(next);
      if (u < 1) {
        const rafId = requestAnimationFrame(step);
        morphRef.current = { rafId, targetTime: clampedTarget, targetEventIdx };
      } else {
        morphRef.current = null;
        setIsMorphing(false);
      }
    };

    const rafId = requestAnimationFrame(step);
    morphRef.current = { rafId, targetTime: clampedTarget, targetEventIdx };
  }

  function handleTogglePlay() {
    cancelMorph();
    if (!isPlaying && clockTime >= QUANG_TRUNG_SCENARIO.duration) {
      setClockTime(0);
    }
    setIsPlaying((p) => !p);
  }

  function handleReset() {
    cancelMorph();
    setIsPlaying(false);
    setClockTime(0);
    setScaleMode('overview');
    setSelectedRouteId(null);
  }

  function handleStepBack() {
    const baseIdx = morphRef.current ? morphRef.current.targetEventIdx : activeEventIndex;
    if (baseIdx > 0) {
      const prevIdx = baseIdx - 1;
      animateClockTo(getEventStepTargetTime(QUANG_TRUNG_SCENARIO, prevIdx), prevIdx);
    } else if (clockTimeRef.current > 0.1) {
      animateClockTo(0, 0);
    }
  }

  function handleStepForward() {
    const events = QUANG_TRUNG_SCENARIO.events;
    const baseIdx = morphRef.current ? morphRef.current.targetEventIdx : activeEventIndex;
    if (baseIdx < events.length - 1) {
      const nextIdx = baseIdx + 1;
      animateClockTo(getEventStepTargetTime(QUANG_TRUNG_SCENARIO, nextIdx), nextIdx);
    } else if (clockTimeRef.current < QUANG_TRUNG_SCENARIO.duration - 0.1) {
      animateClockTo(QUANG_TRUNG_SCENARIO.duration, events.length - 1);
    }
  }

  function handleSeek(time: number) {
    cancelMorph();
    setIsPlaying(false);
    setClockTime(Math.max(0, Math.min(QUANG_TRUNG_SCENARIO.duration, time)));
  }

  function handleSeekEvent(startTime: number) {
    const idx = Math.max(
      0,
      QUANG_TRUNG_SCENARIO.events.findIndex((e) => e.start_time === startTime)
    );
    animateClockTo(getEventStepTargetTime(QUANG_TRUNG_SCENARIO, idx), idx);
  }

  function handleToggleVisibility(key: keyof LayerVisibility) {
    setVisibility((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (['input', 'select', 'textarea'].includes(tag)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleStepForward();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleStepBack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div
      data-testid="campaign-app"
      data-playing={String(isPlaying)}
      data-morphing={String(isMorphing)}
      data-clock={clockTime.toFixed(1)}
      className="flex h-dvh w-full flex-col overflow-hidden bg-[#F4F1EA] text-slate-900"
    >
      {/* Top Header Bar */}
      <header className="flex items-center justify-between gap-6 border-b border-stone-300 bg-[#FAF7F0] px-4 py-2.5 shrink-0">
        <div className="flex items-baseline gap-3 min-w-0">
          <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap truncate">
            {locale === 'en'
              ? 'Quang Trung Campaign, 1789'
              : 'Chiến dịch Quang Trung, 1789'}
          </h1>
          <span className="hidden md:inline text-xs text-slate-500 whitespace-nowrap">
            {locale === 'en'
              ? 'Historical Battlefield Simulation · Dec 1788 – Jan 1789'
              : 'Mô phỏng tác chiến lịch sử · 12/1788 – 1/1789'}
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="hidden sm:inline text-xs font-mono-tabular text-slate-600 whitespace-nowrap">
            {locale === 'en' ? 'Clock' : 'Đồng hồ'}: {clockTime.toFixed(1)} /{' '}
            {QUANG_TRUNG_SCENARIO.duration}
          </span>
          <div
            role="group"
            aria-label="Language"
            className="inline-flex rounded border border-stone-300 bg-stone-200/70 p-0.5"
          >
            <button
              type="button"
              onClick={() => setLocale('en')}
              className={`rounded px-2.5 py-1 text-xs font-semibold ${
                locale === 'en' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLocale('vi')}
              className={`rounded px-2.5 py-1 text-xs font-semibold ${
                locale === 'vi' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              VI
            </button>
          </div>
        </div>
      </header>

      {/* Main Three-Region Workspace: Left Inspector + [Center Map + Right Arrow Legend] */}
      <main className="flex flex-1 min-h-0 flex-col-reverse lg:flex-row overflow-hidden">
        {!isFocusMode && (
          <UnitInspectorPanel
            scenario={QUANG_TRUNG_SCENARIO}
            snapshot={snapshot}
            locale={locale}
            selectedUnitId={selectedUnitId}
            validationIssues={validationIssues}
            onSelectUnit={(uid) => {
              setSelectedUnitId(uid);
              const u = snapshot.units.find((x) => x.unit_id === uid);
              if (u?.route_id) setSelectedRouteId(u.route_id);
            }}
            onSeekEvent={handleSeekEvent}
          />
        )}

        <div className="flex flex-1 min-w-0 min-h-[300px] flex-row overflow-hidden">
          <CampaignMap
            scenario={QUANG_TRUNG_SCENARIO}
            snapshot={snapshot}
            locale={locale}
            scaleMode={scaleMode}
            is3DMode={is3DMode}
            isPlaying={isPlaying}
            visibility={visibility}
            selectedUnitId={selectedUnitId}
            selectedRouteId={selectedRouteId}
            isFocusMode={isFocusMode}
            onSelectUnit={(uid) => {
              setSelectedUnitId(uid);
              const u = snapshot.units.find((x) => x.unit_id === uid);
              if (u?.route_id) setSelectedRouteId(u.route_id);
            }}
            onSelectRoute={setSelectedRouteId}
            onToggleScaleMode={setScaleMode}
            onToggle3DMode={setIs3DMode}
            onToggleFocusMode={() => setIsFocusMode((f) => !f)}
          />

          <ArrowLegendPanel
            legend={QUANG_TRUNG_SCENARIO.legend}
            locale={locale}
            visible={visibility.legend}
            compact={legendCompact}
            onToggleCompact={() => setLegendCompact((c) => !c)}
            thangLongStatus={snapshot.thang_long_status}
          />
        </div>
      </main>

      {/* Bottom Simulation Playback & Layer Controls */}
      <SimulationControls
        clockTime={clockTime}
        duration={QUANG_TRUNG_SCENARIO.duration}
        isPlaying={isPlaying}
        speed={speed}
        events={QUANG_TRUNG_SCENARIO.events}
        activeEventIndex={activeEventIndex}
        visibility={visibility}
        locale={locale}
        onTogglePlay={handleTogglePlay}
        onReset={handleReset}
        onStepBack={handleStepBack}
        onStepForward={handleStepForward}
        onChangeSpeed={setSpeed}
        onSeek={handleSeek}
        onToggleVisibility={handleToggleVisibility}
      />
    </div>
  );
}
