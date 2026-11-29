import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { api } from "../api";
import { kr, mkr, num } from "../format";
import type { PriceEstimate as Estimate } from "../types";

const pct = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v).toLocaleString("sv-SE")} %`;

export function PriceEstimate({
  listingId,
  rooms,
  livingArea,
  ownSqmPrice,
}: {
  listingId: string;
  rooms: number | null;
  livingArea: number | null;
  ownSqmPrice: number | null;
}) {
  const [est, setEst] = useState<Estimate | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setEst(undefined);
    api<Estimate>(`/api/listings/${listingId}/estimate`)
      .then((e) => live && setEst(e))
      .catch(() => live && setEst(null));
    return () => {
      live = false;
    };
  }, [listingId]);

  if (est === undefined) return <p className="muted small">Estimating price…</p>;
  if (est === null) return <p className="muted small">Price estimate unavailable.</p>;
  const { forecast: f, area: a } = est;
  return (
    <div className="estimate">
      <div className="est-block">
        <div className="est-label">Expected final price</div>
        {f ? (
          <>
            <div className="est-value">
              {mkr(f.low)} – {mkr(f.high)} <span className="muted">· median {mkr(f.mid)}</span>
            </div>
            <p className="muted small">
              {f.sales} similar homes in {f.scope}
              {f.rooms_matched && rooms != null ? ` with ${num(rooms)} ± 0.5 rooms` : ""} sold {pct(f.change_mid)} vs
              asking (middle half: {pct(f.change_low)} to {pct(f.change_high)}), last 12 months.
            </p>
          </>
        ) : (
          <p className="muted small">{est.forecast_note}</p>
        )}
      </div>

      {a && (
        <div className="est-block">
          <div className="est-label">At the area's price level</div>
          {a.value != null && <div className="est-value">≈ {mkr(a.value)}</div>}
          {a.recent_sqm_price != null && (
            <p className="muted small">
              Similar homes in {a.location} sold for {kr(a.recent_sqm_price, " kr/m²")} on average (last{" "}
              {a.recent_months} months, {a.recent_sales} sales)
              {a.value != null && livingArea ? ` × ${num(livingArea)} m²` : ""}.
              {a.asking_vs_area != null &&
                ` Asking is ${pct(a.asking_vs_area)} ${a.asking_vs_area >= 0 ? "above" : "below"} that.`}
            </p>
          )}
          {a.changes.length > 0 && (
            <div className="est-changes">
              {a.changes.map((c) => (
                <span key={c.months} className={`chip ${c.change_text?.startsWith("-") ? "down" : "up"}`}>
                  {c.months} mo <b>{c.change_text}</b>
                </span>
              ))}
            </div>
          )}
          <TrendChart months={a.months} own={ownSqmPrice} />
          {a.sold_url && (
            <a className="small" href={a.sold_url} target="_blank" rel="noreferrer">
              Sold homes on Hemnet <ExternalLink size={12} />
            </a>
          )}
        </div>
      )}
      <p className="muted small">Rough guide from past sales, not a valuation.</p>
    </div>
  );
}

function TrendChart({
  months,
  own,
}: {
  months: { month: string; sqm_price: number | null; sales: number | null }[];
  own: number | null;
}) {
  const pts = months.map((m, i) => ({ ...m, i })).filter((m) => m.sqm_price);
  if (pts.length < 2) return null;
  const W = 600, H = 170, L = 52, R = 8, T = 10, B = 22; // prettier-ignore
  const vals = pts.map((p) => p.sqm_price as number);
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  // Show the listing's own asking kr/m² when it's in a sensible range of the chart.
  const showOwn = own != null && own > lo * 0.6 && own < hi * 1.6;
  if (showOwn) {
    lo = Math.min(lo, own);
    hi = Math.max(hi, own);
  }
  const pad = (hi - lo) * 0.08 || hi * 0.05;
  lo -= pad;
  hi += pad;
  const x = (i: number) => L + (i / (months.length - 1)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const line = pts.map((p, k) => `${k ? "L" : "M"}${x(p.i).toFixed(1)},${y(p.sqm_price!).toFixed(1)}`).join(" ");
  const area = `${line} L${x(pts[pts.length - 1].i)},${H - B} L${x(pts[0].i)},${H - B} Z`;
  const ticks = [hi - pad, (hi + lo) / 2, lo + pad];
  const labels = [0, Math.floor((months.length - 1) / 2), months.length - 1];
  return (
    <svg className="trend-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Average sold price per m², by month">
      {ticks.map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" />
          <text x={L - 6} y={y(v) + 4} textAnchor="end">
            {Math.round(v / 1000)}k
          </text>
        </g>
      ))}
      {labels.map((i) => (
        <text key={i} x={x(i)} y={H - 5} textAnchor={i === 0 ? "start" : i === months.length - 1 ? "end" : "middle"}>
          {months[i].month}
        </text>
      ))}
      <path d={area} className="fill" />
      <path d={line} className="line" />
      {showOwn && (
        <g className="own">
          <line x1={L} x2={W - R} y1={y(own!)} y2={y(own!)} />
          <text x={W - R - 4} y={y(own!) - 5} textAnchor="end">
            This listing {kr(Math.round(own!), " kr/m²")}
          </text>
        </g>
      )}
      {pts.map((p) => (
        <circle key={p.i} cx={x(p.i)} cy={y(p.sqm_price!)} r={7} className="hit">
          <title>
            {p.month}: {kr(p.sqm_price, " kr/m²")}
            {p.sales ? ` (${p.sales} sales)` : ""}
          </title>
        </circle>
      ))}
    </svg>
  );
}
