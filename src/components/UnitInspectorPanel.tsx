import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Crosshair, History, MapPin, Shield } from 'lucide-react';
import type {
  CampaignScenario,
  DerivedUnitSnapshot,
  Locale,
  SimulationSnapshot,
  ValidationIssue,
} from '../simulation/types';
import { CERTAINTY_META, UNIT_STATE_META, t } from './mapStyles';

interface UnitInspectorPanelProps {
  scenario: CampaignScenario;
  snapshot: SimulationSnapshot;
  locale: Locale;
  selectedUnitId: string;
  validationIssues: ValidationIssue[];
  onSelectUnit: (unitId: string) => void;
  onSeekEvent: (startTime: number) => void;
}

type InspectorTab = 'briefing' | 'unit' | 'timeline';

export const UnitInspectorPanel: React.FC<UnitInspectorPanelProps> = ({
  scenario,
  snapshot,
  locale,
  selectedUnitId,
  validationIssues,
  onSelectUnit,
  onSeekEvent,
}) => {
  const [activeTab, setActiveTab] = useState<InspectorTab>('briefing');
  const activeEvent = snapshot.active_event;
  const selectedUnit: DerivedUnitSnapshot =
    snapshot.units.find((u) => u.unit_id === selectedUnitId) ?? snapshot.units[0];
  const assignedRoute = selectedUnit.route_id
    ? scenario.routes.find((r) => r.route_id === selectedUnit.route_id)
    : undefined;
  const objectiveLocation = scenario.locations.find(
    (l) => l.location_id === selectedUnit.objective_location_id
  );
  const errorIssues = validationIssues.filter((i) => i.severity === 'error');

  const unitStateMeta = UNIT_STATE_META[selectedUnit.state];
  const eventCertMeta = CERTAINTY_META[
    scenario.locations.find((l) => l.location_id === activeEvent.primary_location_id)?.certainty ??
      'estimate'
  ];

  return (
    <aside
      aria-label={locale === 'en' ? 'Campaign Briefing and Unit Inspector' : 'Thông tin chiến dịch và Đơn vị'}
      className="flex flex-col border-t lg:border-t-0 lg:border-r border-stone-300 bg-[#FAF7F0] text-slate-900 shrink-0 w-full lg:w-[350px] xl:w-[375px] min-h-0 max-h-[33dvh] lg:max-h-none"
    >
      {/* Active Event Header */}
      <div className="border-b border-stone-300 bg-slate-900 px-4 py-3.5 text-stone-100 shrink-0">
        <div className="flex items-center justify-between gap-2 text-xs text-stone-300">
          <span className="font-semibold tracking-wide text-amber-300">
            {t(activeEvent.phase_label, locale)}
          </span>
          <span className="font-mono-tabular font-semibold">
            {String(activeEvent.sequence_index).padStart(2, '0')} / {scenario.events.length}
          </span>
        </div>
        <div className="mt-1 text-xs font-mono-tabular text-stone-300">
          {t(activeEvent.time_label, locale)} · t = {snapshot.clock_time.toFixed(1)}
        </div>
        <h2 className="mt-1 font-display text-xl font-bold leading-snug text-white">
          {t(activeEvent.title, locale)}
        </h2>
      </div>

      {/* Validation Error Banner (shown only if scenario validation detected issues) */}
      {errorIssues.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-2 border-b border-rose-300 bg-rose-50 px-4 py-2 text-xs text-rose-900"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-700 mt-0.5" />
          <div>
            <strong>{errorIssues.length} validation error(s):</strong> {errorIssues[0].message}
          </div>
        </div>
      )}

      {/* Segmented Navigation Tabs */}
      <div
        role="tablist"
        aria-label={locale === 'en' ? 'Inspector sections' : 'Mục kiểm tra'}
        className="grid grid-cols-3 border-b border-stone-300 bg-[#EFE9DC] p-1 gap-1 shrink-0"
      >
        {(
          [
            { id: 'briefing', label: locale === 'en' ? 'Briefing' : 'Diễn biến' },
            { id: 'unit', label: locale === 'en' ? 'Unit Inspector' : 'Đơn vị' },
            { id: 'timeline', label: locale === 'en' ? 'Timeline (12)' : 'Mốc (12)' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`rounded px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content Area */}
      <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-4">
        {activeTab === 'briefing' && (
          <div className="space-y-4">
            <section className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {locale === 'en' ? 'Operational Action' : 'Diễn biến tác chiến'}
              </div>
              <p className="text-sm leading-relaxed text-slate-800">
                {t(activeEvent.action_summary, locale)}
              </p>
            </section>

            <section className="border-t border-stone-200 pt-3 space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {locale === 'en' ? 'Tactical Principle' : 'Chìa khóa chiến thuật'}
              </div>
              <p className="text-sm font-medium text-slate-900">
                {t(activeEvent.tactical_key, locale)}
              </p>
            </section>

            <section className="border-t border-stone-200 pt-3 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {locale === 'en' ? 'Unit State Transitions' : 'Chuyển trạng thái lực lượng'}
              </div>
              <p className="text-[13px] leading-snug text-slate-700">
                {t(activeEvent.expected_state_changes, locale)}
              </p>
              <p className="text-xs text-slate-500">
                {t(activeEvent.next_event_condition, locale)}
              </p>
            </section>

            <section className="rounded-lg border border-stone-200 bg-white p-3 space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                <span className="text-slate-600">
                  {locale === 'en' ? 'Historical Certainty' : 'Độ tin cậy sử liệu'}
                </span>
                <span className={eventCertMeta.textClass}>{t(eventCertMeta.label, locale)}</span>
              </div>
              <p className="text-xs leading-snug text-slate-600">
                {t(activeEvent.historical_certainty_note, locale)}
              </p>
            </section>

            <section className="border-t border-stone-200 pt-3 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {locale === 'en' ? 'Participating Units (Click to Inspect)' : 'Lực lượng tham gia'}
              </div>
              <div className="space-y-1.5">
                {activeEvent.participating_unit_ids.map((uid) => {
                  const u = snapshot.units.find((x) => x.unit_id === uid);
                  if (!u) return null;
                  const meta = UNIT_STATE_META[u.state];
                  return (
                    <button
                      key={uid}
                      type="button"
                      onClick={() => {
                        onSelectUnit(uid);
                        setActiveTab('unit');
                      }}
                      className={`w-full flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-left transition-colors ${
                        u.unit_id === selectedUnitId
                          ? 'border-amber-500 bg-amber-50/70'
                          : 'border-stone-200 bg-white hover:bg-stone-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {u.short_code} · {t(u.unit_name, locale)}
                        </div>
                        <div className="text-[11px] text-slate-600 truncate">
                          {t(u.action_summary, locale)}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-mono-tabular font-semibold ${meta.badgeClass}`}
                      >
                        {meta.symbol} {u.state}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'unit' && (
          <div className="space-y-4" data-testid="unit-inspector-content">
            <div className="space-y-1.5">
              <label
                htmlFor="unit-select"
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-600"
              >
                {locale === 'en' ? 'Select Formation' : 'Chọn đạo quân'}
              </label>
              <select
                id="unit-select"
                value={selectedUnit.unit_id}
                onChange={(e) => onSelectUnit(e.target.value)}
                className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus-visible:outline-2 focus-visible:outline-amber-600"
              >
                {snapshot.units.map((u) => (
                  <option key={u.unit_id} value={u.unit_id}>
                    [{u.short_code}] {t(u.unit_name, locale)} ({u.state})
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-lg border border-stone-200 bg-white p-3.5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-mono-tabular text-slate-500">
                    ID: {selectedUnit.unit_id}
                  </div>
                  <h3 className="text-base font-bold text-slate-900">
                    {t(selectedUnit.unit_name, locale)}
                  </h3>
                  <div className="text-xs text-slate-600">
                    {t(selectedUnit.commander, locale)} · {t(selectedUnit.role, locale)}
                  </div>
                </div>
                <span
                  data-testid="selected-unit-state"
                  className={`shrink-0 rounded border px-2 py-1 text-[11px] font-mono-tabular font-bold ${unitStateMeta.badgeClass}`}
                >
                  {unitStateMeta.symbol} {selectedUnit.state}
                </span>
              </div>

              <p className="text-xs leading-relaxed text-slate-700 border-t border-stone-100 pt-2">
                {t(selectedUnit.action_summary, locale)}
              </p>

              <div className="grid grid-cols-2 gap-2 border-t border-stone-100 pt-2 text-xs">
                <div>
                  <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                    <MapPin className="h-3 w-3" />
                    <span>{locale === 'en' ? 'Current Position' : 'Vị trí hiện tại'}</span>
                  </div>
                  <div className="mt-0.5 font-mono-tabular font-medium text-slate-900">
                    {selectedUnit.current_position.lat.toFixed(4)}°N,{' '}
                    {selectedUnit.current_position.lng.toFixed(4)}°E
                  </div>
                </div>

                <div>
                  <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                    <Crosshair className="h-3 w-3" />
                    <span>{locale === 'en' ? 'Destination' : 'Đích đến'}</span>
                  </div>
                  <div className="mt-0.5 font-mono-tabular font-medium text-slate-900">
                    {selectedUnit.destination
                      ? `${selectedUnit.destination.lat.toFixed(4)}°N, ${selectedUnit.destination.lng.toFixed(4)}°E`
                      : locale === 'en'
                        ? 'Stationary'
                        : 'Đứng yên'}
                  </div>
                </div>

                <div>
                  <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                    <Shield className="h-3 w-3" />
                    <span>{locale === 'en' ? 'Objective' : 'Mục tiêu'}</span>
                  </div>
                  <div className="mt-0.5 font-medium text-slate-900">
                    {objectiveLocation ? t(objectiveLocation.name, locale) : selectedUnit.objective_location_id}
                  </div>
                </div>

                <div>
                  <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                    <Clock className="h-3 w-3" />
                    <span>{locale === 'en' ? 'State Window' : 'Khung thời gian'}</span>
                  </div>
                  <div className="mt-0.5 font-mono-tabular font-medium text-slate-900">
                    t = {selectedUnit.state_start_time} → {selectedUnit.state_end_time}
                  </div>
                </div>
              </div>

              {assignedRoute && (
                <div className="border-t border-stone-100 pt-2.5 text-xs space-y-1">
                  <div className="font-semibold text-slate-800">
                    {locale === 'en' ? 'Active Route:' : 'Tuyến đường:'} {t(assignedRoute.name, locale)}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono-tabular text-[11px] text-slate-600">
                    <span>
                      {locale === 'en' ? 'Straight-line:' : 'Chim bay:'}{' '}
                      {assignedRoute.distances.straight_line_km} km
                    </span>
                    {assignedRoute.distances.land_route_km && (
                      <span>
                        {locale === 'en' ? 'Est. Land:' : 'Đường bộ:'} ~
                        {assignedRoute.distances.land_route_km} km
                      </span>
                    )}
                    {assignedRoute.distances.river_route_km && (
                      <span>
                        {locale === 'en' ? 'Est. River/Sea:' : 'Đường thủy:'} ~
                        {assignedRoute.distances.river_route_km} km
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {t(assignedRoute.distances.distance_note, locale)}
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <History className="h-3.5 w-3.5" />
                <span>{locale === 'en' ? 'Unit Event History' : 'Lịch sử hoạt động'}</span>
              </div>
              <div className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
                {selectedUnit.event_history.map((h) => (
                  <div key={`${h.event_id}-${h.state}`} className="px-3 py-2 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">
                        {String(h.sequence_index).padStart(2, '0')}. {t(h.title, locale)}
                      </span>
                      <span className="font-mono-tabular text-[10px] font-semibold text-slate-600">
                        {h.state}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600">{t(h.action_summary, locale)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'timeline' && (
          <div className="space-y-2" data-testid="timeline-event-list">
            {scenario.events.map((evt) => {
              const isCurrent = evt.event_id === activeEvent.event_id;
              const isPast = evt.sequence_index < activeEvent.sequence_index;
              return (
                <button
                  key={evt.event_id}
                  type="button"
                  onClick={() => onSeekEvent(evt.start_time)}
                  className={`w-full flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                    isCurrent
                      ? 'border-rose-700 bg-rose-50/70'
                      : 'border-stone-200 bg-white hover:bg-stone-50'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded text-xs font-mono-tabular font-bold ${
                      isCurrent
                        ? 'bg-rose-700 text-white'
                        : isPast
                          ? 'bg-slate-800 text-white'
                          : 'bg-stone-200 text-slate-700'
                    }`}
                  >
                    {String(evt.sequence_index).padStart(2, '0')}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono-tabular text-slate-500">
                        {t(evt.time_label, locale)}
                      </span>
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        {evt.recommended_scale}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-slate-900 leading-snug">
                      {t(evt.title, locale)}
                    </div>
                  </div>
                  {isPast && <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-1" />}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
