import { memo, useEffect } from "react";
import {
  CircleMarker,
  MapContainer,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
} from "react-leaflet";
import { Link } from "react-router-dom";
import L from "leaflet";
import type { Boundary, ListingCard, MapPoint } from "../types";
import { BoundaryLayers, boundsOf } from "./Boundaries";
import { mkr, num } from "../format";
import {
  GradeChip,
  RoomsChip,
  TypeBadge,
  typeColor,
  typeGroup,
} from "./Grading";

const HIGHLIGHT = "#f97316";

/** Map dots for the cards on the current page (sold ones show their final price). */
export const cardPoints = (items: ListingCard[]): MapPoint[] =>
  items
    .filter((l) => l.lat != null && l.lon != null)
    .map((l) => ({
      id: l.id,
      lat: l.lat!,
      lon: l.lon!,
      status: l.status,
      asking_price: l.status === "sold" && l.sold_price ? l.sold_price : l.asking_price,
      street_address: l.street_address,
      rooms: l.rooms,
      living_area: l.living_area,
      housing_form: l.housing_form,
      housing_form_name: l.housing_form_name,
    }));

// Frame the central 98% of points so a few mis-geocoded listings (e.g. coordinates in another
// county) don't zoom the map out to all of Sweden. Outliers are still drawn.
function framingBounds(points: MapPoint[]) {
  if (points.length < 50)
    return L.latLngBounds(
      points.map((p) => [p.lat, p.lon] as [number, number]),
    );
  const lats = points.map((p) => p.lat).sort((a, b) => a - b);
  const lons = points.map((p) => p.lon).sort((a, b) => a - b);
  const q = (arr: number[], f: number) =>
    arr[
      Math.min(arr.length - 1, Math.max(0, Math.round(f * (arr.length - 1))))
    ];
  return L.latLngBounds(
    [q(lats, 0.01), q(lons, 0.01)],
    [q(lats, 0.99), q(lons, 0.99)],
  );
}

function FitBounds({
  points,
  borders,
  fitKey,
}: {
  points: MapPoint[];
  borders: Boundary[];
  fitKey: string;
}) {
  const map = useMap();
  useEffect(() => {
    // Selected areas frame the map; listings outside them (rare) are still drawn.
    const b =
      boundsOf(borders) ?? (points.length ? framingBounds(points) : null);
    if (!b) return;
    map.fitBounds(b, { padding: [30, 30], maxZoom: 15 });
  }, [fitKey, map]);
  return null;
}

function KeepInView({ point }: { point: MapPoint | null }) {
  const map = useMap();
  useEffect(() => {
    if (point && !map.getBounds().pad(-0.05).contains([point.lat, point.lon])) {
      map.panTo([point.lat, point.lon], { animate: true });
    }
  }, [point, map]);
  return null;
}

function PointPopup({ p }: { p: MapPoint }) {
  return (
    <Popup>
      <Link to={`/listings/${p.id}`}>
        <b>{p.street_address}</b>
      </Link>
      <div>
        <TypeBadge symbol={p.housing_form} name={p.housing_form_name} />
        {p.status !== "active" && (
          <span className="muted small"> · {p.status}</span>
        )}
      </div>
      <span className="facts">
        <GradeChip scale="price" value={p.asking_price}>
          {mkr(p.asking_price)}
        </GradeChip>
        {p.rooms != null && (
          <RoomsChip rooms={p.rooms}>{num(p.rooms)} rum</RoomsChip>
        )}
        {p.living_area != null && (
          <span className="grade neutral">{num(p.living_area)} m²</span>
        )}
      </span>
    </Popup>
  );
}

// Memoised so hovering a card re-renders only the highlight marker, not every dot.
const Markers = memo(function Markers({
  points,
  onHover,
}: {
  points: MapPoint[];
  onHover?: (id: string | null) => void;
}) {
  return (
    <>
      {points.map((p) => (
        <CircleMarker
          key={p.id}
          center={[p.lat, p.lon]}
          radius={6}
          pathOptions={
            p.status === "active"
              ? {
                  color: "#fff",
                  weight: 1,
                  fillColor: typeColor(p.housing_form),
                  fillOpacity: 0.9,
                }
              : // Sold/removed: hollow ring in the type colour.
                {
                  color: typeColor(p.housing_form),
                  weight: 2,
                  fillColor: "#fff",
                  fillOpacity: 0.6,
                }
          }
          eventHandlers={
            onHover
              ? {
                  mouseover: () => onHover(p.id),
                  mouseout: () => onHover(null),
                }
              : undefined
          }
        >
          <PointPopup p={p} />
        </CircleMarker>
      ))}
    </>
  );
});

interface Props {
  points: MapPoint[];
  borders?: Boundary[];
  highlight?: MapPoint | null;
  onHover?: (id: string | null) => void;
  className?: string;
}

function Legend({
  points,
  borders,
}: {
  points: MapPoint[];
  borders: Boundary[];
}) {
  const groups = new Map<string, { label: string; color: string; n: number }>();
  for (const p of points) {
    const g = typeGroup(p.housing_form);
    const cur = groups.get(g.key) ?? { label: g.label, color: g.color, n: 0 };
    cur.n += 1;
    groups.set(g.key, cur);
  }
  const inactive = points.some((p) => p.status !== "active");
  const exact = borders.some((b) => b.source === "hemnet");
  const approx = borders.some((b) => b.source === "listings");
  if (groups.size < 2 && !inactive && !exact && !approx) return null;
  return (
    <div className="map-legend">
      {[...groups.values()].map((g) => (
        <span key={g.label}>
          <i style={{ background: g.color }} /> {g.label} <small>{g.n}</small>
        </span>
      ))}
      {inactive && (
        <span>
          <i className="ring" /> Sold / removed
        </span>
      )}
      {exact && (
        <span title="Area border from Hemnet">
          <b className="line" /> Area border
        </span>
      )}
      {approx && (
        <span title="Hemnet area with no official border: outline drawn around its listings">
          <b className="line dashed" /> Approx. area
        </span>
      )}
    </div>
  );
}

export default function ListingsMap({
  points,
  borders = [],
  highlight,
  onHover,
  className = "big-map",
}: Props) {
  const fitKey =
    points.map((p) => p.id).join(",") + "|" + borders.map((b) => b.kind + b.key + b.source).join(",");

  return (
    <div className="map-wrap">
      <Legend points={points} borders={borders} />
      <MapContainer
        center={[59.33, 18.07]}
        zoom={11}
        className={`map ${className}`}
        preferCanvas
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FitBounds points={points} borders={borders} fitKey={fitKey} />
        <BoundaryLayers items={borders} />
        <Markers points={points} onHover={onHover} />
        {highlight && (
          <>
            <KeepInView point={highlight} />
            <CircleMarker
              key={`hl-${highlight.id}`}
              center={[highlight.lat, highlight.lon]}
              radius={10}
              interactive={false}
              pathOptions={{
                color: "#fff",
                weight: 3,
                fillColor: HIGHLIGHT,
                fillOpacity: 1,
              }}
            >
              <Tooltip
                permanent
                direction="top"
                offset={[0, -10]}
                className="price-tip"
              >
                {mkr(highlight.asking_price)}
              </Tooltip>
            </CircleMarker>
          </>
        )}
      </MapContainer>
    </div>
  );
}
