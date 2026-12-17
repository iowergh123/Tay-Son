import React from 'react';
import { ChevronLeft, ChevronRight, Compass } from 'lucide-react';
import type { LegendEntry, Locale } from '../simulation/types';
import { ROUTE_STYLES, renderArrowheadShape, t } from './mapStyles';

interface ArrowLegendPanelProps {
  legend: LegendEntry[];
  locale: Locale;
  visible: boolean;
  compact: boolean;
  onToggleCompact: () => void;
  thangLongStatus: 'qing_occupied' | 'tay_son_liberated';
}

function LegendArrowSample({ entry }: { entry: LegendEntry }) {
  const style = ROUTE_STYLES[entry.semantic_type];
  const head = renderArrowheadShape(style.arrowhead, style.color, 72, 13, 0, 1.05);

  return (
    <svg
      width="80"
      height="26"
      viewBox="0 0 80 26"
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <line
        x1="4"
        y1="13"
        x2={style.arrowhead === 'chevron' ? '70' : '61'}
        y2="13"
        stroke={style.color}
        strokeWidth={style.strokeWidth}
        strokeDasharray={style.dashArray || undefined}
        strokeLinecap="round"
      />
      {head.type === 'polygon' ? (
        <polygon
          points={head.points}
          fill={head.fill}
          stroke={head.stroke}
          strokeWidth={head.strokeWidth}
          strokeLinejoin="round"
        />
      ) : (
        <polyline
          points={head.points}
          fill={head.fill}
          stroke={head.stroke}
          strokeWidth={head.strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

export const ArrowLegendPanel: React.FC<ArrowLegendPanelProps> = ({
  legend,
  locale,
  visible,
  compact,
  onToggleCompact,
  thangLongStatus,
}) => {
  if (!visible) return null;

  if (compact) {
    return (
      <aside
        aria-label={locale === 'en' ? 'Arrow Legend (Compact)' : 'Chú giải mũi tên (Thu gọn)'}
        data-testid="arrow-legend-panel"
        data-compact="true"
        className="flex flex-col items-center justify-between border-l border-stone-300 bg-[#FAF7F0] px-1.5 py-2.5 text-slate-800 shrink-0 w-12"
      >
        <div className="flex flex-col items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleCompact}
            aria-label={locale === 'en' ? 'Expand Arrow Legend' : 'Mở rộng chú giải mũi tên'}
            className="flex h-9 w-9 items-center justify-center rounded-md border border-stone-300 bg-white text-slate-700 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-amber-600"
            title={locale === 'en' ? 'Expand Arrow Legend' : 'Mở rộng chú giải'}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="flex flex-col items-center gap-2 pt-1">
            {legend.map((entry) => {
              const s = ROUTE_STYLES[entry.semantic_type];
              return (
                <div
                  key={entry.semantic_type}
                  title={`${t(entry.label, locale)} — ${t(entry.line_style_label, locale)}`}
                  className="flex flex-col items-center"
                >
                  <svg width="32" height="10" viewBox="0 0 32 10" aria-hidden="true">
                    <line
                      x1="1"
                      y1="5"
                      x2="24"
                      y2="5"
                      stroke={s.color}
                      strokeWidth={Math.max(2.5, s.strokeWidth - 1)}
                      strokeDasharray={s.dashArray || undefined}
                    />
                    <polygon points="31,5 22,1.5 24,5 22,8.5" fill={s.color} />
                  </svg>
                </div>
              );
            })}
          </div>
        </div>
        <span className="text-[10px] font-bold tracking-wider text-slate-500 [writing-mode:vertical-rl] rotate-180">
          {locale === 'en' ? 'LEGEND' : 'CHÚ GIẢI'}
        </span>
      </aside>
    );
  }

  return (
    <aside
      aria-label={locale === 'en' ? 'Arrow & Tactical Symbol Legend' : 'Chú giải mũi tên và ký hiệu'}
      data-testid="arrow-legend-panel"
      data-compact="false"
      className="flex flex-col border-l border-stone-300 bg-[#FAF7F0] text-slate-900 shrink-0 w-[265px] sm:w-[295px] xl:w-[325px] min-h-0"
    >
      <div className="flex items-center justify-between gap-2 border-b border-stone-300 bg-[#EFE9DC] px-3.5 py-2.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Compass className="h-4 w-4 text-slate-700 shrink-0" aria-hidden="true" />
          <h2 className="font-display text-sm sm:text-base font-bold tracking-tight text-slate-900 truncate">
            {locale === 'en' ? 'Arrow & Map Legend' : 'Chú giải Mũi tên'}
          </h2>
        </div>
        <button
          type="button"
          onClick={onToggleCompact}
          aria-label={locale === 'en' ? 'Collapse Legend to Compact Mode' : 'Thu gọn chú giải'}
          className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-stone-100 whitespace-nowrap shrink-0"
        >
          <span>{locale === 'en' ? 'Compact' : 'Thu gọn'}</span>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3.5 py-2.5 space-y-3">
        <section aria-labelledby="legend-arrows-heading" className="space-y-1.5">
          <h3
            id="legend-arrows-heading"
            className="text-[11px] font-bold uppercase tracking-wider text-slate-600"
          >
            {locale === 'en' ? 'Movement & Tactical Arrows' : 'Mũi tên hành quân & Tác chiến'}
          </h3>
          <div className="divide-y divide-stone-200 border border-stone-200 rounded-lg bg-white">
            {legend.map((entry) => (
              <div key={entry.semantic_type} className="px-3 py-2 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <LegendArrowSample entry={entry} />
                  <span className="text-[13px] font-bold text-slate-900 text-right leading-tight">
                    {t(entry.label, locale)}
                  </span>
                </div>
                <p className="text-xs leading-snug text-slate-700">
                  {t(entry.description, locale)}
                </p>
                <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500">
                  <span className="font-semibold text-slate-700">
                    {t(entry.line_style_label, locale)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{t(entry.direction_label, locale)}</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="legend-progress-heading" className="space-y-1.5">
          <h3
            id="legend-progress-heading"
            className="text-[11px] font-bold uppercase tracking-wider text-slate-600"
          >
            {locale === 'en' ? 'Route Progress & Landmarks' : 'Tiến độ tuyến & Địa danh'}
          </h3>
          <div className="border border-stone-200 rounded-lg bg-white px-3 py-2.5 space-y-2 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <div className="flex items-center gap-2">
                <svg width="32" height="10" viewBox="0 0 32 10" className="shrink-0" aria-hidden="true">
                  <line x1="1" y1="5" x2="31" y2="5" stroke="#b91c1c" strokeWidth="4" strokeLinecap="round" />
                </svg>
                <span className="font-medium text-slate-800">
                  {locale === 'en' ? 'Completed' : 'Đã đi'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <svg width="32" height="10" viewBox="0 0 32 10" className="shrink-0" aria-hidden="true">
                  <line
                    x1="1"
                    y1="5"
                    x2="31"
                    y2="5"
                    stroke="#b91c1c"
                    strokeOpacity="0.35"
                    strokeWidth="3"
                    strokeDasharray="4 4"
                    strokeLinecap="round"
                  />
                </svg>
                <span className="font-medium text-slate-600">
                  {locale === 'en' ? 'Upcoming' : 'Sắp tới'}
                </span>
              </div>
            </div>

            <div className="border-t border-stone-100 pt-2 flex items-center gap-2.5">
              <svg width="24" height="24" viewBox="-16 -16 32 32" className="shrink-0" aria-hidden="true">
                <circle
                  r="13"
                  fill={thangLongStatus === 'tay_son_liberated' ? '#fef3c7' : '#f1f5f9'}
                  stroke={thangLongStatus === 'tay_son_liberated' ? '#b91c1c' : '#334155'}
                  strokeWidth="2"
                />
                <polygon
                  points="0,-10 3,-3 10,-3 4.5,2 6.5,9 0,5 -6.5,9 -4.5,2 -10,-3 -3,-3"
                  fill={thangLongStatus === 'tay_son_liberated' ? '#b91c1c' : '#1e3a8a'}
                  stroke="#ffffff"
                  strokeWidth="1"
                />
              </svg>
              <div className="min-w-0 leading-tight">
                <div className="font-bold text-slate-900">
                  {locale === 'en' ? 'Thang Long Citadel' : 'Hoàng thành Thăng Long'}
                </div>
                <div className="text-[11px] text-slate-600">
                  {thangLongStatus === 'tay_son_liberated'
                    ? locale === 'en'
                      ? 'Liberated (Objective Secured)'
                      : 'Đã giải phóng'
                    : locale === 'en'
                      ? 'Qing Occupied'
                      : 'Quân Thanh chiếm đóng'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-stone-100 pt-2">
              <div className="flex items-center gap-1.5">
                <svg width="18" height="16" viewBox="-12 -10 24 20" className="shrink-0" aria-hidden="true">
                  <path d="M-8 7V-3H-4V-7H0V-3H2V-7H6V-3H8V7Z" fill="#d97706" stroke="#78350f" strokeWidth="1.5" />
                </svg>
                <span className="text-slate-700">{locale === 'en' ? 'Fort' : 'Đồn lũy'}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <svg width="18" height="16" viewBox="-10 -10 20 20" className="shrink-0" aria-hidden="true">
                  <circle r="6" fill="#b91c1c" stroke="#fff" strokeWidth="1.5" />
                </svg>
                <span className="text-slate-700">{locale === 'en' ? 'Tay Son' : 'Tây Sơn'}</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </aside>
  );
};
