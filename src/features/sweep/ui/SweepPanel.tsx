import { useRef } from 'react';
import { FileUp, RotateCcw } from 'lucide-react';
import type { SweepDirection, SweepSession } from '../model/session';
import type { SweepInference } from '../lib/infer';
import type { RehearsalPlan } from '../lib/plan';
import type { VerifyRow } from '../lib/verify';

const DIR_LABEL: Record<SweepDirection, string> = { forward: '正向', reverse: '回扫' };
const STATUS_LABEL = { hold: '可驻留', edge: '边缘驻留', unreachable: '不可达', unknown: '需补测' } as const;
const STATUS_CLASS = { hold: 'hold', edge: 'edge', unreachable: 'bad', unknown: 'dim' } as const;
const STATUS_COLOR = { hold: '#9ec49a', edge: '#e8c26a', unreachable: '#d9574a', unknown: '#8f8578' } as const;
const VERDICT_CLASS: Record<string, string> = { '符合': 'hold', '偏移': 'edge', '未覆盖': 'dim', '无核对片': 'dim', '仍跳过': 'bad' };
const fmt = (value: number) => value.toFixed(2);

export function SweepPanel({ session, inference, plan, checks, importFile, reset }: {
  session: SweepSession;
  inference: SweepInference;
  plan: RehearsalPlan;
  checks: VerifyRow[];
  importFile: (file: File) => void;
  reset: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const X = (u: number) => 46+u*946;
  const lanes = [
    { model: inference.forward, y: 22, label: '正向', color: '#7ea8d8' },
    { model: inference.reverse, y: 41, label: '回扫', color: '#ffaf82' },
  ];
  const gapText = (list: { lo: number; hi: number }[]) => list.map(iv => fmt(iv.lo)+'–'+fmt(iv.hi)).join('、') || '无';
  return <section className="panel sweep-panel" aria-labelledby="sweep-heading">
    <div className="section-heading">
      <h2 id="sweep-heading">扫掠定位排练 · {session.wall}</h2>
      <div className="timeline-actions">
        <button className="subtle" onClick={() => input.current?.click()}><FileUp size={15}/>导入扫片</button>
        <input ref={input} hidden type="file" accept="application/json,.json" aria-label="导入扫片" onChange={event => {
          const file = event.currentTarget.files?.[0];
          if (file) importFile(file);
          event.currentTarget.value = '';
        }}/>
        <button className="subtle" onClick={reset}><RotateCcw size={15}/>复位示例</button>
      </div>
    </div>
    <div className="sweep-summary">
      <span className="chip">正向拟合 RMS <strong>{inference.forward.rms.toFixed(3)}</strong> · {inference.forward.readings} 读数</span>
      <span className="chip">回扫拟合 RMS <strong>{inference.reverse.rms.toFixed(3)}</strong> · {inference.reverse.readings} 读数</span>
      <span className="chip">正向跳变 <strong>{gapText(inference.forward.gaps)}</strong></span>
      <span className="chip">回扫跳变 <strong>{gapText(inference.reverse.gaps)}</strong></span>
      <span className="chip">未知区 <strong>{inference.unknown.length}</strong> 段</span>
      <span className="chip">可试速度 {fmt(session.speedRange[0])}–{fmt(session.speedRange[1])} 幅/秒 · 停留 {session.dwellRange[0]}–{session.dwellRange[1]} 秒</span>
    </div>
    <p className="sweep-warn">正向拟合良好不代表同一位置可由回扫到达；跳过的投影范围不做插值，未覆盖的位置标为未知。</p>
    <svg className="sweep-profile" viewBox="0 0 1000 100" role="img" aria-label="墙面定位区间图">
      <defs>
        <pattern id="sweep-unknown" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="7" height="7" fill="#2b2624"/><line x1="0" y1="0" x2="0" y2="7" stroke="#4a423c" strokeWidth="2"/>
        </pattern>
        <pattern id="sweep-skip" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
          <rect width="6" height="6" fill="#3a2422"/><line x1="0" y1="0" x2="0" y2="6" stroke="#d9574a" strokeWidth="1.6"/>
        </pattern>
      </defs>
      {inference.unknown.map(iv => <rect key={'u'+iv.lo} x={X(iv.lo)} y={16} width={Math.max(1.5, X(iv.hi)-X(iv.lo))} height={44} fill="url(#sweep-unknown)">
        <title>{'未知区 · '+iv.reason}</title></rect>)}
      {inference.bothGap.map(iv => <rect key={'b'+iv.lo} x={X(iv.lo)} y={16} width={Math.max(1.5, X(iv.hi)-X(iv.lo))} height={44} fill="#d9574a" opacity=".22">
        <title>双向都跳过 · 不可达</title></rect>)}
      {lanes.map(lane => <g key={lane.model.direction}>
        <text className="lane-label" x={8} y={lane.y+10}>{lane.label}</text>
        {lane.model.coverage.map(iv => <rect key={iv.lo} x={X(iv.lo)} y={lane.y} width={Math.max(1.5, X(iv.hi)-X(iv.lo))} height={13} rx={2} fill={lane.color} opacity=".82"/>)}
        {lane.model.gaps.map(iv => <rect key={iv.lo} x={X(iv.lo)} y={lane.y} width={Math.max(1.5, X(iv.hi)-X(iv.lo))} height={13} fill="url(#sweep-skip)">
          <title>{lane.label+'跳变间隙'}</title></rect>)}
      </g>)}
      {plan.moves.map(move => {
        const color = STATUS_COLOR[move.status];
        return <g key={move.target.id}>
          <line x1={X(move.target.position)} y1={17} x2={X(move.target.position)} y2={60} stroke={color} strokeDasharray="3 3"/>
          <rect x={X(move.band.lo)} y={62} width={Math.max(2, X(move.band.hi)-X(move.band.lo))} height={4} fill={color} opacity=".6"/>
          <circle cx={X(move.target.position)} cy={10} r={7} fill="#201e20" stroke={color}/>
          <text className="flag-label" x={X(move.target.position)} y={13.5} fill={color}>
            {move.order ?? (move.status === 'unreachable' ? '✕' : '?')}</text>
          <title>{move.target.name+' · '+STATUS_LABEL[move.status]}</title>
        </g>;
      })}
      {session.markers.map(marker => <g key={marker.id}>
        {marker.occluded
          ? <path d={'M'+(X(marker.position)-3)+' 68 l6 6 M'+(X(marker.position)+3)+' 68 l-6 6'} stroke="#d9574a" strokeWidth={1.4}/>
          : marker.trusted
            ? <line x1={X(marker.position)} y1={68} x2={X(marker.position)} y2={74} stroke="#8f8578"/>
            : <circle cx={X(marker.position)} cy={71} r={2.6} fill="none" stroke="#8f8578"/>}
        <title>{marker.name+' · '+(marker.occluded ? '窗框遮挡' : marker.trusted ? '读数可信' : '读数不可信')}</title>
      </g>)}
      <line x1={46} y1={80} x2={992} y2={80} stroke="#3b373a"/>
      {[0, .2, .4, .6, .8, 1].map(tick => <g key={tick}>
        <line x1={X(tick)} y1={80} x2={X(tick)} y2={84} stroke="#3b373a"/>
        <text className="axis-label" x={X(tick)} y={95}>{tick.toFixed(1)}</text>
      </g>)}
    </svg>
    <div className="sweep-legend">
      <span><i style={{ background: '#7ea8d8' }}/>正向可信区</span>
      <span><i style={{ background: '#ffaf82' }}/>回扫可信区</span>
      <span><i className="sw-skip"/>跳变间隙</span>
      <span><i style={{ background: '#d9574a', opacity: .45 }}/>双向跳过</span>
      <span><i className="sw-unknown"/>未知区</span>
      <span>标点：竖线 可信 · ✕ 窗框遮挡 · ○ 不可信</span>
    </div>
    <div className="sweep-columns">
      <div>
        <h3>排练动作</h3>
        <table className="sweep-table">
          <thead><tr><th>#</th><th>纹样</th><th>落点</th><th>区域边界</th><th>进入</th><th>速度</th><th>停留</th><th>状态</th></tr></thead>
          <tbody>{plan.moves.map(move => <tr key={move.target.id}>
            <td className="num">{move.order ?? '—'}</td>
            <td>{move.target.name}</td>
            <td className="num">{fmt(move.target.position)}</td>
            <td className="num">{fmt(move.band.lo)}–{fmt(move.band.hi)}</td>
            <td>{move.approach ? DIR_LABEL[move.approach] : '—'}</td>
            <td className="num">{move.speed !== undefined ? move.speed.toFixed(2) : '—'}</td>
            <td className="num">{move.dwell !== undefined ? move.dwell.toFixed(1)+'s' : '—'}</td>
            <td><span className={'tag '+STATUS_CLASS[move.status]}>{STATUS_LABEL[move.status]}</span>
              {move.notes.map(note => <span className="note" key={note}>{note}</span>)}</td>
          </tr>)}</tbody>
        </table>
        {plan.reversal !== undefined &&
          <p className="note">换向点 ≈{fmt(plan.reversal)}（双向可信区）；正向行程结束后途经未知区不停留，折返后执行回扫行程。</p>}
      </div>
      <div>
        <h3>回扫核对 · 未参与拟合的扫片</h3>
        {checks.length ? <table className="sweep-table">
          <thead><tr><th>纹样</th><th>台架方向</th><th>区域边界</th><th>核对片</th><th>实际落点</th><th>偏差</th><th>结论</th></tr></thead>
          <tbody>{checks.map(row => <tr key={row.targetId}>
            <td>{row.name}</td>
            <td>{DIR_LABEL[row.approach]}</td>
            <td className="num">{fmt(row.band.lo)}–{fmt(row.band.hi)}</td>
            <td>{row.passes.join('、') || '—'}</td>
            <td className="num">{row.observed !== undefined ? row.observed.toFixed(3) : '—'}</td>
            <td className="num">{row.deviation !== undefined ? (row.deviation >= 0 ? '+' : '')+row.deviation.toFixed(3) : '—'}</td>
            <td><span className={'tag '+VERDICT_CLASS[row.verdict]}>
              {row.verdict === '仍跳过' ? DIR_LABEL[row.approach]+'仍跳过' : row.verdict}</span>
              {row.scatter !== undefined && <span className="note">驻留散布 {row.scatter.toFixed(3)}</span>}</td>
          </tr>)}</tbody>
        </table> : <p className="note">没有可核对的驻留动作。</p>}
        {checks.some(row => row.verdict === '无核对片') &&
          <p className="note">部分行程缺少对应方向的核对片，建议补录未参与拟合的扫片再核对。</p>}
      </div>
    </div>
  </section>;
}
