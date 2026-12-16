import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Columns2, Grid3x3 } from "lucide-react";
import { api } from "../api";
import ListingCardView from "../components/ListingCard";
import ListingsMap, { cardPoints } from "../components/ListingsMap";
import type { ListingCard, ListingPage, ListingQuery, ListingStatus } from "../types";
import { emptyCriteria } from "../types";

const VIEW_KEY = "hw.savedView";
const PAGE_SIZE = 48;
type View = "grid" | "split";

export default function Saved() {
  const [status, setStatus] = useState<ListingStatus>("all");
  const [sort, setSort] = useState("saved_recent");
  const [text, setText] = useState("");
  const [pageNo, setPageNo] = useState(1);
  const [page, setPage] = useState<ListingPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [undo, setUndo] = useState<ListingCard | null>(null);
  const [view, setViewState] = useState<View>(() =>
    localStorage.getItem(VIEW_KEY) === "grid" ? "grid" : "split",
  );
  const setView = (v: View) => {
    localStorage.setItem(VIEW_KEY, v);
    setViewState(v);
  };

  useEffect(() => {
    // Everything saved, whatever its status and even if hidden; no listing filters apply.
    const query: ListingQuery = {
      ...emptyCriteria(),
      status,
      search_id: null,
      favorites_only: true,
      subscribed_only: false,
      show_hidden: true,
      hidden_only: false,
      text: text || null,
      sort,
      page: pageNo,
      page_size: PAGE_SIZE,
    };
    setLoading(true);
    setError(null);
    api<ListingPage>("/api/listings/query", { method: "POST", json: query })
      .then(setPage)
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }, [status, sort, text, pageNo, reloadKey]);

  // Unsaving the last card on a later page leaves it empty: step back.
  useEffect(() => {
    if (page && page.items.length === 0 && pageNo > 1) setPageNo((n) => n - 1);
  }, [page, pageNo]);

  useEffect(() => {
    if (!undo) return;
    const t = window.setTimeout(() => setUndo(null), 8000);
    return () => window.clearTimeout(t);
  }, [undo]);

  const pagePoints = useMemo(() => cardPoints(page?.items ?? []), [page]);
  const highlight = useMemo(() => pagePoints.find((p) => p.id === hoveredId) ?? null, [pagePoints, hoveredId]);

  const patchCard = (id: string, patch: Partial<ListingCard>) =>
    setPage((p) => (p ? { ...p, items: p.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) } : p));

  const toggleFavorite = async (l: ListingCard) => {
    const favorite = !l.favorite;
    await api(`/api/listings/${l.id}/state`, { method: "PUT", json: { favorite } });
    if (favorite) {
      // Undo: reload so the card comes back (as the most recently saved).
      setUndo(null);
      setReloadKey((k) => k + 1);
      return;
    }
    setPage((p) => (p ? { ...p, items: p.items.filter((x) => x.id !== l.id), total: p.total - 1 } : p));
    if (hoveredId === l.id) setHoveredId(null);
    setUndo(l);
  };

  const toggleSubscribe = async (l: ListingCard) => {
    await api(`/api/listings/${l.id}/state`, { method: "PUT", json: { subscribed: !l.subscribed } });
    patchCard(l.id, { subscribed: !l.subscribed });
  };

  const toggleHidden = async (l: ListingCard) => {
    await api(`/api/listings/${l.id}/state`, { method: "PUT", json: { hidden: !l.hidden } });
    patchCard(l.id, { hidden: !l.hidden });
  };

  const filtered = status !== "all" || text !== "";
  const pages = page ? Math.max(1, Math.ceil(page.total / page.page_size)) : 1;
  const goToPage = (n: number) => {
    setPageNo(n);
    window.scrollTo(0, 0);
  };

  return (
    <div className="listings-page">
      <h1>Saved</h1>
      <p className="muted">
        Listings you saved with ♥. They stay here after they sell or are removed from Hemnet, and you're
        emailed when their price drops or they sell (unless you hid them).
      </p>
      <div className="toolbar">
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as ListingStatus);
            setPageNo(1);
          }}
        >
          <option value="all">All statuses</option>
          <option value="active">For sale</option>
          <option value="sold">Sold</option>
          <option value="removed">Removed</option>
        </select>
        <select
          value={sort}
          onChange={(e) => {
            setSort(e.target.value);
            setPageNo(1);
          }}
        >
          <option value="saved_recent">Recently saved</option>
          <option value="newest">Newest</option>
          <option value="price_asc">Price ↑</option>
          <option value="price_desc">Price ↓</option>
          <option value="sqm_price_asc">Price/m² ↑</option>
          <option value="area_desc">Largest</option>
          <option value="sold_recent">Recently sold</option>
        </select>
        <input
          className="grow"
          placeholder="Search address…"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setPageNo(1);
          }}
        />
        <div className="seg">
          <button className={view === "grid" ? "on" : ""} onClick={() => setView("grid")} title="Cards only">
            <Grid3x3 size={16} />
          </button>
          <button className={view === "split" ? "on" : ""} onClick={() => setView("split")} title="Cards and map">
            <Columns2 size={16} />
          </button>
        </div>
      </div>

      {error && <p className="error">{error}</p>}
      {undo && (
        <div className="toast" role="status">
          Removed <b>{undo.street_address ?? "listing"}</b> from saved.
          <button className="link" onClick={() => toggleFavorite({ ...undo, favorite: false })}>
            Undo
          </button>
        </div>
      )}

      <p className="muted small">
        {page ? `${page.total} saved ${page.total === 1 ? "listing" : "listings"}` : ""}
        {loading && " · loading…"}
      </p>
      {page && page.items.length === 0 && !loading && (
        <div className="empty card">
          {filtered ? (
            "No saved listings match."
          ) : (
            <>
              Nothing saved yet. Tap ♥ on a listing to keep it here. <Link to="/">Browse listings</Link>
            </>
          )}
        </div>
      )}
      {page && page.items.length > 0 && (
        <div className={view === "split" ? "split" : ""}>
          <div>
            <div className="grid">
              {page.items.map((l) => (
                <ListingCardView
                  key={l.id}
                  l={l}
                  onFavorite={toggleFavorite}
                  onHide={toggleHidden}
                  onSubscribe={toggleSubscribe}
                  onHover={view === "split" ? setHoveredId : undefined}
                  highlighted={view === "split" && hoveredId === l.id}
                  showSavedAt
                />
              ))}
            </div>
            {pages > 1 && (
              <div className="pager">
                <button disabled={pageNo <= 1} onClick={() => goToPage(pageNo - 1)}>
                  ← Prev
                </button>
                <span>
                  Page {pageNo} / {pages}
                </span>
                <button disabled={pageNo >= pages} onClick={() => goToPage(pageNo + 1)}>
                  Next →
                </button>
              </div>
            )}
          </div>
          {view === "split" && (
            <aside className="split-map">
              <ListingsMap points={pagePoints} highlight={highlight} onHover={setHoveredId} className="side-map" />
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
