export type SweepDirection = 'forward' | 'reverse';

export type Marker = {
  id: string;
  name: string;
  position: number;   // 墙面归一化坐标 0–1
  occluded: boolean;  // 被窗框挡住
  trusted: boolean;   // 读数可信
};

export type SweepReading = {
  time: number;       // 播放时刻（秒）
  position: number;   // 量得的台架位置 0–1
  markerId?: string;  // 对应立面标点；缺省表示驻留读数
};

export type SweepPass = {
  id: string;
  name: string;
  direction: SweepDirection;
  speed: number;              // 定位速度（幅/秒）
  role: 'fit' | 'verify';     // fit=参与拟合，verify=留作核对
  readings: SweepReading[];
};

export type PatternTarget = {
  id: string;
  name: string;
  position: number;  // 纹样中心 0–1
  width: number;     // 纹样带宽 0–1
};

export type SweepSession = {
  wall: string;
  speedRange: [number, number];  // 可试定位速度（幅/秒）
  dwellRange: [number, number];  // 停留区间（秒）
  markers: Marker[];
  targets: PatternTarget[];
  passes: SweepPass[];
};

const round3 = (value: number) => Math.round(value*1000)/1000;

// 确定性的量测噪声（±0.004），让示例扫片每次加载都一致
function jitter(key: string) {
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash*31+key.charCodeAt(i))%997;
  return ((hash%9)-4)/1000;
}

const sampleMarkers: Marker[] = Array.from({ length: 19 }, (_, i) => {
  const n = i+1;
  return {
    id: 'm'+String(n*5).padStart(2, '0'),
    name: '标点 '+String(n*5).padStart(2, '0'),
    position: n*0.05,
    occluded: n === 6 || n === 13,  // 标点 30 / 65 被西、东窗框挡住
    trusted: n !== 17,              // 标点 85 玻璃反光，读数不可信
  };
});

function buildPass(id: string, name: string, direction: SweepDirection, speed: number,
  role: 'fit' | 'verify', skip: [number, number], dwell: { after: number; at: number[] }[] = []): SweepPass {
  const step = 0.05/speed;
  const ordered = [...sampleMarkers].sort((a, b) => direction === 'forward' ? a.position-b.position : b.position-a.position);
  const readings: SweepReading[] = [];
  let time = 0, kept = -1;
  for (const marker of ordered) {
    if (marker.position > skip[0] && marker.position < skip[1]) continue;  // 转向挡位跳过：无读数
    if (marker.occluded) { time += step; continue; }                       // 窗框挡住：无读数，时间照走
    const straddle = kept >= 0 && ((kept <= skip[0] && marker.position >= skip[1]) || (kept >= skip[1] && marker.position <= skip[0]));
    time += straddle ? 0.13 : step;                                        // 挡位跳变只在一瞬间
    readings.push({ time: round3(time), markerId: marker.id,
      position: round3(marker.position+jitter(id+marker.id)+(marker.trusted ? 0 : 0.021)) });
    kept = marker.position;
    for (const stop of dwell.filter(item => item.after === marker.position))
      for (const position of stop.at) { time += 0.6; readings.push({ time: round3(time), position }); }
  }
  return { id, name, direction, speed, role, readings };
}

// 示例：投影机扫过灯塔形侧墙。正向在 0.45–0.55 跳过一次窄纹，回扫跳点不同（0.40–0.50）。
export const initialSweepSession: SweepSession = {
  wall: '灯塔形侧墙',
  speedRange: [0.04, 0.06],
  dwellRange: [1.5, 6],
  markers: sampleMarkers,
  targets: [
    { id: 'tide',    name: '潮纹带',   position: 0.16, width: 0.06 },
    { id: 'lattice', name: '窗格纹',   position: 0.30, width: 0.04 },
    { id: 'star',    name: '星芒窄带', position: 0.42, width: 0.04 },
    { id: 'echo',    name: '回声纹',   position: 0.48, width: 0.04 },
    { id: 'stripe',  name: '灯塔窄纹', position: 0.53, width: 0.04 },
    { id: 'glow',    name: '余辉带',   position: 0.76, width: 0.04 },
  ],
  passes: [
    buildPass('fwd-1', '正向扫片 A', 'forward', 0.05, 'fit', [0.45, 0.55]),
    buildPass('fwd-2', '正向扫片 B', 'forward', 0.06, 'fit', [0.45, 0.55]),
    buildPass('rev-1', '回扫片 A', 'reverse', 0.05, 'fit', [0.40, 0.50]),
    buildPass('rev-2', '回扫片 B', 'reverse', 0.04, 'fit', [0.40, 0.50]),
    buildPass('rev-check', '回扫核对片 · 未参与拟合', 'reverse', 0.05, 'verify', [0.40, 0.50],
      [{ after: 0.55, at: [0.526, 0.529, 0.527] }]),
  ],
};

export function parseSweepSession(text: string): SweepSession {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error('文件不是有效的 JSON。'); }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new Error('扫片文件需为 JSON 对象。');
  const root = data as Record<string, unknown>;
  const isNum = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
  const pos = (value: unknown, what: string) => {
    if (!isNum(value) || value < 0 || value > 1) throw new Error(what+' 需为 0–1 之间的数。');
    return value;
  };
  if (!Array.isArray(root.markers) || !root.markers.length) throw new Error('缺少立面标点数组 markers。');
  const markers: Marker[] = root.markers.map((raw, i) => {
    const m = (raw ?? {}) as Record<string, unknown>;
    const id = typeof m.id === 'string' && m.id ? m.id : 'm'+(i+1);
    return { id, name: typeof m.name === 'string' && m.name ? m.name : id,
      position: pos(m.position, '标点 '+id+' 的 position'),
      occluded: m.occluded === true, trusted: m.trusted !== false };
  });
  const ids = new Set<string>();
  for (const marker of markers) {
    if (ids.has(marker.id)) throw new Error('标点 id 重复：'+marker.id);
    ids.add(marker.id);
  }
  if (!Array.isArray(root.passes)) throw new Error('缺少扫片数组 passes。');
  const passes: SweepPass[] = root.passes.map((raw, i) => {
    const p = (raw ?? {}) as Record<string, unknown>;
    const id = typeof p.id === 'string' && p.id ? p.id : 'pass-'+(i+1);
    const direction = p.direction;
    if (direction !== 'forward' && direction !== 'reverse') throw new Error('扫片 '+id+' 的 direction 只能是 forward 或 reverse。');
    const role = p.role === undefined ? 'fit' : p.role;
    if (role !== 'fit' && role !== 'verify') throw new Error('扫片 '+id+' 的 role 只能是 fit 或 verify。');
    if (!isNum(p.speed) || p.speed <= 0) throw new Error('扫片 '+id+' 的 speed 需为正数。');
    if (!Array.isArray(p.readings)) throw new Error('扫片 '+id+' 缺少读数数组 readings。');
    const readings: SweepReading[] = p.readings.map((entry, j) => {
      const r = (entry ?? {}) as Record<string, unknown>;
      if (!isNum(r.time) || r.time < 0) throw new Error('扫片 '+id+' 第 '+(j+1)+' 条读数缺少有效的播放时刻 time。');
      const reading: SweepReading = { time: r.time, position: pos(r.position, '扫片 '+id+' 第 '+(j+1)+' 条读数的 position') };
      if (r.markerId !== undefined) {
        if (typeof r.markerId !== 'string' || !ids.has(r.markerId)) throw new Error('扫片 '+id+' 第 '+(j+1)+' 条读数引用了不存在的标点。');
        reading.markerId = r.markerId;
      }
      return reading;
    });
    return { id, name: typeof p.name === 'string' && p.name ? p.name : id, direction, role, speed: p.speed, readings };
  });
  const targets: PatternTarget[] = Array.isArray(root.targets) ? root.targets.map((raw, i) => {
    const t = (raw ?? {}) as Record<string, unknown>;
    const id = typeof t.id === 'string' && t.id ? t.id : 'target-'+(i+1);
    if (!isNum(t.width) || t.width <= 0 || t.width > 1) throw new Error('纹样 '+id+' 的 width 需为 0–1 之间的数。');
    return { id, name: typeof t.name === 'string' && t.name ? t.name : id,
      position: pos(t.position, '纹样 '+id+' 的 position'), width: t.width };
  }) : [];
  const range = (value: unknown, fallback: [number, number], what: string): [number, number] => {
    if (value === undefined) return fallback;
    if (!Array.isArray(value) || value.length !== 2 || !isNum(value[0]) || !isNum(value[1]) || value[0] <= 0 || value[0] > value[1])
      throw new Error(what+' 需为 [下限, 上限]。');
    return [value[0], value[1]];
  };
  const speeds = passes.map(pass => pass.speed);
  return {
    wall: typeof root.wall === 'string' && root.wall ? root.wall : '未命名墙面',
    speedRange: range(root.speedRange, speeds.length ? [Math.min(...speeds), Math.max(...speeds)] : [0.04, 0.06], 'speedRange'),
    dwellRange: range(root.dwellRange, [1.5, 6], 'dwellRange'),
    markers, targets, passes,
  };
}
