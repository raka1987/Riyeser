// Riyeser Invoices - small charts drawn as SVG (no chart library).
// Point at a bar or dot to see its figure.
import { money } from '../../shared/money.mjs';

const BLUE = '#0b5cff'; const PALE = '#9dbcff'; const ORANGE = '#c8651b';
const niceMax = (v) => { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); return Math.ceil(v / p) * p; };
const short = (v) => (Math.abs(v) >= 1000 ? `$${Math.round(v / 100) / 10}k` : `$${Math.round(v)}`);

export function GroupedBars({ labels, a, b, aName, bName, currency }) {
  const W = 640; const H = 220; const L = 44; const B = 190;
  const max = niceMax(Math.max(...a, ...b, 1));
  const gw = (W - L - 10) / labels.length; const y = (v) => B - (v / max) * (B - 14);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${aName} and ${bName} by month`}>
      {[0, 0.25, 0.5, 0.75, 1].map((f) => <g key={f}><line x1={L} x2={W - 6} y1={y(max * f)} y2={y(max * f)} stroke="#eef1f5" /><text className="axis" x={L - 8} y={y(max * f) + 4} textAnchor="end">{short(max * f)}</text></g>)}
      {labels.map((l, i) => {
        const x = L + i * gw + gw * 0.18; const w = gw * 0.3;
        return (
          <g key={l + i}>
            <rect x={x} y={y(a[i])} width={w} height={B - y(a[i])} rx="3" fill={PALE}><title>{`${l}: ${aName} ${money(a[i], currency)}`}</title></rect>
            <rect x={x + w + 2} y={y(b[i])} width={w} height={B - y(b[i])} rx="3" fill={BLUE}><title>{`${l}: ${bName} ${money(b[i], currency)}`}</title></rect>
            <text className="axis" x={x + w} y={B + 16} textAnchor="middle">{l}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function TwoLines({ labels, a, b, aName, bName, currency }) {
  const W = 420; const H = 200; const L = 40; const R = 34; const B = 170;
  const max = niceMax(Math.max(...a, ...b, 1));
  const x = (i) => L + (i * (W - L - R)) / Math.max(1, labels.length - 1); const y = (v) => B - (v / max) * (B - 12);
  const line = (vals) => vals.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${aName} and ${bName} by month`}>
      {[0, 0.5, 1].map((f) => <g key={f}><line x1={L} x2={W - R} y1={y(max * f)} y2={y(max * f)} stroke="#eef1f5" /><text className="axis" x={L - 6} y={y(max * f) + 4} textAnchor="end">{short(max * f)}</text></g>)}
      {labels.map((l, i) => <text key={i} className="axis" x={x(i)} y={B + 16} textAnchor="middle">{l[0]}</text>)}
      <polyline points={line(a)} fill="none" stroke={BLUE} strokeWidth="2.2" />
      <polyline points={line(b)} fill="none" stroke={ORANGE} strokeWidth="2.2" />
      {a.map((v, i) => <circle key={`a${i}`} cx={x(i)} cy={y(v)} r="3.5" fill={BLUE} stroke="#fff" strokeWidth="1.5"><title>{`${labels[i]}: ${aName} ${money(v, currency)}`}</title></circle>)}
      {b.map((v, i) => <circle key={`b${i}`} cx={x(i)} cy={y(v)} r="3.5" fill={ORANGE} stroke="#fff" strokeWidth="1.5"><title>{`${labels[i]}: ${bName} ${money(v, currency)}`}</title></circle>)}
      <text className="axis" x={W - R + 8} y={y(a[a.length - 1]) + 4} style={{ fill: BLUE, fontWeight: 600 }}>In</text>
      <text className="axis" x={W - R + 8} y={y(b[b.length - 1]) + (Math.abs(y(a[a.length - 1]) - y(b[b.length - 1])) < 12 ? 16 : 4)} style={{ fill: ORANGE, fontWeight: 600 }}>Out</text>
    </svg>
  );
}

export function Spark({ values, color = BLUE }) {
  const max = Math.max(...values, 0.0001);
  const pts = values.map((v, i) => `${(i * 100) / Math.max(1, values.length - 1)},${28 - (v / max) * 24}`).join(' ');
  return <svg viewBox="0 0 100 30" width="100%" height="28" preserveAspectRatio="none" aria-hidden="true"><polyline points={pts} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg>;
}

export function Meter({ value, max, opacity = 1 }) {
  return <div style={{ height: 12, background: '#eef1f5', borderRadius: 99 }}><div style={{ height: '100%', width: `${max ? Math.min(100, (value / max) * 100) : 0}%`, background: BLUE, opacity, borderRadius: 99 }} /></div>;
}

export const AGE_COLOURS = { current: BLUE, d30: '#f2b47a', d60: '#d9782e', d90: '#b05a14', over: '#8f3f06' };
