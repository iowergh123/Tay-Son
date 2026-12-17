export type Locale = 'en' | 'vi';

export interface LocalizedText {
  en: string;
  vi: string;
}

export interface GeoCoord {
  lat: number;
  lng: number;
}

export interface ProjectedPoint {
  x: number;
  y: number;
}

export type CertaintyLevel = 'confirmed' | 'estimate' | 'reconstruction';

export type LocationCategory = 'citadel' | 'fort' | 'camp' | 'crossing' | 'pass' | 'settlement';

export interface LocationNode {
  location_id: string;
  name: LocalizedText;
  modern_reference: LocalizedText;
  coord: GeoCoord;
  category: LocationCategory;
  is_primary_landmark?: boolean;
  certainty: CertaintyLevel;
  label_anchor?: 'left' | 'right' | 'top' | 'bottom';
  notes?: LocalizedText;
}

export type TerrainCategory = 'plain' | 'river' | 'marsh_lake' | 'hill' | 'mountain' | 'forest' | 'sea';

export interface TerrainFeature {
  terrain_id: string;
  name: LocalizedText;
  category: TerrainCategory;
  geometry_type: 'polygon' | 'polyline';
  coords: GeoCoord[];
  width_km?: number;
  tactical_effect: LocalizedText;
}

export type TacticalObjectCategory = 'citadel' | 'fort' | 'camp' | 'bridge' | 'ferry' | 'pass' | 'gate';

export interface TacticalObject {
  object_id: string;
  name: LocalizedText;
  category: TacticalObjectCategory;
  location_id: string;
  coord: GeoCoord;
  capture_time?: number;
  sever_time?: number;
  certainty: CertaintyLevel;
  tactical_role: LocalizedText;
}

export type RouteSemanticType =
  | 'advance_main'
  | 'advance_flank'
  | 'advance_river'
  | 'feint'
  | 'ambush'
  | 'withdrawal';

export interface RouteDistances {
  straight_line_km: number;
  land_route_km?: number;
  river_route_km?: number;
  distance_note: LocalizedText;
}

export interface RouteDefinition {
  route_id: string;
  name: LocalizedText;
  owner_unit_id: string;
  semantic_type: RouteSemanticType;
  waypoints: GeoCoord[];
  active_start_time: number;
  active_end_time: number;
  certainty: CertaintyLevel;
  distances: RouteDistances;
}

export type UnitState =
  | 'HOLD'
  | 'MOVE'
  | 'DEPLOY'
  | 'FIGHT'
  | 'CAPTURED'
  | 'OBJECTIVE_SECURED';

export type Faction = 'tay_son' | 'qing';

export interface UnitTimelineSegment {
  segment_id: string;
  event_id: string;
  state: UnitState;
  state_start_time: number;
  state_end_time: number;
  anchor_coord: GeoCoord;
  destination: GeoCoord | null;
  route_id: string | null;
  arrival_next_state?: UnitState;
  objective_location_id: string;
  action_summary: LocalizedText;
  certainty: CertaintyLevel;
}

export interface UnitDefinition {
  unit_id: string;
  unit_name: LocalizedText;
  short_code: string;
  faction: Faction;
  commander: LocalizedText;
  role: LocalizedText;
  segments: UnitTimelineSegment[];
}

export type MapScaleMode = 'overview' | 'tactical';

export interface CampaignEvent {
  event_id: string;
  sequence_index: number;
  time_label: LocalizedText;
  phase_label: LocalizedText;
  title: LocalizedText;
  primary_location_id: string;
  recommended_scale: MapScaleMode;
  tactical_focus_bounds?: {
    min_lat: number;
    max_lat: number;
    min_lng: number;
    max_lng: number;
  };
  start_time: number;
  end_time: number;
  participating_unit_ids: string[];
  action_summary: LocalizedText;
  historical_certainty_note: LocalizedText;
  expected_state_changes: LocalizedText;
  next_event_condition: LocalizedText;
  tactical_key: LocalizedText;
}

export interface LegendEntry {
  semantic_type: RouteSemanticType;
  label: LocalizedText;
  description: LocalizedText;
  color: string;
  stroke_width: number;
  dash_array: string;
  line_style_label: LocalizedText;
  direction_label: LocalizedText;
  arrowhead_style: 'solid' | 'wedge' | 'hollow' | 'chevron';
}

export interface CampaignScenario {
  scenario_id: string;
  title: LocalizedText;
  duration: number;
  locations: LocationNode[];
  terrain: TerrainFeature[];
  tactical_objects: TacticalObject[];
  routes: RouteDefinition[];
  units: UnitDefinition[];
  events: CampaignEvent[];
  legend: LegendEntry[];
}

export interface DerivedUnitSnapshot {
  unit_id: string;
  unit_name: LocalizedText;
  short_code: string;
  faction: Faction;
  commander: LocalizedText;
  role: LocalizedText;
  current_position: GeoCoord;
  destination: GeoCoord | null;
  route_id: string | null;
  state: UnitState;
  state_start_time: number;
  state_end_time: number;
  event_id: string;
  progress: number;
  heading_deg: number;
  objective_location_id: string;
  action_summary: LocalizedText;
  certainty: CertaintyLevel;
  event_history: Array<{
    event_id: string;
    sequence_index: number;
    title: LocalizedText;
    time_label: LocalizedText;
    state: UnitState;
    action_summary: LocalizedText;
  }>;
}

export interface DerivedRouteSnapshot {
  route: RouteDefinition;
  visibility: 'future' | 'active' | 'completed';
  completed_progress: number;
}

export interface DerivedTacticalObjectSnapshot {
  object: TacticalObject;
  status: 'intact' | 'captured' | 'severed' | 'secured';
}

export interface SimulationSnapshot {
  clock_time: number;
  active_event: CampaignEvent;
  thang_long_status: 'qing_occupied' | 'tay_son_liberated';
  units: DerivedUnitSnapshot[];
  routes: DerivedRouteSnapshot[];
  tactical_objects: DerivedTacticalObjectSnapshot[];
}

export interface ValidationIssue {
  code:
    | 'MISSING_DESTINATION'
    | 'INVALID_ROUTE_REF'
    | 'INVALID_LOCATION_REF'
    | 'INVALID_UNIT_REF'
    | 'OVERLAPPING_TIME_RANGE'
    | 'TIME_GAP'
    | 'UNDEFINED_STATE'
    | 'INVALID_ROUTE_GEOMETRY'
    | 'INVALID_COORDINATE';
  severity: 'error' | 'warning';
  message: string;
  entity_id?: string;
}

export interface LayerVisibility {
  terrain: boolean;
  rivers: boolean;
  labels: boolean;
  units: boolean;
  routes: boolean;
  legend: boolean;
}
