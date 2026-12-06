import type { SweepDirection, SweepSession } from '../model/session';
import type { Interval } from './infer';
import { markerLookup, passGaps, sweepThresholds } from './infer';
import type { RehearsalPlan } from './plan';

export type VerifyVerdict = '符合' | '偏移' | '未覆盖' | '无核对片' | '仍跳过';
export type VerifyRow = {
  targetId: string;
  name: string;
  approach: SweepDirection;  // 台架方向
  band: Interval;            // 当时用的区域边界
  passes: string[];          // 参与核对的扫片
  observed?: number;         // 实际落点（驻留读数均值）
  scatter?: number;          // 驻留散布
  deviation?: number;        // 实际落点 - 计划落点
  verdict: VerifyVerdict;
};

const LAND_TOL = 0.02;  // 落点容差：驻留读数与计划落点的距离上限
const DEV_TOL = 0.01;   // 偏差容差：超过则记为偏移

// 只用未参与拟合（role=verify）且台架方向一致的扫片核对实际落点
export function verifyRehearsal(session: SweepSession, plan: RehearsalPlan): VerifyRow[] {
  const markers = markerLookup(session);
  const rows: VerifyRow[] = [];
  for (const move of plan.moves) {
    if (!move.approach) continue;
    const passes = session.passes.filter(pass => pass.role === 'verify' && pass.direction === move.approach);
    const base = { targetId: move.target.id, name: move.target.name, approach: move.approach,
      band: move.band, passes: passes.map(pass => pass.name) };
    if (!passes.length) { rows.push({ ...base, verdict: '无核对片' }); continue; }
    const dwells = passes.flatMap(pass => pass.readings)
      .filter(reading => !reading.markerId && Math.abs(reading.position-move.target.position) <= LAND_TOL);
    if (dwells.length) {
      const observed = dwells.reduce((sum, reading) => sum+reading.position, 0)/dwells.length;
      const scatter = Math.max(...dwells.map(reading => reading.position))-Math.min(...dwells.map(reading => reading.position));
      const deviation = observed-move.target.position;
      rows.push({ ...base, observed, scatter, deviation, verdict: Math.abs(deviation) <= DEV_TOL ? '符合' : '偏移' });
      continue;
    }
    const { link, snap } = sweepThresholds(session, move.approach);
    const skipped = passGaps(passes, markers, link, snap)
      .some(gap => gap.lo < move.target.position && move.target.position < gap.hi);
    rows.push({ ...base, verdict: skipped ? '仍跳过' : '未覆盖' });
  }
  return rows;
}
