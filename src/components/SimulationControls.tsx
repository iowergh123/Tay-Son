import React from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import type { CampaignEvent, LayerVisibility, Locale } from '../simulation/types';
import { t } from './mapStyles';

interface SimulationControlsProps {
  clockTime: number;
  duration: number;
  isPlaying: boolean;
  speed: number;
  events: CampaignEvent[];
  activeEventIndex: number;
  visibility: LayerVisibility;
  locale: Locale;
  onTogglePlay: () => void;
  onReset: () => void;
  onStepBack: () => void;
  onStepForward: () => void;
  onChangeSpeed: (speed: number) => void;
  onSeek: (time: number) => void;
  onToggleVisibility: (key: keyof LayerVisibility) => void;
}

const SPEED_OPTIONS = [0.5, 1, 2, 4];

export const SimulationControls: React.FC<SimulationControlsProps> = ({
  clockTime,
  duration,
  isPlaying,
  speed,
  events,
  activeEventIndex,
  visibility,
  locale,
  onTogglePlay,
  onReset,
  onStepBack,
  onStepForward,
  onChangeSpeed,
  onSeek,
  onToggleVisibility,
}) => {
  const activeEvent = events[activeEventIndex] ?? events[0];

  const layerToggles: Array<{ key: keyof LayerVisibility; label: { en: string; vi: string } }> = [
    { key: 'terrain', label: { en: 'Terrain', vi: 'Địa hình' } },
    { key: 'rivers', label: { en: 'Rivers', vi: 'Sông ngòi' } },
    { key: 'labels', label: { en: 'Labels', vi: 'Nhãn địa danh' } },
    { key: 'units', label: { en: 'Units', vi: 'Đơn vị' } },
    { key: 'routes', label: { en: 'Routes', vi: 'Tuyến đường' } },
    { key: 'legend', label: { en: 'Legend', vi: 'Chú giải' } },
  ];

  return (
    <footer
      aria-label={locale === 'en' ? 'Simulation playback and visibility controls' : 'Điều khiển mô phỏng'}
      className="border-t border-stone-300 bg-slate-900 px-3.5 py-2.5 text-stone-100 shrink-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Playback Transport Group */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onReset}
            aria-label={locale === 'en' ? 'Reset simulation' : 'Đặt lại'}
            className="inline-flex h-9 items-center gap-1.5 rounded border border-slate-700 bg-slate-800 px-2.5 text-xs font-semibold text-stone-200 hover:bg-slate-700 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{locale === 'en' ? 'Reset' : 'Đặt lại'}</span>
          </button>

          <button
            type="button"
            onClick={onStepBack}
            disabled={activeEventIndex === 0 && clockTime <= 0.1}
            aria-label={locale === 'en' ? 'Step Back' : 'Lùi mốc'}
            className="inline-flex h-9 items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 text-xs font-semibold text-stone-200 hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap"
          >
            <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">{locale === 'en' ? 'Step Back' : 'Lùi'}</span>
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            data-testid="play-pause-btn"
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="inline-flex h-9 min-w-[92px] items-center justify-center gap-1.5 rounded bg-amber-400 px-3.5 text-xs font-bold text-slate-950 hover:bg-amber-300 whitespace-nowrap"
          >
            {isPlaying ? (
              <>
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{locale === 'en' ? 'Pause' : 'Tạm dừng'}</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{locale === 'en' ? 'Play' : 'Phát'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onStepForward}
            disabled={activeEventIndex === events.length - 1 && clockTime >= duration - 0.1}
            aria-label={locale === 'en' ? 'Step Forward' : 'Tiến mốc'}
            className="inline-flex h-9 items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 text-xs font-semibold text-stone-200 hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap"
          >
            <span className="hidden md:inline">{locale === 'en' ? 'Step Forward' : 'Tiếp'}</span>
            <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          {/* Playback Speed Selector */}
          <div
            role="group"
            aria-label={locale === 'en' ? 'Playback speed' : 'Tốc độ phát'}
            className="ml-1 hidden sm:inline-flex items-center rounded border border-slate-700 bg-slate-800 p-0.5"
          >
            {SPEED_OPTIONS.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => onChangeSpeed(sp)}
                className={`rounded px-2 py-1 text-[11px] font-mono-tabular font-semibold ${
                  speed === sp ? 'bg-slate-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                {sp}x
              </button>
            ))}
          </div>
        </div>

        {/* Authoritative Simulation Clock Slider */}
        <div className="flex flex-1 min-w-[200px] items-center gap-3">
          <label htmlFor="sim-clock-slider" className="sr-only">
            {locale === 'en' ? 'Simulation Clock Timeline' : 'Thanh thời gian mô phỏng'}
          </label>
          <input
            id="sim-clock-slider"
            type="range"
            min={0}
            max={duration}
            step={0.5}
            value={clockTime}
            onChange={(e) => onSeek(Number(e.target.value))}
            className="w-full accent-amber-400 cursor-pointer"
          />
          <div className="shrink-0 text-right font-mono-tabular text-xs">
            <span className="font-bold text-amber-300">
              {String(activeEvent.sequence_index).padStart(2, '0')}/{events.length}
            </span>
            <span className="ml-2 text-slate-400 hidden xl:inline">
              {t(activeEvent.title, locale)}
            </span>
          </div>
        </div>

        {/* Layer Visibility Toggles */}
        <div
          role="group"
          aria-label={locale === 'en' ? 'Map visibility layers' : 'Ẩn/hiện lớp bản đồ'}
          className="flex flex-wrap items-center gap-1"
        >
          {layerToggles.map((item) => {
            const active = visibility[item.key];
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() => onToggleVisibility(item.key)}
                className={`rounded border px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'border-slate-500 bg-slate-700 text-white'
                    : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label[locale]}
              </button>
            );
          })}
        </div>
      </div>
    </footer>
  );
};
