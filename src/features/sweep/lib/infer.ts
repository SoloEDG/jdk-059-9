import type { Marker, SweepDirection, SweepPass, SweepSession } from '../model/session';

export type Interval = { lo: number; hi: number };
export type UnknownInterval = Interval & { reason: string };
export type DirectionModel = {
  direction: SweepDirection;
  coverage: Interval[];   // 可信驻留区：由可信读数逐段链接，不跨跳变段插值
  gaps: Interval[];       // 转向挡位造成的跳变间隙
  rms: number;            // 可信读数的拟合残差
  readings: number;       // 参与拟合的可信读数
};
export type SweepInference = {
  forward: DirectionModel;
  reverse: DirectionModel;
  unknown: UnknownInterval[];
  bothGap: Interval[];    // 两个方向都跳过：不可达
};

export const EDGE_MARGIN = 0.025;  // 距可信区边界不足此值即视为边缘驻留
const LINK_FACTOR = 1.6;   // 相邻读数间距 ≤ 1.6×标点中位间距 才链接成同一可信段
const SNAP_FACTOR = 0.5;   // 位置突变且耗时 ≤ 0.5×正常步长 判定为挡位跳变

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a-b);
  const mid = sorted.length >> 1;
  return sorted.length%2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
}

function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = list.map(iv => ({ ...iv })).sort((a, b) => a.lo-b.lo);
  const merged: Interval[] = [];
  for (const iv of sorted) {
    const last = merged.at(-1);
    if (last && iv.lo <= last.hi+1e-9) last.hi = Math.max(last.hi, iv.hi);
    else merged.push(iv);
  }
  return merged;
}

export function markerLookup(session: SweepSession) {
  return new Map(session.markers.map(marker => [marker.id, marker]));
}

export function isTrusted(reading: { markerId?: string }, markers: Map<string, Marker>): boolean {
  if (!reading.markerId) return true;  // 驻留读数
  const marker = markers.get(reading.markerId);
  return !!marker && marker.trusted && !marker.occluded;
}

// 读数对应的参考位置：标点取真值，驻留读数取量测值
function reference(reading: { position: number; markerId?: string }, markers: Map<string, Marker>): number {
  const marker = reading.markerId ? markers.get(reading.markerId) : undefined;
  return marker ? marker.position : reading.position;
}

export function sweepThresholds(session: SweepSession, direction: SweepDirection) {
  const ordered = session.markers.map(marker => marker.position).sort((a, b) => a-b);
  const spacings: number[] = [];
  for (let i = 1; i < ordered.length; i++) spacings.push(ordered[i]-ordered[i-1]);
  const link = LINK_FACTOR*(median(spacings) || 0.05);
  const markers = markerLookup(session);
  const steps: number[] = [];
  for (const pass of session.passes.filter(item => item.role === 'fit' && item.direction === direction)) {
    const readings = pass.readings.filter(reading => isTrusted(reading, markers)).slice().sort((a, b) => a.time-b.time);
    for (let i = 1; i < readings.length; i++) {
      const dt = readings[i].time-readings[i-1].time;
      const dp = Math.abs(reference(readings[i], markers)-reference(readings[i-1], markers));
      if (dt > 0 && dp <= link) steps.push(dt);
    }
  }
  return { link, snap: SNAP_FACTOR*(median(steps) || 1) };
}

// 跳变间隙：时间连续（耗时极短）但位置跨度超过链接阈值
export function passGaps(passes: SweepPass[], markers: Map<string, Marker>, link: number, snap: number): Interval[] {
  const gaps: Interval[] = [];
  for (const pass of passes) {
    const readings = pass.readings.filter(reading => isTrusted(reading, markers)).slice().sort((a, b) => a.time-b.time);
    for (let i = 1; i < readings.length; i++) {
      const a = reference(readings[i-1], markers), b = reference(readings[i], markers);
      const dt = readings[i].time-readings[i-1].time;
      if (dt > 0 && dt <= snap && Math.abs(b-a) > link) gaps.push({ lo: Math.min(a, b), hi: Math.max(a, b) });
    }
  }
  return mergeIntervals(gaps);
}

function directionModel(session: SweepSession, direction: SweepDirection): DirectionModel {
  const markers = markerLookup(session);
  const passes = session.passes.filter(pass => pass.role === 'fit' && pass.direction === direction);
  const { link, snap } = sweepThresholds(session, direction);
  const positions: number[] = [];
  let squares = 0, count = 0;
  for (const pass of passes) for (const reading of pass.readings) {
    if (!isTrusted(reading, markers)) continue;
    positions.push(reference(reading, markers));
    const marker = reading.markerId ? markers.get(reading.markerId) : undefined;
    if (marker) { squares += (reading.position-marker.position)**2; count++; }
  }
  positions.sort((a, b) => a-b);
  const coverage: Interval[] = [];
  for (const position of positions) {
    const last = coverage.at(-1);
    if (last && position-last.hi <= link) last.hi = position;
    else coverage.push({ lo: position, hi: position });
  }
  return { direction, coverage, gaps: passGaps(passes, markers, link, snap),
    rms: count ? Math.sqrt(squares/count) : 0, readings: count };
}

export function inferSweep(session: SweepSession): SweepInference {
  const forward = directionModel(session, 'forward');
  const reverse = directionModel(session, 'reverse');
  const bothGap = mergeIntervals(forward.gaps.flatMap(f => reverse.gaps
    .map(r => ({ lo: Math.max(f.lo, r.lo), hi: Math.min(f.hi, r.hi) }))
    .filter(iv => iv.hi > iv.lo)));
  const explained = mergeIntervals([...forward.coverage, ...reverse.coverage, ...forward.gaps, ...reverse.gaps]);
  const unknown: UnknownInterval[] = [];
  let cursor = 0;
  for (const iv of explained) {
    if (iv.lo > cursor+1e-9) unknown.push({ lo: cursor, hi: iv.lo, reason: '' });
    cursor = Math.max(cursor, iv.hi);
  }
  if (cursor < 1-1e-9) unknown.push({ lo: cursor, hi: 1, reason: '' });
  for (const iv of unknown) {
    const inside = session.markers.filter(marker => marker.position > iv.lo-1e-9 && marker.position < iv.hi+1e-9);
    const reasons = new Set<string>();
    if (inside.some(marker => marker.occluded)) reasons.add('窗框遮挡');
    if (inside.some(marker => !marker.trusted)) reasons.add('读数不可信');
    iv.reason = [...reasons].join('、') || '扫掠未覆盖';
  }
  return { forward, reverse, unknown, bothGap };
}
