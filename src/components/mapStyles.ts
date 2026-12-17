import type {
  CertaintyLevel,
  Locale,
  LocalizedText,
  RouteSemanticType,
  UnitState,
} from '../simulation/types';

export interface RouteStyleSpec {
  color: string;
  strokeWidth: number;
  dashArray: string;
  arrowhead: 'solid' | 'wedge' | 'hollow' | 'chevron';
}

export const ROUTE_STYLES: Record<RouteSemanticType, RouteStyleSpec> = {
  advance_main: {
    color: '#b91c1c',
    strokeWidth: 4.5,
    dashArray: '',
    arrowhead: 'solid',
  },
  advance_flank: {
    color: '#c2410c',
    strokeWidth: 4,
    dashArray: '14 4',
    arrowhead: 'solid',
  },
  advance_river: {
    color: '#0f766e',
    strokeWidth: 4,
    dashArray: '12 4 3 4',
    arrowhead: 'solid',
  },
  feint: {
    color: '#1d4ed8',
    strokeWidth: 4,
    dashArray: '3 7',
    arrowhead: 'hollow',
  },
  ambush: {
    color: '#b45309',
    strokeWidth: 4,
    dashArray: '8 5',
    arrowhead: 'wedge',
  },
  withdrawal: {
    color: '#475569',
    strokeWidth: 3.5,
    dashArray: '10 7',
    arrowhead: 'chevron',
  },
};

export function t(text: LocalizedText, locale: Locale): string {
  return text[locale];
}

export const UNIT_STATE_META: Record<
  UnitState,
  {
    label: LocalizedText;
    badgeClass: string;
    symbol: string;
  }
> = {
  HOLD: {
    label: { en: 'HOLD', vi: 'GIỮ VỊ TRÍ (HOLD)' },
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
    symbol: '■',
  },
  MOVE: {
    label: { en: 'MOVE', vi: 'CƠ ĐỘNG (MOVE)' },
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-300',
    symbol: '▶',
  },
  DEPLOY: {
    label: { en: 'DEPLOY', vi: 'TRIỂN KHAI (DEPLOY)' },
    badgeClass: 'bg-sky-50 text-sky-900 border-sky-300',
    symbol: '◆',
  },
  FIGHT: {
    label: { en: 'FIGHT', vi: 'GIAO CHIẾN (FIGHT)' },
    badgeClass: 'bg-rose-50 text-rose-900 border-rose-300',
    symbol: '⚔',
  },
  CAPTURED: {
    label: { en: 'CAPTURED', vi: 'THẤT THỦ / BỊ HẠ' },
    badgeClass: 'bg-stone-200 text-stone-700 border-stone-400',
    symbol: '✕',
  },
  OBJECTIVE_SECURED: {
    label: { en: 'OBJECTIVE_SECURED', vi: 'HOÀN THÀNH MỤC TIÊU' },
    badgeClass: 'bg-emerald-50 text-emerald-900 border-emerald-300',
    symbol: '★',
  },
};

export const CERTAINTY_META: Record<
  CertaintyLevel,
  {
    label: LocalizedText;
    textClass: string;
  }
> = {
  confirmed: {
    label: { en: 'Confirmed Record', vi: 'Sử liệu xác thực' },
    textClass: 'text-emerald-800',
  },
  estimate: {
    label: { en: 'Historical Estimate', vi: 'Ước lượng lịch sử' },
    textClass: 'text-amber-800',
  },
  reconstruction: {
    label: { en: 'Tactical Reconstruction', vi: 'Tái dựng chiến thuật' },
    textClass: 'text-slate-700',
  },
};

export function renderArrowheadShape(
  style: RouteStyleSpec['arrowhead'],
  color: string,
  tipX: number,
  tipY: number,
  angleDeg: number,
  scale = 1
): {
  type: 'polygon' | 'polyline';
  points: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
} {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rot = (lx: number, ly: number) =>
    `${(tipX + lx * cos - ly * sin).toFixed(2)},${(tipY + lx * sin + ly * cos).toFixed(2)}`;

  if (style === 'hollow') {
    const pts = [
      rot(0, 0),
      rot(-14 * scale, -7 * scale),
      rot(-14 * scale, 7 * scale),
    ].join(' ');
    return {
      type: 'polygon',
      points: pts,
      fill: '#ffffff',
      stroke: color,
      strokeWidth: 2 * scale,
    };
  }

  if (style === 'chevron') {
    const pts = [
      rot(-13 * scale, -7 * scale),
      rot(0, 0),
      rot(-13 * scale, 7 * scale),
    ].join(' ');
    return {
      type: 'polyline',
      points: pts,
      fill: 'none',
      stroke: color,
      strokeWidth: 2.6 * scale,
    };
  }

  if (style === 'wedge') {
    const pts = [
      rot(0, 0),
      rot(-15 * scale, -8 * scale),
      rot(-10 * scale, 0),
      rot(-15 * scale, 8 * scale),
    ].join(' ');
    return {
      type: 'polygon',
      points: pts,
      fill: color,
      stroke: '#ffffff',
      strokeWidth: 1.2 * scale,
    };
  }

  // solid default
  const pts = [
    rot(0, 0),
    rot(-14 * scale, -6.8 * scale),
    rot(-10.5 * scale, 0),
    rot(-14 * scale, 6.8 * scale),
  ].join(' ');
  return {
    type: 'polygon',
    points: pts,
    fill: color,
    stroke: '#ffffff',
    strokeWidth: 1.2 * scale,
  };
}
