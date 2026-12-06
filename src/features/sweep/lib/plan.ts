import type { PatternTarget, SweepDirection, SweepSession } from '../model/session';
import type { Interval, SweepInference } from './infer';
import { EDGE_MARGIN } from './infer';

export type MoveStatus = 'hold' | 'edge' | 'unreachable' | 'unknown';
export type PlannedMove = {
  target: PatternTarget;
  band: Interval;              // 纹样覆盖的区域边界
  order?: number;              // 排练执行顺序
  approach?: SweepDirection;   // 进入方向（台架方向）
  speed?: number;              // 进入速度（幅/秒）
  dwell?: number;              // 停留时长（秒）
  status: MoveStatus;
  notes: string[];
};
export type RehearsalPlan = { moves: PlannedMove[]; reversal?: number };

const contains = (iv: Interval, band: Interval) => iv.lo <= band.lo+1e-9 && band.hi <= iv.hi+1e-9;
const intersects = (iv: Interval, band: Interval) => iv.lo < band.hi-1e-9 && band.lo < iv.hi-1e-9;

function evaluate(target: PatternTarget, inference: SweepInference,
  speeds: [number, number], dwells: [number, number]): PlannedMove {
  const band = { lo: Math.max(0, target.position-target.width/2), hi: Math.min(1, target.position+target.width/2) };
  const notes: string[] = [];
  const fOK = inference.forward.coverage.some(iv => contains(iv, band));
  const rOK = inference.reverse.coverage.some(iv => contains(iv, band));
  const fGap = inference.forward.gaps.some(iv => intersects(iv, band));
  const rGap = inference.reverse.gaps.some(iv => intersects(iv, band));
  if (!fOK && !rOK) {
    if (fGap && rGap) {
      notes.push('正向与回扫都在此跳过，跳过段不插值');
      return { target, band, status: 'unreachable', notes };
    }
    const unknown = inference.unknown.find(iv => intersects(iv, band));
    if (unknown) {
      notes.push('未知区（'+unknown.reason+'），需补测后再排');
      return { target, band, status: 'unknown', notes };
    }
    if (fGap) notes.push('正向跳过此带，回扫侧可信区不足');
    else if (rGap) notes.push('回扫跳过此带，正向侧可信区不足');
    else notes.push('可信区不足，不安排驻留');
    return { target, band, status: 'unreachable', notes };
  }
  const approach: SweepDirection = fOK ? 'forward' : 'reverse';
  if (fOK && rGap) notes.push('回扫在此跳过，只能正向进入');
  else if (rOK && fGap) notes.push('正向在此跳过，只能回扫进入');
  else notes.push('双向可达，默认正向进入');
  const model = approach === 'forward' ? inference.forward : inference.reverse;
  const interval = model.coverage.find(iv => contains(iv, band))!;
  const margin = Math.min(band.lo-interval.lo, interval.hi-band.hi);
  const edge = margin < EDGE_MARGIN;
  if (edge) notes.push('贴近可信区边界（余量 '+margin.toFixed(2)+'），降速进入并延长停留');
  return { target, band, approach,
    speed: edge ? speeds[0] : (speeds[0]+speeds[1])/2,
    dwell: edge ? dwells[1] : (dwells[0]+dwells[1])/2,
    status: edge ? 'edge' : 'hold', notes };
}

export function planRehearsal(session: SweepSession, inference: SweepInference): RehearsalPlan {
  const evaluated = session.targets.map(target => evaluate(target, inference, session.speedRange, session.dwellRange));
  // 正向行程升序执行，随后回扫行程降序执行，尽量不多次换向
  const forwardLeg = evaluated.filter(move => move.approach === 'forward').sort((a, b) => a.band.lo-b.band.lo);
  const reverseLeg = evaluated.filter(move => move.approach === 'reverse').sort((a, b) => b.band.lo-a.band.lo);
  const waiting = evaluated.filter(move => !move.approach);
  let order = 1;
  for (const move of [...forwardLeg, ...reverseLeg]) move.order = order++;
  let reversal: number | undefined;
  if (forwardLeg.length && reverseLeg.length) {
    const overlaps = inference.forward.coverage.flatMap(f => inference.reverse.coverage
      .map(r => ({ lo: Math.max(f.lo, r.lo), hi: Math.min(f.hi, r.hi) }))
      .filter(iv => iv.hi > iv.lo));
    reversal = overlaps.sort((a, b) => b.hi-a.hi)[0]?.hi;
  }
  return { moves: [...forwardLeg, ...reverseLeg, ...waiting], reversal };
}
