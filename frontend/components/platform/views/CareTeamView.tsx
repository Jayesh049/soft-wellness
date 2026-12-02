"use client";

/**
 * Care team (patients) and My patients (doctors), in three layouts chosen by the theme:
 *   Nordic Morning — a centred column: a big light title, an underlined search with typographic
 *                    specialty toggles, a hairline directory, then hairline modules (find a hospital,
 *                    hospitals, care tips) with the 180 px label column.
 *   Deep Harbor    — a list pane (search + doctor or patient rows) beside a detail pane (the selected
 *                    person's card, then the finder, hospitals and care tips cards).
 *   Sage Journal   — page header, a white search card, a grid of doctor cards, then care tips and
 *                    hospitals cards.
 * Same data and calls as the Soft Wellness care team: the doctors / patients lists PlatformApp passes,
 * GET /care-team/organs, /care-team/match, /care-team/search-intent and /care-team/google-photo,
 * GET /api/diseases, the browser location for Nearby, and the live map (Leaflet + OpenStreetMap, now
 * opened on request). Also here: the daily care tips (GET /care-tips/daily, POST /care-tips/use — the
 * calls the chat side panel makes) and a search / specialty filter over the lists.
 * Book → onBook, Message → onMessage, exactly as before.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { platformApi, type DoctorCard, type PatientCard, type Role } from "../platform-api";
import { fetchDiseases } from "../../../lib/api";
import { specialtyForOrgan } from "../../../lib/care-team-art";
import { resolveHospitalImage } from "../../../lib/hospital-images";
import { CARE_ORGAN_CHIPS, CARE_ORGAN_SEARCH_WORDS, type CareOrganChip } from "../../../lib/care-organs";
import { googleMapsSearchUrl } from "../../../lib/google-maps";
import { sessionFetch } from "../../../lib/session-fetch";
import { STATE_NAMES } from "../../../lib/india-states";
import { CARE_SEARCH_ALIASES } from "../../../lib/care-search-aliases";
import { useTrackedLoading } from "../../../lib/loading-gate";
import { MARKETPLACE_ENABLED } from "../../../lib/features";
import { usePtTheme, type PtThemeId } from "../pt/theme";
import { PtIcon, type PtIconName } from "../pt/PtIcon";
import { PtBar } from "../pt/PtShell";
import { rupees } from "../pt/format";
import { Avatar, PtView, SageSprig, Tag } from "./common";

export type CareTeamViewProps = {
  active: boolean;
  role: Role;
  doctors: DoctorCard[];
  patients: PatientCard[];
  error: string | null;
  onMessage: (id: string, name: string, initials: string, sub: string) => void;
  onBook: (id: string, name: string, initials: string, sub: string) => void;
  /** Optional: true while PlatformApp is fetching the list. Without it, an empty list counts as loading for a moment. */
  listLoading?: boolean;
};

/* ═══════════════════════ data shapes ═══════════════════════ */

const ORGAN_NEAR_KM = 45;
/** How far (km) the person must move before "near you" hospitals are matched again. */
const REMATCH_KM = 0.2;

type Geo = { lat: number; lng: number };
type Coverage = "nearby" | "india";
type ViewMode = "organ" | "broader";

type Place = {
  id: string;
  name: string;
  area: string;
  lat: number;
  lng: number;
  km: number;
  matchScore: number;
  why: string;
  spec?: string;
  mapsUrl?: string;
  placeId?: string | null;
};

type RagMatch = {
  doctorName: string;
  specialty: string;
  hospital: string;
  city: string;
  state: string;
  score: number;
  why: string;
  lat: number | null;
  lng: number | null;
  mapsUrl?: string;
  placeId?: string | null;
};

type CareMatchPayload = {
  disease: { slug: string; name: string } | null;
  specialties: string[];
  matches: RagMatch[];
  emptyReason?: string;
  indexEmpty?: boolean;
};

type SearchHit = {
  key: string;
  slug: string;
  name: string;
  label: string;
  specialties?: string[];
  understood?: string;
};

type IntentApiPayload = {
  intent: {
    organ: string;
    slug: string;
    label: string;
    specialties: string[];
    confidence: number;
    source: string;
    understood?: string;
  } | null;
  suggestions: Array<{ query: string; organ: string; slug: string; label: string; specialties: string[] }>;
  emptyReason?: string;
};

/** What GET /doctors sends beyond the shared card type. */
type DoctorRow = DoctorCard & {
  /** "9 yrs". */
  exp?: string | null;
  /** Approved ratings behind `rating`; with none, `rating` is only the profile default, so it is not shown. */
  ratingCount?: number | null;
  ratingOutOf?: number | null;
  /** Not sent by GET /doctors today; shown only when a card carries it (as in Appointments). */
  fee?: number | null;
};

/** What GET /patients sends beyond the shared card type ("—" when unknown). */
type PatientRow = PatientCard & { age?: string | number | null; city?: string | null };

type CareTip = { id: string; title: string; body: string; tag: string; icon: string; tone: string };

const FALLBACK_DISEASES: Array<{ slug: string; name: string }> = [
  { slug: "diabetes", name: "Diabetes" },
  { slug: "liver-disease", name: "Liver disease" },
  { slug: "heart-disease", name: "Heart disease" },
  { slug: "kidney-disease", name: "Kidney disease" },
  { slug: "hypertension", name: "Hypertension" },
  { slug: "thyroid", name: "Thyroid disorders" },
  { slug: "stroke", name: "Stroke" },
  { slug: "pneumonia", name: "Pneumonia" },
  { slug: "tuberculosis", name: "Tuberculosis" },
  { slug: "sleep-apnea", name: "Sleep apnea" },
  { slug: "parkinsons", name: "Parkinson's" },
  { slug: "alzheimers", name: "Alzheimer's" },
  { slug: "lung-cancer", name: "Lung cancer" },
  { slug: "breast-cancer", name: "Breast cancer" },
];

const GEO_NONE = "This browser cannot share location.";
const GEO_BLOCKED = "This site can’t use your location, so hospitals near you can’t be found. Choose All India to browse hospitals by state.";
const GEO_DENIED = "Allow location to see hospitals near you, or choose All India to browse hospitals by state.";
const GEO_FAILED = "Could not read your location. Check GPS and try again.";
const MATCH_FAILED = "Could not load hospitals right now. Check your connection and try again.";

/* ═══════════════════════ helpers (same rules as before) ═══════════════════════ */

/** Text without the API's "—" placeholder. */
function clean(s?: string | number | null): string {
  const t = String(s ?? "").trim();
  return t && t !== "—" ? t : "";
}

function doctorFacts(d: DoctorRow): string[] {
  const out: string[] = [];
  const exp = clean(d.exp);
  if (exp && !/^0\b/.test(exp)) out.push(`${exp} experience`);
  const n = Number(d.ratingCount);
  const r = Number(d.rating);
  if (n > 0 && Number.isFinite(r) && r > 0) {
    out.push(`${r.toFixed(1)}${d.ratingOutOf ? `/${d.ratingOutOf}` : ""} from ${n} ${n === 1 ? "rating" : "ratings"}`);
  }
  return out;
}

const feeOf = (d: DoctorRow): number | null => (typeof d.fee === "number" && d.fee > 0 ? d.fee : null);

function patientFacts(p: PatientRow): string[] {
  const out: string[] = [];
  const age = clean(p.age);
  if (age) out.push(`Age ${age}`);
  const city = clean(p.city);
  if (city) out.push(city);
  return out;
}

function haversineKm(a: Geo, b: Geo) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

function normName(s: string) {
  return s
    .toLowerCase()
    .replace(/\b(hospital|hospitals|clinic|centre|center|super|speciality|specialty|pvt|ltd|the|and|&)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function spreadZoom(rows: Array<{ lat: number; lng: number }>, origin: Geo | null) {
  const first = rows[0];
  if (rows.length < 2 || !first) return 11;
  const ref = origin || { lat: first.lat, lng: first.lng };
  const maxKm = Math.max(...rows.map((p) => haversineKm(ref, { lat: p.lat, lng: p.lng })));
  if (maxKm > 400) return 5;
  if (maxKm > 80) return 7;
  if (maxKm > 25) return 10;
  return 12;
}

/** Matches → one row per hospital (name + city), nearest first; Nearby keeps the ones within 45 km. */
function placesForOrgan(organKey: string, rag: CareMatchPayload | null, origin: Geo | null, coverage: Coverage): Place[] {
  // The API already filters by organ — trust the returned matches.
  const seen = new Set<string>();
  const fromRag: Place[] = [];
  for (const m of rag?.matches || []) {
    if (m.lat == null || m.lng == null) continue;
    const key = `${normName(m.hospital)}|${m.city.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    fromRag.push({
      id: `rag-${m.hospital}-${m.city}`,
      name: m.hospital,
      area: `${m.city}, ${m.state}`,
      lat: m.lat,
      lng: m.lng,
      km: origin ? haversineKm(origin, { lat: m.lat, lng: m.lng }) : 0,
      matchScore: 120 + m.score * 20,
      why: m.why,
      spec: m.specialty || specialtyForOrgan(organKey),
      mapsUrl: m.mapsUrl,
      placeId: m.placeId,
    });
  }
  if (coverage === "nearby" && !origin) return [];
  return fromRag
    .filter((p) => (coverage === "india" || !origin ? true : p.km <= ORGAN_NEAR_KM))
    .sort((a, b) => a.km - b.km || b.matchScore - a.matchScore);
}

function resolveOrganSearch(query: string, diseases: Array<{ slug: string; name: string }>): SearchHit | null {
  const t = query.trim().toLowerCase();
  if (!t) return null;
  const exactChip = CARE_ORGAN_CHIPS.find((c) => c.label.toLowerCase() === t || c.slug === t || c.name.toLowerCase() === t);
  if (exactChip) return exactChip;
  for (const chip of CARE_ORGAN_CHIPS) {
    const words = CARE_ORGAN_SEARCH_WORDS[chip.key] || [chip.label.toLowerCase()];
    if (words.some((w) => t === w || t.startsWith(w) || (t.length >= 4 && w.startsWith(t)))) return chip;
  }
  const labelChip = CARE_ORGAN_CHIPS.find(
    (c) => t.length >= 4 && (c.label.toLowerCase().includes(t) || t.includes(c.label.toLowerCase()))
  );
  if (labelChip) return labelChip;
  const disease =
    diseases.find((d) => d.name.toLowerCase() === t || d.slug === t) ||
    diseases.find((d) => d.name.toLowerCase().includes(t) || d.slug.includes(t));
  if (!disease) return null;
  const chip = CARE_ORGAN_CHIPS.find((c) => c.slug === disease.slug);
  return chip || { key: "", label: disease.name, slug: disease.slug, name: disease.name };
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] || c);
}

const mapsUrlFor = (p: Place) =>
  p.mapsUrl || googleMapsSearchUrl({ lat: p.lat, lng: p.lng, name: p.name, area: p.area, placeId: p.placeId });

const cityOf = (p: Place) => p.area.split(",")[0]?.trim() || "";

/** Chrome reports a Permissions-Policy block as a plain denial; check the policy to say which it is. */
function geoBlockedByPolicy(): boolean {
  const doc = document as Document & {
    permissionsPolicy?: { allowsFeature: (f: string) => boolean };
    featurePolicy?: { allowsFeature: (f: string) => boolean };
  };
  const policy = doc.permissionsPolicy || doc.featurePolicy;
  try {
    return policy ? !policy.allowsFeature("geolocation") : false;
  } catch {
    return false;
  }
}

/* ── Leaflet (loaded from unpkg only when the map is opened) ── */

type LeafletMap = {
  setView: (ll: [number, number], z: number) => LeafletMap;
  fitBounds: (bounds: object, opts?: object) => LeafletMap;
  remove: () => void;
  invalidateSize: () => void;
};
type LeafletLayer = {
  addTo: (m: LeafletMap) => LeafletLayer;
  bindPopup: (html: string) => LeafletLayer;
  on: (ev: string, fn: () => void) => LeafletLayer;
  setLatLng: (ll: [number, number]) => LeafletLayer;
  setIcon: (icon: object) => LeafletLayer;
  remove: () => void;
};
type LeafletNS = {
  map: (el: HTMLElement, opts?: object) => LeafletMap;
  tileLayer: (url: string, opts?: object) => { addTo: (m: LeafletMap) => void };
  marker: (ll: [number, number], opts?: object) => LeafletLayer;
  circleMarker: (ll: [number, number], opts?: object) => LeafletLayer;
  divIcon: (opts: object) => object;
  latLngBounds: (pts: Array<[number, number]>) => object;
};

const LEAFLET_CSS = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
const LEAFLET_JS = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
// Subresource Integrity for the pinned 1.9.4 files: the browser refuses them if
// unpkg ever serves different bytes. Recompute both when the version changes.
const LEAFLET_CSS_SRI = "sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H";
const LEAFLET_JS_SRI = "sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH";

const leafletNs = () => (window as unknown as { L?: LeafletNS }).L;

function loadLeaflet(): Promise<LeafletNS> {
  const ready = leafletNs();
  if (ready) return Promise.resolve(ready);
  return new Promise((resolve, reject) => {
    if (!document.querySelector(`link[href="${LEAFLET_CSS}"]`)) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.integrity = LEAFLET_CSS_SRI;
      link.crossOrigin = "anonymous";
      link.href = LEAFLET_CSS;
      document.head.appendChild(link);
    }
    const done = () => {
      const L = leafletNs();
      if (L) resolve(L);
      else reject(new Error("Leaflet failed to load"));
    };
    const existing = document.querySelector(`script[src="${LEAFLET_JS}"]`) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", done);
      existing.addEventListener("error", () => reject(new Error("Leaflet failed to load")));
      return;
    }
    const script = document.createElement("script");
    script.integrity = LEAFLET_JS_SRI;
    script.crossOrigin = "anonymous";
    script.src = LEAFLET_JS;
    script.async = true;
    script.onload = done;
    // Drop a failed tag (network error or integrity mismatch) so the next call
    // tries again instead of waiting on a script that will never load.
    script.onerror = () => {
      script.remove();
      reject(new Error("Leaflet failed to load"));
    };
    document.body.appendChild(script);
  });
}

/* ═══════════════════════ hospital finder (organ match, condition search, location) ═══════════════════════ */

type Finder = {
  organChips: CareOrganChip[];
  organKey: string;
  broader: boolean;
  coverage: Coverage;
  indiaState: string;
  origin: Geo | null;
  geoError: string | null;
  needsLocation: boolean;
  hydrated: boolean;
  matchBusy: boolean;
  matchError: string | null;
  query: string;
  suggestOpen: boolean;
  suggestions: SearchHit[];
  searchFocus: SearchHit | null;
  understood: string | null;
  places: Place[];
  selected: Place | null;
  focusKey: string;
  specialty: string;
  status: string;
  title: string;
  mapOpen: boolean;
  zoomPickRef: MutableRefObject<boolean>;
  pickOrgan: (c: CareOrganChip) => void;
  setCoverage: (c: Coverage) => void;
  setIndiaState: (s: string) => void;
  toBroader: () => void;
  toOrgan: () => void;
  onQuery: (v: string) => void;
  openSuggest: () => void;
  closeSuggest: () => void;
  submitSearch: () => void;
  applyHit: (h: SearchHit) => void;
  select: (id: string) => void;
  retry: () => void;
  toggleMap: () => void;
};

function useHospitalFinder(active: boolean, isPatient: boolean): Finder {
  const on = active && isPatient;
  const [origin, setOrigin] = useState<Geo | null>(null);
  // The location hospitals were last matched for (see the watchPosition note below).
  const [matchOrigin, setMatchOrigin] = useState<Geo | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [geoSettled, setGeoSettled] = useState(false);
  const [rag, setRag] = useState<CareMatchPayload | null>(null);
  const [matchBusy, setMatchBusy] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [query, setQuery] = useState("");
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [diseaseList, setDiseaseList] = useState(FALLBACK_DISEASES);
  const [hydrated, setHydrated] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("organ");
  const [coverage, setCoverage] = useState<Coverage>("nearby");
  const [indiaState, setIndiaState] = useState("Delhi");
  const [organKey, setOrganKey] = useState("liver");
  const [organChips, setOrganChips] = useState<CareOrganChip[]>(CARE_ORGAN_CHIPS);
  const [intentHit, setIntentHit] = useState<SearchHit | null>(null);
  const [intentSuggestions, setIntentSuggestions] = useState<SearchHit[]>([]);
  const [intentEmpty, setIntentEmpty] = useState<string | null>(null);
  const [selectedLocId, setSelectedLocId] = useState<string | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const zoomPickRef = useRef(false);
  const matchSeq = useRef(0);

  // The app loader stays up until the first settle (location + first match), as before.
  useTrackedLoading(on && !hydrated);

  // Every organ system, with the API's labels where it sends them.
  const organChipRow = useMemo(() => {
    const byKey = new Map(organChips.map((c) => [c.key, c]));
    return CARE_ORGAN_CHIPS.map((c) => byKey.get(c.key) || c);
  }, [organChips]);

  const searchFocus = useMemo<SearchHit | null>(() => {
    const fromQuery = resolveOrganSearch(query, diseaseList);
    if (fromQuery) return { key: fromQuery.key, slug: fromQuery.slug, name: fromQuery.name, label: fromQuery.label };
    if (viewMode === "broader") {
      const q = query.trim().toLowerCase();
      const alias = CARE_SEARCH_ALIASES.find(
        (a) => a.query === q || (q.length >= 4 && a.query.length >= 4 && (q.includes(a.query) || a.query.startsWith(q)))
      );
      if (alias) {
        return {
          key: alias.key,
          slug: alias.slug,
          name: alias.name,
          label: alias.label,
          specialties: alias.specialties,
          understood: `${query.trim()} is usually looked up as ${alias.name} (${alias.key}) care. Navigation help only, not a diagnosis.`,
        };
      }
      return intentHit;
    }
    const chip = CARE_ORGAN_CHIPS.find((c) => c.key === organKey) || CARE_ORGAN_CHIPS[0];
    return chip ? { key: chip.key, slug: chip.slug, name: chip.name, label: chip.label } : null;
  }, [query, diseaseList, viewMode, organKey, intentHit]);

  // Location for Nearby (watched while the section is open).
  useEffect(() => {
    if (!on) return;
    if (!navigator.geolocation) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reports a browser without geolocation; otherwise this effect watches the position
      setGeoError(GEO_NONE);
      setGeoSettled(true);
      return;
    }
    if (geoBlockedByPolicy()) {
      setGeoError(GEO_BLOCKED);
      setGeoSettled(true);
      return;
    }
    const watch = navigator.geolocation.watchPosition(
      (pos) => {
        const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setOrigin(here);
        setMatchOrigin((prev) => (prev && haversineKm(prev, here) < REMATCH_KM ? prev : here));
        setGeoError(null);
        setGeoSettled(true);
      },
      (err) => {
        setGeoError(err.code === err.PERMISSION_DENIED ? (geoBlockedByPolicy() ? GEO_BLOCKED : GEO_DENIED) : GEO_FAILED);
        setGeoSettled(true);
      },
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 12_000 }
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, [on]);

  useEffect(() => {
    if (!on) return;
    fetchDiseases()
      .then((rows) => {
        const slim = rows.map((d) => ({ slug: d.slug, name: (d.name.split("(")[0] || d.name).trim() }));
        if (slim.length) setDiseaseList(slim);
      })
      .catch(() => undefined);
  }, [on]);

  useEffect(() => {
    if (!on) return;
    platformApi<{ organs: CareOrganChip[] }>("/care-team/organs")
      .then((d) => {
        if (Array.isArray(d.organs) && d.organs.length) setOrganChips(d.organs);
      })
      .catch(() => undefined);
  }, [on]);

  // Condition search: what the words point to (debounced).
  useEffect(() => {
    if (!on || viewMode !== "broader") return;
    const q = query.trim();
    if (q.length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- a query too short to search clears the last answer; longer ones are searched after a debounce
      setIntentHit(null);
      setIntentSuggestions([]);
      setIntentEmpty(null);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      void platformApi<IntentApiPayload>(`/care-team/search-intent?q=${encodeURIComponent(q)}`)
        .then((data) => {
          if (cancelled) return;
          setIntentSuggestions(
            (data.suggestions || []).map((s) => ({ key: s.organ, slug: s.slug, name: s.label, label: s.query, specialties: s.specialties }))
          );
          if (data.intent) {
            setIntentHit({
              key: data.intent.organ,
              slug: data.intent.slug,
              name: data.intent.label,
              label: `${data.intent.label}`,
              specialties: data.intent.specialties,
              understood: data.intent.understood,
            });
            setIntentEmpty(null);
          } else {
            const qn = q.toLowerCase();
            const local = CARE_SEARCH_ALIASES.some((a) => a.query.length >= 4 && (qn.includes(a.query) || a.query.includes(qn)));
            if (!local) {
              setIntentHit(null);
              setIntentEmpty(data.emptyReason || "Could not tell which body part that search refers to. Try naming a region or symptom.");
            }
          }
        })
        .catch(() => undefined);
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [on, viewMode, query]);

  /** Set the result directly (no request); a slower request still in flight no longer wins. */
  const settleRag = useCallback((value: CareMatchPayload | null) => {
    matchSeq.current += 1;
    setMatchBusy(false);
    setMatchError(null);
    setRag(value);
  }, []);

  const runMatch = useCallback(
    async (opts: {
      slug?: string;
      name?: string;
      origin?: Geo | null;
      coverage?: Coverage;
      state?: string;
      organ?: string;
      specialties?: string[];
    }) => {
      const seq = ++matchSeq.current;
      setMatchBusy(true);
      setMatchError(null);
      try {
        const q = new URLSearchParams();
        if (opts.slug) q.set("diseaseSlug", opts.slug);
        if (opts.name) q.set("diseaseName", opts.name);
        if (opts.organ) q.set("organ", opts.organ);
        if (opts.specialties?.length) q.set("specialties", opts.specialties.join(","));
        if (opts.coverage) q.set("coverage", opts.coverage);
        if (opts.coverage === "nearby" && opts.origin) {
          q.set("lat", String(opts.origin.lat));
          q.set("lng", String(opts.origin.lng));
          q.set("radiusKm", String(ORGAN_NEAR_KM));
        }
        if (opts.coverage === "india" && opts.state) q.set("state", opts.state);
        const data = await platformApi<CareMatchPayload>(`/care-team/match?${q.toString()}`);
        if (seq === matchSeq.current) setRag(data);
      } catch {
        if (seq === matchSeq.current) {
          setRag(null);
          setMatchError(MATCH_FAILED);
        }
      } finally {
        if (seq === matchSeq.current) setMatchBusy(false);
      }
    },
    []
  );

  useEffect(() => {
    zoomPickRef.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- drops the picked hospital whenever the list's filters change, from any of the four controls
    setSelectedLocId(null);
  }, [organKey, coverage, indiaState, viewMode]);

  // watchPosition reports every small GPS change. Hospitals are matched again only
  // when the person has really moved (matchOrigin, moved on in the watchPosition
  // callback above), and only for the "near you" list (All India and condition
  // search do not send a location at all).
  const nearbyMatch = viewMode === "organ" && coverage === "nearby";
  const oLat = nearbyMatch ? matchOrigin?.lat : undefined;
  const oLng = nearbyMatch ? matchOrigin?.lng : undefined;
  const focusSlug = searchFocus?.slug;
  const focusName = searchFocus?.name;
  const focusKeyRaw = searchFocus?.key;
  const focusSpecs = searchFocus?.specialties?.join(",") || "";

  useEffect(() => {
    if (!on) return;
    const here = oLat != null && oLng != null ? { lat: oLat, lng: oLng } : null;
    if (viewMode === "organ") {
      const chip = CARE_ORGAN_CHIPS.find((c) => c.key === organKey) || CARE_ORGAN_CHIPS[0];
      if (!chip) return;
      if (coverage === "nearby" && !here) {
        // Still waiting on the browser's location answer — keep loading rather than flash an empty list.
        if (!geoSettled) {
          // eslint-disable-next-line react-hooks/set-state-in-effect -- part of the hospital match this effect runs; it waits here for the browser's location answer
          settleRag(null);
          return;
        }
        settleRag({
          disease: { slug: chip.slug, name: chip.name },
          specialties: [],
          matches: [],
          emptyReason: geoError || "Allow location to see hospitals near you.",
        });
        return;
      }
      void runMatch({
        slug: chip.slug,
        name: chip.name,
        origin: here,
        coverage,
        state: coverage === "india" ? indiaState : undefined,
        organ: chip.key,
      });
      return;
    }
    if (focusSlug || focusName) {
      void runMatch({
        slug: focusSlug,
        name: focusName,
        organ: focusKeyRaw || undefined,
        specialties: focusSpecs ? focusSpecs.split(",") : undefined,
      });
      return;
    }
    settleRag(null);
  }, [on, viewMode, organKey, focusSlug, focusName, focusKeyRaw, focusSpecs, runMatch, settleRag, oLat, oLng, coverage, indiaState, geoSettled, geoError, retryNonce]);

  useEffect(() => {
    if (!on || hydrated) return;
    if (viewMode === "organ" && coverage === "nearby" && !geoSettled) return;
    if (matchBusy) return;
    if (viewMode === "organ") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- a latch: set once the first answer arrives, so later reloads keep the section on screen
      if (rag !== null || matchError) setHydrated(true);
      return;
    }
    // The condition search is driven by typing — the section can show once it is open.
    setHydrated(true);
  }, [on, hydrated, viewMode, coverage, geoSettled, matchBusy, rag, matchError]);

  const broader = viewMode === "broader";
  const places = useMemo(() => {
    const key = broader ? searchFocus?.key || "" : organKey;
    if (broader && !searchFocus) return [];
    return placesForOrgan(key, rag, origin, broader ? "india" : coverage);
  }, [broader, searchFocus, organKey, rag, origin, coverage]);

  const selected = useMemo(() => places.find((l) => l.id === selectedLocId) || places[0] || null, [places, selectedLocId]);

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const aliases: SearchHit[] = CARE_SEARCH_ALIASES.filter(
      (a) => a.query.includes(q) || a.label.toLowerCase().includes(q) || q.startsWith(a.query)
    ).map((a) => ({ key: a.key, slug: a.slug, name: a.name, label: a.label, specialties: a.specialties }));
    const organs: SearchHit[] = CARE_ORGAN_CHIPS.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        (CARE_ORGAN_SEARCH_WORDS[c.key] || []).some((w) => w.startsWith(q) || q.startsWith(w))
    ).map((c) => ({ key: c.key, slug: c.slug, name: c.name, label: c.label }));
    const diseases: SearchHit[] = diseaseList
      .filter((d) => d.name.toLowerCase().includes(q) || d.slug.includes(q))
      .filter((d) => !organs.some((o) => o.slug === d.slug))
      .slice(0, 6)
      .map((d) => {
        const chip = CARE_ORGAN_CHIPS.find((c) => c.slug === d.slug);
        return { key: chip?.key || "", slug: d.slug, name: d.name, label: d.name };
      });
    const seen = new Set<string>();
    const unique: SearchHit[] = [];
    for (const row of [...aliases, ...intentSuggestions, ...organs, ...diseases]) {
      const id = `${row.slug}|${row.label}`;
      if (seen.has(id)) continue;
      seen.add(id);
      unique.push(row);
    }
    return unique.slice(0, 8);
  }, [query, diseaseList, intentSuggestions]);

  const pickOrgan = useCallback((chip: CareOrganChip) => {
    setOrganKey(chip.key);
    setQuery("");
    setSuggestOpen(false);
  }, []);

  const applyHit = useCallback((hit: SearchHit) => {
    setQuery(hit.label || hit.name);
    setIntentHit(hit);
    if (hit.key && CARE_ORGAN_CHIPS.some((c) => c.key === hit.key)) setOrganKey(hit.key);
    setSuggestOpen(false);
  }, []);

  const submitSearch = useCallback(() => {
    const hit =
      resolveOrganSearch(query, diseaseList) ||
      suggestions[0] ||
      intentHit ||
      CARE_SEARCH_ALIASES.find((a) => a.query === query.trim().toLowerCase());
    if (!hit) return;
    const extra = hit as Partial<Pick<SearchHit, "specialties" | "understood">>;
    applyHit({ key: hit.key, slug: hit.slug, name: hit.name, label: hit.label, specialties: extra.specialties, understood: extra.understood });
  }, [query, diseaseList, suggestions, intentHit, applyHit]);

  const toBroader = useCallback(() => {
    setViewMode("broader");
    const chip = CARE_ORGAN_CHIPS.find((c) => c.key === organKey);
    if (chip && !query.trim()) setQuery(chip.label);
  }, [organKey, query]);

  const focusKey = broader ? searchFocus?.key || organKey : organKey;
  const specialty = specialtyForOrgan(focusKey);
  const organSpec = specialtyForOrgan(organKey);
  const plural = (n: number) => (n === 1 ? "hospital" : "hospitals");
  const needsLocation = !broader && coverage === "nearby" && !origin && geoSettled;

  let status: string;
  if (!hydrated || matchBusy) {
    status = broader ? `Finding ${searchFocus?.label || "treatment"} hospitals…` : `Finding ${organSpec} hospitals…`;
  } else if (matchError) {
    status = matchError;
  } else if (places.length) {
    const n = places.length;
    status = broader
      ? `${n} ${plural(n)} for ${searchFocus?.label || "this search"}`
      : coverage === "india"
        ? `${n} ${organSpec} ${plural(n)} in ${indiaState}`
        : `${n} ${organSpec} ${plural(n)} within ${ORGAN_NEAR_KM} km`;
  } else if (broader) {
    status = query.trim()
      ? intentEmpty || rag?.emptyReason || "Could not tell which body part that search refers to. Try a symptom or organ name."
      : "Search an organ or disease to see where treatment is available.";
  } else if (!organKey) {
    status = "Select an organ system to filter hospitals.";
  } else if (coverage === "nearby" && !origin) {
    status = geoError || "Allow location to see hospitals near you.";
  } else {
    status =
      rag?.emptyReason ||
      (coverage === "india"
        ? `No ${organSpec} hospitals listed in ${indiaState} yet. Try another state.`
        : `No ${organSpec} hospitals within ${ORGAN_NEAR_KM} km. Try All India.`);
  }

  const understood =
    broader && searchFocus
      ? searchFocus.understood ||
        intentHit?.understood ||
        `${specialtyForOrgan(searchFocus.key || organKey)} · ${searchFocus.label}. Navigation help only, not a diagnosis.`
      : null;

  const title = broader ? "Where to go" : coverage === "india" ? `Hospitals in ${indiaState}` : "Hospitals near you";

  return {
    organChips: organChipRow,
    organKey,
    broader,
    coverage,
    indiaState,
    origin,
    geoError,
    needsLocation,
    hydrated,
    matchBusy,
    matchError,
    query,
    suggestOpen,
    suggestions,
    searchFocus,
    understood,
    places,
    selected,
    focusKey,
    specialty,
    status,
    title,
    mapOpen,
    zoomPickRef,
    pickOrgan,
    setCoverage,
    setIndiaState,
    toBroader,
    toOrgan: () => setViewMode("organ"),
    onQuery: (v) => {
      setQuery(v);
      setSuggestOpen(true);
    },
    openSuggest: () => setSuggestOpen(true),
    closeSuggest: () => setSuggestOpen(false),
    submitSearch,
    applyHit,
    select: (id) => {
      zoomPickRef.current = true;
      setSelectedLocId(id);
    },
    retry: () => setRetryNonce((n) => n + 1),
    toggleMap: () => setMapOpen((o) => !o),
  };
}

/* ═══════════════════════ daily care tips ═══════════════════════ */

type TipsModel = { tips: CareTip[] | null; failed: boolean; busyId: string | null; next: (t: CareTip) => void };

function useCareTips(enabled: boolean): TipsModel {
  const [tips, setTips] = useState<CareTip[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const asked = useRef(false);

  useEffect(() => {
    if (!enabled || asked.current) return;
    asked.current = true;
    platformApi<{ tips?: CareTip[] }>("/care-tips/daily?limit=3")
      .then((d) => setTips(d.tips || []))
      .catch(() => {
        setFailed(true);
        setTips([]);
      });
  }, [enabled]);

  const next = useCallback(
    async (tip: CareTip) => {
      const visibleIds = (tips || []).map((t) => t.id);
      setBusyId(tip.id);
      try {
        const data = await platformApi<{ replacement?: CareTip | null }>("/care-tips/use", {
          method: "POST",
          body: JSON.stringify({ tipId: tip.id, visibleIds }),
        });
        const replacement = data.replacement;
        setTips((prev) => (prev ? (replacement ? prev.map((t) => (t.id === tip.id ? replacement : t)) : prev.filter((t) => t.id !== tip.id)) : prev));
      } catch {
        /* keep the tip on screen */
      } finally {
        setBusyId(null);
      }
    },
    [tips]
  );

  return { tips, failed, busyId, next };
}

/* ═══════════════════════ the section ═══════════════════════ */

type PeopleModel = {
  isDoctor: boolean;
  canBook: boolean;
  error: string | null;
  query: string;
  setQuery: (v: string) => void;
  specialties: string[];
  spec: string;
  setSpec: (s: string) => void;
  clear: () => void;
  doctors: DoctorRow[];
  patients: PatientRow[];
  total: number;
  shown: number;
  settled: boolean;
  countText: string;
  selectedDoctor: DoctorRow | null;
  selectedPatient: PatientRow | null;
  select: (id: string) => void;
  book: (d: DoctorRow) => void;
  message: (d: DoctorRow) => void;
  messagePatient: (p: PatientRow) => void;
};

type CareModel = { p: PeopleModel; f: Finder; t: TipsModel };

export function CareTeamView({ active, role, doctors, patients, error, onMessage, onBook, listLoading }: CareTeamViewProps) {
  const { theme } = usePtTheme();
  const isDoctor = role === "doctor";
  const f = useHospitalFinder(active, !isDoctor);
  const t = useCareTips(active && !isDoctor);
  const [query, setQuery] = useState("");
  const [spec, setSpec] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [waited, setWaited] = useState(false);

  // PlatformApp loads the list when the section opens; give it a moment before calling an empty list empty.
  useEffect(() => {
    if (!active || waited) return;
    const timer = window.setTimeout(() => setWaited(true), 2500);
    return () => window.clearTimeout(timer);
  }, [active, waited]);

  const docRows = doctors as DoctorRow[];
  const patRows = patients as PatientRow[];
  const specialties = useMemo(() => {
    const out: string[] = [];
    for (const d of docRows) {
      const s = clean(d.specialty);
      if (s && !out.includes(s)) out.push(s);
    }
    return out;
  }, [docRows]);
  const activeSpec = specialties.includes(spec) ? spec : "";
  const q = query.trim().toLowerCase();
  const shownDoctors = useMemo(
    () =>
      docRows.filter(
        (d) =>
          (!activeSpec || clean(d.specialty) === activeSpec) &&
          (!q || [d.name, d.specialty, clean(d.hospital)].some((x) => (x || "").toLowerCase().includes(q)))
      ),
    [docRows, activeSpec, q]
  );
  const shownPatients = useMemo(
    () => patRows.filter((p) => !q || [p.name, p.condition].some((x) => (x || "").toLowerCase().includes(q))),
    [patRows, q]
  );
  const total = isDoctor ? patRows.length : docRows.length;
  const shown = isDoctor ? shownPatients.length : shownDoctors.length;
  const [one, many] = isDoctor ? ["patient", "patients"] : ["doctor", "doctors"];
  const countText = total === 0 ? "" : shown === total ? `${total} ${total === 1 ? one : many}` : `${shown} of ${total} ${many}`;

  const p: PeopleModel = {
    isDoctor,
    canBook: MARKETPLACE_ENABLED && !isDoctor,
    error,
    query,
    setQuery,
    specialties,
    spec: activeSpec,
    setSpec,
    clear: () => {
      setQuery("");
      setSpec("");
    },
    doctors: shownDoctors,
    patients: shownPatients,
    total,
    shown,
    settled: listLoading != null ? !listLoading : waited || total > 0 || Boolean(error),
    countText,
    selectedDoctor: shownDoctors.find((d) => d.id === selectedId) || shownDoctors[0] || null,
    selectedPatient: shownPatients.find((x) => x.id === selectedId) || shownPatients[0] || null,
    select: setSelectedId,
    book: (d) => onBook(d.id, d.name, d.initials, d.specialty),
    message: (d) => onMessage(d.id, d.name, d.initials, d.specialty),
    messagePatient: (x) => onMessage(x.id, x.name, x.initials, x.condition),
  };
  const m: CareModel = { p, f, t };

  return (
    <PtView active={active} label={isDoctor ? "My patients" : "Care team"} className={`pt-ct pt-ct--${theme}`}>
      {theme === "harbor" ? <HarborCare m={m} /> : theme === "sage" ? <SageCare m={m} /> : <NordicCare m={m} />}
    </PtView>
  );
}

/* ═══════════════════════ shared pieces ═══════════════════════ */

/** Search box + specialty filter over the doctors (or patients) list. */
function PeopleSearch({ p, filter }: { p: PeopleModel; filter: "chips" | "select" }) {
  const compact = filter === "select";
  const id = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <div className="cteam-people" role="search" aria-label={p.isDoctor ? "Your patients" : "Doctors"}>
      <div className="cteam-people__field">
        <label className="pt-sr" htmlFor={`${id}-q`}>
          {p.isDoctor ? "Search your patients" : "Search doctors"}
        </label>
        <PtIcon name="search" size={18} />
        <input
          id={`${id}-q`}
          ref={inputRef}
          className="cteam-people__input"
          type="search"
          autoComplete="off"
          spellCheck={false}
          value={p.query}
          placeholder={
            p.isDoctor
              ? compact
                ? "Search patients"
                : "Search by name or condition"
              : compact
                ? "Search doctors or hospitals"
                : "Search by name, specialty or hospital"
          }
          onChange={(e) => p.setQuery(e.target.value)}
        />
        {p.query ? (
          <button
            type="button"
            className="cteam-clear"
            aria-label="Clear search"
            onClick={() => {
              p.setQuery("");
              inputRef.current?.focus();
            }}
          >
            <PtIcon name="x" size={16} />
          </button>
        ) : null}
      </div>
      {!p.isDoctor && p.specialties.length > 1 ? (
        filter === "select" ? (
          <div className="cteam-people__select">
            <label className="pt-sr" htmlFor={`${id}-s`}>
              Specialty
            </label>
            <select id={`${id}-s`} className="pt-select" value={p.spec} onChange={(e) => p.setSpec(e.target.value)}>
              <option value="">All specialties</option>
              {p.specialties.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="cteam-chips" role="group" aria-label="Specialty">
            <button type="button" className="cteam-chip" aria-pressed={!p.spec} onClick={() => p.setSpec("")}>
              All
            </button>
            {p.specialties.map((s) => (
              <button key={s} type="button" className="cteam-chip" aria-pressed={p.spec === s} onClick={() => p.setSpec(p.spec === s ? "" : s)}>
                {s}
              </button>
            ))}
          </div>
        )
      ) : null}
      <p className="pt-sr" role="status">
        {p.countText}
      </p>
    </div>
  );
}

/** Loading, empty and no-match states of the list. */
function PeopleState({ p }: { p: PeopleModel }) {
  const noun = p.isDoctor ? "patients" : "doctors";
  if (p.total === 0) {
    if (!p.settled) {
      return (
        <div className="cteam-skel" aria-busy="true">
          <span className="pt-sr">{p.isDoctor ? "Loading your patients…" : "Loading doctors…"}</span>
          <i className="pt-skel" />
          <i className="pt-skel" />
          <i className="pt-skel" />
        </div>
      );
    }
    if (p.error) return null;
    return (
      <p className="cteam-empty">
        {p.isDoctor ? "No patients yet. Patients you consult with will show here." : "No doctors are listed yet."}
      </p>
    );
  }
  if (p.shown > 0) return null;
  const q = p.query.trim();
  return (
    <div className="cteam-empty">
      <p>{q ? `No ${noun} match “${q}”${p.spec ? ` in ${p.spec}` : ""}.` : `No ${noun} to show.`}</p>
      <button type="button" className="pt-link" onClick={p.clear}>
        Clear search
      </button>
    </div>
  );
}

function DoctorLine({ d }: { d: DoctorRow }) {
  return <>{[clean(d.specialty), clean(d.hospital)].filter(Boolean).join(" · ")}</>;
}

/** Organ chips, Nearby / All India and the state, or the condition search. */
function FinderControls({ f }: { f: Finder }) {
  const id = useId();
  return (
    <div className="cteam-find">
      <div className="pt-seg cteam-modes" role="group" aria-label="Find hospitals">
        <button type="button" aria-pressed={!f.broader} onClick={f.toOrgan}>
          By organ
        </button>
        <button type="button" aria-pressed={f.broader} onClick={f.toBroader}>
          By condition
        </button>
      </div>
      {f.broader ? (
        <ConditionSearch f={f} />
      ) : (
        <>
          <div className="cteam-chips cteam-organs" role="group" aria-label="Organ">
            {f.organChips.map((c) => (
              <button key={c.key} type="button" className="cteam-chip" aria-pressed={f.organKey === c.key} onClick={() => f.pickOrgan(c)}>
                {c.label}
              </button>
            ))}
          </div>
          <div className="cteam-where">
            <div className="pt-seg" role="group" aria-label="Where">
              <button type="button" aria-pressed={f.coverage === "nearby"} onClick={() => f.setCoverage("nearby")}>
                <PtIcon name="mapPin" size={15} />
                Nearby
              </button>
              <button type="button" aria-pressed={f.coverage === "india"} onClick={() => f.setCoverage("india")}>
                <PtIcon name="globe" size={15} />
                All India
              </button>
            </div>
            {f.coverage === "india" ? (
              <div className="cteam-state">
                <label htmlFor={`${id}-st`}>State</label>
                <select id={`${id}-st`} className="pt-select" value={f.indiaState} onChange={(e) => f.setIndiaState(e.target.value)}>
                  {STATE_NAMES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}

function ConditionSearch({ f }: { f: Finder }) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const showList = f.suggestOpen && f.suggestions.length > 0;
  return (
    <div
      className="cteam-cond"
      role="search"
      aria-label="Hospitals by condition"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) f.closeSuggest();
      }}
    >
      <label className="cteam-cond__label" htmlFor={`${id}-q`}>
        Organ, condition or symptom
      </label>
      <div className="cteam-cond__field">
        <PtIcon name="search" size={17} />
        <input
          id={`${id}-q`}
          ref={inputRef}
          className="pt-input"
          type="search"
          autoComplete="off"
          spellCheck={false}
          placeholder="Search organ or disease — heart, liver, kidney…"
          value={f.query}
          aria-describedby={f.understood ? `${id}-u` : undefined}
          aria-controls={showList ? `${id}-l` : undefined}
          onChange={(e) => f.onQuery(e.target.value)}
          onFocus={f.openSuggest}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              f.submitSearch();
            } else if (e.key === "Escape") {
              f.closeSuggest();
            }
          }}
        />
        {f.query ? (
          <button
            type="button"
            className="cteam-clear"
            aria-label="Clear the condition search"
            onClick={() => {
              f.onQuery("");
              inputRef.current?.focus();
            }}
          >
            <PtIcon name="x" size={16} />
          </button>
        ) : null}
      </div>
      {showList ? (
        <ul className="cteam-sugg" id={`${id}-l`} aria-label="Suggestions">
          {f.suggestions.map((s) => (
            <li key={`${s.slug}-${s.label}`}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => f.applyHit(s)}>
                <PtIcon name="search" size={14} />
                {s.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {f.understood ? (
        <p className="cteam-understood" id={`${id}-u`}>
          <strong>We understood:</strong> {f.understood}
        </p>
      ) : null}
    </div>
  );
}

/** Google Places photo when the API has one, otherwise the hospital's initials. */
function HospitalMark({ loc }: { loc: Place }) {
  const { name, lat, lng } = loc;
  const city = cityOf(loc);
  const mark = useMemo(() => resolveHospitalImage(name, city).mark, [name, city]);
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let dead = false;
    let objectUrl = "";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new hospital drops the last photo while this effect fetches its own
    setSrc(null);
    setFailed(false);
    const q = new URLSearchParams({ name, city, lat: String(lat), lng: String(lng) });
    // The session travels in httpOnly cookies (same-origin), as in the rest of the platform.
    sessionFetch(`/api/platform/care-team/google-photo?${q.toString()}`)
      .then((r) => (r.ok ? r.blob() : null))
      .then((blob) => {
        if (dead || !blob || blob.size < 80) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      dead = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [name, city, lat, lng]);
  return (
    <span className="cteam-mark" aria-hidden>
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- blob URL from the API
        <img src={src} alt="" onError={() => setFailed(true)} />
      ) : (
        mark
      )}
    </span>
  );
}

/** Status line, the ranked list of hospitals, and the map on request. */
function HospitalList({ f, theme }: { f: Finder; theme: PtThemeId }) {
  const mapId = useId();
  const loading = !f.hydrated || f.matchBusy;
  const canMap = f.places.length > 0 || Boolean(f.origin);
  const where = (loc: Place) =>
    f.broader
      ? f.origin
        ? `${loc.area} · ${loc.km.toFixed(1)} km`
        : loc.area
      : f.coverage === "india" || !f.origin
        ? loc.area
        : `${loc.km.toFixed(1)} km away`;
  return (
    <div className="cteam-hosps" aria-busy={loading || undefined}>
      <p className={`cteam-status${f.places.length || loading ? "" : " is-empty"}`} role="status">
        {f.status}
      </p>
      {f.needsLocation && !loading ? (
        <div className="cteam-acts">
          <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={() => f.setCoverage("india")}>
            <PtIcon name="globe" size={15} />
            Browse All India
          </button>
        </div>
      ) : null}
      {f.matchError && !loading ? (
        <div className="cteam-acts">
          <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={f.retry}>
            <PtIcon name="refresh" size={15} />
            Try again
          </button>
        </div>
      ) : null}
      {loading && f.places.length === 0 ? (
        <div className="cteam-skel" aria-hidden>
          <i className="pt-skel" />
          <i className="pt-skel" />
        </div>
      ) : null}
      {f.places.length ? (
        <ol className={`cteam-hlist${f.broader ? " is-ranked" : ""}`}>
          {f.places.map((loc, i) => (
            <li key={loc.id} className="cteam-hosp" aria-current={f.mapOpen && f.selected?.id === loc.id ? "true" : undefined}>
              {f.broader ? (
                <span className="cteam-rank pt-num" aria-hidden>
                  {i + 1}
                </span>
              ) : null}
              <HospitalMark loc={loc} />
              <div className="cteam-hosp__main">
                <strong>{loc.name}</strong>
                <span>
                  {loc.spec || f.specialty} · {where(loc)}
                </span>
                {f.broader && loc.why ? <span className="cteam-hosp__why">{loc.why}</span> : null}
              </div>
              <div className="cteam-hosp__side">
                {i === 0 && !f.broader ? <Tag tone="ok">{f.origin ? "Nearest" : "Top match"}</Tag> : null}
                <a
                  className="pt-link"
                  href={mapsUrlFor(loc)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => f.select(loc.id)}
                >
                  View on map
                  <PtIcon name="external" size={14} />
                  <span className="pt-sr">, {loc.name} in Google Maps, opens in a new tab</span>
                </a>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      {canMap ? (
        <div className="cteam-maprow">
          <button type="button" className="pt-link" aria-expanded={f.mapOpen} aria-controls={mapId} onClick={f.toggleMap}>
            <PtIcon name="mapPin" size={15} />
            {f.mapOpen ? "Hide the map" : "Show these on a map"}
          </button>
        </div>
      ) : null}
      {canMap && f.mapOpen ? <CareMap f={f} theme={theme} id={mapId} /> : null}
    </div>
  );
}

/** The live map (Leaflet + OpenStreetMap tiles), same markers and popups as before. */
function CareMap({ f, theme, id }: { f: Finder; theme: PtThemeId; id: string }) {
  const el = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const leafletRef = useRef<LeafletNS | null>(null);
  const markersRef = useRef<LeafletLayer[]>([]);
  const youRef = useRef<LeafletLayer | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const { places, origin, selected, broader, zoomPickRef, focusKey } = f;
  const nearby = !broader && f.coverage === "nearby";
  // Read inside map handlers, so a parent re-render does not rebuild the markers.
  const selectRef = useRef(f.select);
  const selectedIdRef = useRef(selected?.id);
  useLayoutEffect(() => {
    selectRef.current = f.select;
    selectedIdRef.current = selected?.id;
  });
  const youFill = theme === "harbor" ? "#6ee7c8" : theme === "sage" ? "#3d5a4a" : "#20262b";

  const iconFor = useCallback(
    (L: LeafletNS, i: number, isOn: boolean) =>
      L.divIcon({
        className: `cteam-pin${broader ? " cteam-pin--num" : ""}${isOn ? " is-on" : ""}`,
        html: broader ? `<span>${i + 1}</span>` : "<span></span>",
        iconSize: broader ? [28, 28] : [20, 20],
        iconAnchor: broader ? [14, 14] : [10, 10],
      }),
    [broader]
  );

  // Map, "you are here" and one marker per hospital (rebuilt when the list changes).
  useEffect(() => {
    const first = places[0];
    const center = first ? { lat: first.lat, lng: first.lng } : origin;
    if (!el.current || !center) return;
    let cancelled = false;
    loadLeaflet()
      .then((L) => {
        if (cancelled || !el.current) return;
        leafletRef.current = L;
        if (!mapRef.current) {
          const created = L.map(el.current, { zoomControl: true, attributionControl: true });
          L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 19,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          }).addTo(created);
          created.setView([center.lat, center.lng], places.length ? spreadZoom(places, origin) : broader ? 12 : 11);
          mapRef.current = created;
          requestAnimationFrame(() => created.invalidateSize());
        }
        const map = mapRef.current;
        if (!map) return;
        if (origin) {
          if (!youRef.current) {
            youRef.current = L.circleMarker([origin.lat, origin.lng], {
              radius: 7,
              color: "#ffffff",
              weight: 2.5,
              fillColor: youFill,
              fillOpacity: 1,
            }).addTo(map);
            youRef.current.bindPopup("You are here");
          } else {
            youRef.current.setLatLng([origin.lat, origin.lng]);
          }
        }
        markersRef.current.forEach((mk) => {
          try {
            mk.remove();
          } catch {
            /* already removed */
          }
        });
        markersRef.current = places.map((pl, i) => {
          const marker = L.marker([pl.lat, pl.lng], {
            icon: iconFor(L, i, selectedIdRef.current === pl.id),
            title: pl.name,
            keyboard: true,
          }).addTo(map);
          const spec = pl.spec || specialtyForOrgan(focusKey);
          marker.bindPopup(
            `<strong>${escapeHtml(pl.name)}</strong><br/>${escapeHtml(spec)} · ${escapeHtml(pl.area)}<br/><a href="${escapeHtml(mapsUrlFor(pl))}" target="_blank" rel="noopener noreferrer">Open in Google Maps</a>`
          );
          marker.on("click", () => {
            selectRef.current(pl.id);
            map.setView([pl.lat, pl.lng], 16);
          });
          return marker;
        });
        const picked = places.find((pl) => pl.id === selectedIdRef.current);
        const pts: Array<[number, number]> = places.map((pl) => [pl.lat, pl.lng]);
        if (origin && nearby) pts.push([origin.lat, origin.lng]);
        if (zoomPickRef.current && picked) map.setView([picked.lat, picked.lng], 16);
        else if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 14 });
        else if (first) map.setView([first.lat, first.lng], 13);
      })
      .catch(() => {
        if (!cancelled) setMapError("Could not load the live map.");
      });
    return () => {
      cancelled = true;
    };
  }, [places, origin, broader, nearby, youFill, focusKey, iconFor, zoomPickRef]);

  // A new pick: restyle the pins (popups stay open) and zoom to it.
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) return;
    markersRef.current.forEach((mk, i) => mk.setIcon(iconFor(L, i, places[i]?.id === selected?.id)));
    if (zoomPickRef.current && selected) map.setView([selected.lat, selected.lng], 16);
  }, [selected, places, iconFor, zoomPickRef]);

  useEffect(() => {
    const timer = window.setTimeout(() => mapRef.current?.invalidateSize(), 180);
    return () => window.clearTimeout(timer);
  }, [places.length, origin, broader]);

  useEffect(() => {
    const onResize = () => mapRef.current?.invalidateSize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(
    () => () => {
      mapRef.current?.remove();
      mapRef.current = null;
      youRef.current = null;
      markersRef.current = [];
    },
    []
  );

  return (
    <div className="cteam-map" id={id}>
      <div ref={el} className="cteam-map__canvas" role="region" aria-label="Map of the hospitals listed" hidden={Boolean(mapError)} />
      {mapError ? (
        <p className="pt-error">{mapError}</p>
      ) : (
        <p className="cteam-map__legend">
          {origin ? (
            <span>
              <i className="is-you" aria-hidden />
              You are here
            </span>
          ) : null}
          <span>
            <i className="is-care" aria-hidden />
            Hospitals in the list
          </span>
        </p>
      )}
    </div>
  );
}

const TIP_ICON: Record<string, PtIconName> = { sun: "sun", heart: "heart", leaf: "leaf", walk: "feet", droplet: "droplet" };
const tipTone = (tone: string) => (["sun", "heart", "leaf", "move", "drop"].includes(tone) ? tone : "leaf");

function TipList({ t }: { t: TipsModel }) {
  if (t.tips === null) {
    return (
      <p className="cteam-quiet" role="status">
        Loading today’s tips…
      </p>
    );
  }
  if (t.failed) return <p className="cteam-quiet">Care tips are not available right now.</p>;
  if (t.tips.length === 0) return <p className="cteam-quiet">No new tips today. Check back tomorrow.</p>;
  return (
    <>
      <ul className="cteam-tips">
        {t.tips.map((tip) => (
          <li key={tip.id} className={`cteam-tip cteam-tip--${tipTone(tip.tone)}`}>
            <span className="cteam-tip__ico" aria-hidden>
              <PtIcon name={TIP_ICON[tip.icon] || "leaf"} size={17} />
            </span>
            <div className="cteam-tip__body">
              <Tag tone="line">{tip.tag}</Tag>
              <strong>{tip.title}</strong>
              <p>{tip.body}</p>
              <button type="button" className="pt-link" disabled={t.busyId === tip.id} onClick={() => void t.next(tip)}>
                Show another
                <span className="pt-sr"> instead of “{tip.title}”</span>
              </button>
            </div>
          </li>
        ))}
      </ul>
      <p className="pt-note">General education, not medical advice.</p>
    </>
  );
}

/* ═══════════════════════ Nordic Morning ═══════════════════════ */

function NordicCare({ m }: { m: CareModel }) {
  const { p, f, t } = m;
  return (
    <div className="ptn-wrap">
      <div className="nct">
        <header className="nct-head">
          <p className="pt-kicker">{p.isDoctor ? "Your practice" : "Doctors & hospitals"}</p>
          <h1 className="nct-title">{p.isDoctor ? "My patients" : "Your care team"}</h1>
          <p className="nct-sub">
            {p.isDoctor
              ? "Patients you are consulting with."
              : "Book or message a doctor, and find hospitals for a specific organ or condition."}
          </p>
        </header>
        {p.error ? (
          <p className="pt-error" role="alert">
            {p.error}
          </p>
        ) : null}
        <PeopleSearch p={p} filter="chips" />

        <section className="nct-dir" aria-labelledby="ct-n-dir">
          <h2 className="pt-kicker" id="ct-n-dir">
            {p.isDoctor ? "Patients" : "Doctors"} <b>{p.shown || ""}</b>
          </h2>
          <PeopleState p={p} />
          {p.isDoctor ? (
            <ul className="nct-rows">
              {p.patients.map((x) => {
                const facts = patientFacts(x);
                return (
                  <li key={x.id} className="nct-person">
                    <Avatar name={x.name} initials={x.initials} />
                    <div className="nct-person__main">
                      <strong>{x.name}</strong>
                      <span>{x.condition}</span>
                      {facts.length ? <span>{facts.join(" · ")}</span> : null}
                    </div>
                    <div className="nct-person__acts">
                      <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={() => p.messagePatient(x)}>
                        Message<span className="pt-sr"> {x.name}</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="nct-rows">
              {p.doctors.map((d) => {
                const facts = doctorFacts(d);
                const fee = feeOf(d);
                return (
                  <li key={d.id} className="nct-person">
                    <Avatar name={d.name} initials={d.initials} photo={d.avatarUrl} />
                    <div className="nct-person__main">
                      <strong>{d.name}</strong>
                      <span>
                        <DoctorLine d={d} />
                      </span>
                      {facts.length ? <span>{facts.join(" · ")}</span> : null}
                    </div>
                    <div className="nct-person__meta">
                      {d.verified ? <Tag tone="ok">Verified</Tag> : null}
                      {fee != null ? (
                        <span className="nct-fee">
                          <strong className="pt-num">{rupees(fee)}</strong> per visit
                        </span>
                      ) : null}
                    </div>
                    <div className="nct-person__acts">
                      {p.canBook ? (
                        <button type="button" className="pt-btn pt-btn--primary pt-btn--sm" onClick={() => p.book(d)}>
                          Book<span className="pt-sr"> a visit with {d.name}</span>
                        </button>
                      ) : null}
                      <button type="button" className="pt-link" onClick={() => p.message(d)}>
                        Message<span className="pt-sr"> {d.name}</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {!p.isDoctor ? (
          <div className="nct-mods">
            <section className="nct-mod" aria-labelledby="ct-n-find">
              <h2 className="pt-kicker" id="ct-n-find">
                Find a hospital
              </h2>
              <div className="nct-mod__body">
                <FinderControls f={f} />
              </div>
            </section>
            <section className="nct-mod" aria-labelledby="ct-n-hosp">
              <h2 className="pt-kicker" id="ct-n-hosp">
                {f.broader ? "Where to go" : "Hospitals"} <b>{f.places.length || ""}</b>
              </h2>
              <div className="nct-mod__body">
                <HospitalList f={f} theme="nordic" />
              </div>
            </section>
            <section className="nct-mod" aria-labelledby="ct-n-tips">
              <h2 className="pt-kicker" id="ct-n-tips">
                Care tips
              </h2>
              <div className="nct-mod__body">
                <TipList t={t} />
              </div>
            </section>
          </div>
        ) : null}
        <p className="nct-foot">Not for emergencies — call 112.</p>
      </div>
    </div>
  );
}

/* ═══════════════════════ Deep Harbor ═══════════════════════ */

function HarborCare({ m }: { m: CareModel }) {
  const { p, f, t } = m;
  const nameRef = useRef<HTMLHeadingElement | null>(null);
  const sel = p.isDoctor ? p.selectedPatient : p.selectedDoctor;
  const pick = (id: string) => {
    p.select(id);
    // Stacked panes: bring the card into view.
    if (window.matchMedia?.("(max-width: 860px)").matches) requestAnimationFrame(() => nameRef.current?.focus());
  };
  const crumbs = [p.isDoctor ? "My patients" : "Care team", sel?.name || (p.isDoctor ? "Patients" : "Doctors")];
  const emptyTitle =
    p.total === 0
      ? p.settled
        ? p.isDoctor
          ? "No patients yet"
          : "No doctors listed yet"
        : p.isDoctor
          ? "Loading your patients…"
          : "Loading doctors…"
      : p.isDoctor
        ? "No patient matches your search"
        : "No doctor matches your search";

  return (
    <div className="pth-split">
      <div className="pth-list">
        <div className="pth-list__head">
          <p className="hct-kicker">{p.isDoctor ? "Your practice" : "Doctors & hospitals"}</p>
          <h1 className="pt-h1" id="ct-h-title">
            {p.isDoctor ? "My patients" : "Care team"}
          </h1>
          <p className="hct-sub">{p.isDoctor ? "Patients you are consulting with" : "Book or message a doctor"}</p>
          <PeopleSearch p={p} filter="select" />
        </div>
        {p.error ? (
          <p className="pt-error hct-err" role="alert">
            {p.error}
          </p>
        ) : null}
        <div className="pth-group">
          <h2>
            {p.isDoctor ? "Patients" : "Doctors"} <span>{p.shown || ""}</span>
          </h2>
          <div className="hct-state">
            <PeopleState p={p} />
          </div>
          <ul className="pth-rows">
            {p.isDoctor
              ? p.patients.map((x) => (
                  <li key={x.id}>
                    <button type="button" className="pth-row" aria-current={sel?.id === x.id ? "true" : undefined} onClick={() => pick(x.id)}>
                      <Avatar name={x.name} initials={x.initials} size="sm" tone="info" />
                      <span className="pth-row__body">
                        <span className="pth-row__top">
                          <strong>{x.name}</strong>
                        </span>
                        <p>{x.condition}</p>
                      </span>
                    </button>
                  </li>
                ))
              : p.doctors.map((d) => {
                  const fee = feeOf(d);
                  const hospital = clean(d.hospital);
                  return (
                    <li key={d.id}>
                      <button type="button" className="pth-row" aria-current={sel?.id === d.id ? "true" : undefined} onClick={() => pick(d.id)}>
                        <Avatar name={d.name} initials={d.initials} photo={d.avatarUrl} size="sm" tone="info" />
                        <span className="pth-row__body">
                          <span className="pth-row__top">
                            <strong>{d.name}</strong>
                            {fee != null ? <b>{rupees(fee)}</b> : null}
                          </span>
                          <p>{[clean(d.specialty), d.verified ? "Verified" : ""].filter(Boolean).join(" · ")}</p>
                          {hospital ? <p className="hct-row__hosp">{hospital}</p> : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
          </ul>
        </div>
        <p className="pth-list__foot">Not for emergencies. In an emergency, call 112.</p>
      </div>

      <div className="pth-detail">
        <PtBar crumbs={crumbs} />
        <div className="pth-body">
          {sel && p.isDoctor ? (
            <HarborPatientCard x={sel as PatientRow} p={p} nameRef={nameRef} />
          ) : sel ? (
            <HarborDoctorCard d={sel as DoctorRow} p={p} nameRef={nameRef} />
          ) : (
            <section className="hct-profile hct-profile--empty" aria-labelledby="ct-h-none">
              <h2 className="hct-profile__name" id="ct-h-none">
                {emptyTitle}
              </h2>
              <p className="hct-profile__spec">
                {p.isDoctor ? "Patients you consult with will show here." : "Doctors you can book or message will show here."}
              </p>
            </section>
          )}

          {!p.isDoctor ? (
            <>
              <section className="pt-card hct-card" aria-labelledby="ct-h-find">
                <div className="pt-card__head">
                  <span className="pth-ico pth-ico--info" aria-hidden>
                    <PtIcon name="building" size={17} />
                  </span>
                  <h2 className="pt-card__title" id="ct-h-find">
                    Find a hospital
                  </h2>
                </div>
                <FinderControls f={f} />
              </section>
              <section className="pt-card hct-card" aria-labelledby="ct-h-hosp">
                <div className="pt-card__head">
                  <span className="pth-ico pth-ico--ok" aria-hidden>
                    <PtIcon name="mapPin" size={17} />
                  </span>
                  <h2 className="pt-card__title" id="ct-h-hosp">
                    {f.title}
                  </h2>
                  {f.places.length ? <Tag tone="info">{f.places.length}</Tag> : null}
                </div>
                <HospitalList f={f} theme="harbor" />
              </section>
              <section className="pt-card hct-card" aria-labelledby="ct-h-tips">
                <div className="pt-card__head">
                  <span className="pth-ico pth-ico--warn" aria-hidden>
                    <PtIcon name="sparkle" size={17} />
                  </span>
                  <h2 className="pt-card__title" id="ct-h-tips">
                    Care tips for today
                  </h2>
                </div>
                <TipList t={t} />
              </section>
            </>
          ) : null}
        </div>
        <p className="pth-foot">Agents Assemble · Doctors &amp; Patients</p>
      </div>
    </div>
  );
}

function HarborDoctorCard({ d, p, nameRef }: { d: DoctorRow; p: PeopleModel; nameRef: MutableRefObject<HTMLHeadingElement | null> }) {
  const facts = doctorFacts(d);
  const fee = feeOf(d);
  const hospital = clean(d.hospital);
  return (
    <section className="hct-profile" aria-labelledby="ct-h-sel">
      <div className="hct-profile__top">
        <Avatar name={d.name} initials={d.initials} photo={d.avatarUrl} size="lg" tone="accent" />
        <div className="hct-profile__id">
          <h2 className="hct-profile__name" id="ct-h-sel" tabIndex={-1} ref={nameRef}>
            {d.name}
          </h2>
          <p className="hct-profile__spec">
            {d.verified ? <PtIcon name="shieldCheck" size={15} /> : null}
            {[clean(d.specialty), d.verified ? "Verified" : ""].filter(Boolean).join(" · ")}
          </p>
          {hospital ? (
            <p className="hct-profile__line">
              <PtIcon name="building" size={15} />
              {hospital}
            </p>
          ) : null}
        </div>
        {fee != null ? (
          <p className="hct-fee">
            <strong className="pt-num">{rupees(fee)}</strong>
            <span>per visit</span>
          </p>
        ) : null}
      </div>
      {facts.length ? (
        <ul className="hct-facts">
          {facts.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      ) : null}
      <div className="hct-profile__acts">
        {p.canBook ? (
          <button type="button" className="pt-btn pt-btn--primary" onClick={() => p.book(d)}>
            <PtIcon name="calendarPlus" size={16} />
            Book appointment
          </button>
        ) : null}
        <button type="button" className="pt-btn pt-btn--ghost" onClick={() => p.message(d)}>
          <PtIcon name="message" size={16} />
          Message
        </button>
      </div>
    </section>
  );
}

function HarborPatientCard({ x, p, nameRef }: { x: PatientRow; p: PeopleModel; nameRef: MutableRefObject<HTMLHeadingElement | null> }) {
  const facts = patientFacts(x);
  return (
    <section className="hct-profile" aria-labelledby="ct-h-sel">
      <div className="hct-profile__top">
        <Avatar name={x.name} initials={x.initials} size="lg" tone="info" />
        <div className="hct-profile__id">
          <h2 className="hct-profile__name" id="ct-h-sel" tabIndex={-1} ref={nameRef}>
            {x.name}
          </h2>
          <p className="hct-profile__spec">{x.condition}</p>
          {facts.length ? <p className="hct-profile__line">{facts.join(" · ")}</p> : null}
        </div>
      </div>
      <div className="hct-profile__acts">
        <button type="button" className="pt-btn pt-btn--primary" onClick={() => p.messagePatient(x)}>
          <PtIcon name="message" size={16} />
          Message
        </button>
      </div>
    </section>
  );
}

/* ═══════════════════════ Sage Journal ═══════════════════════ */

function SageCare({ m }: { m: CareModel }) {
  const { p, f, t } = m;
  return (
    <div className="sct">
      <header className="sct-head">
        <span className="sct-head__ico" aria-hidden>
          <PtIcon name={p.isDoctor ? "users" : "stethoscope"} size={24} strokeWidth={1.6} />
        </span>
        <div>
          <h1 className="sct-title">{p.isDoctor ? "My patients" : "Your care team"}</h1>
          <p className="sct-sub">
            <PtIcon name="leaf" size={16} strokeWidth={1.6} />
            {p.isDoctor ? "Patients you are consulting with." : "Book or message a doctor, and find hospitals near you."}
          </p>
        </div>
        <SageSprig className="sct-head__art" />
      </header>
      {p.error ? (
        <p className="pt-error" role="alert">
          {p.error}
        </p>
      ) : null}
      <div className="pt-card sct-search">
        <PeopleSearch p={p} filter="chips" />
      </div>

      <section className="sct-sec" aria-labelledby="ct-s-list">
        <div className="sct-sec__head">
          <h2 className="sct-h2" id="ct-s-list">
            {p.isDoctor ? "Patients" : "Doctors"}
          </h2>
          {p.shown ? <Tag tone="ok">{p.shown}</Tag> : null}
        </div>
        <PeopleState p={p} />
        <ul className="sct-grid">
          {p.isDoctor
            ? p.patients.map((x) => {
                const facts = patientFacts(x);
                return (
                  <li key={x.id}>
                    <article className="pt-card sct-card" aria-labelledby={`ct-s-${x.id}`}>
                      <Avatar name={x.name} initials={x.initials} size="lg" />
                      <h3 className="sct-card__name" id={`ct-s-${x.id}`}>
                        {x.name}
                      </h3>
                      <p className="sct-card__spec">{x.condition}</p>
                      {facts.length ? <p className="sct-card__line">{facts.join(" · ")}</p> : null}
                      <div className="sct-card__acts">
                        <button type="button" className="pt-btn pt-btn--primary pt-btn--sm" onClick={() => p.messagePatient(x)}>
                          <PtIcon name="message" size={15} />
                          Message<span className="pt-sr"> {x.name}</span>
                        </button>
                      </div>
                    </article>
                  </li>
                );
              })
            : p.doctors.map((d) => {
                const facts = doctorFacts(d);
                const fee = feeOf(d);
                const hospital = clean(d.hospital);
                return (
                  <li key={d.id}>
                    <article className="pt-card sct-card" aria-labelledby={`ct-s-${d.id}`}>
                      <div className="sct-card__top">
                        <Avatar name={d.name} initials={d.initials} photo={d.avatarUrl} size="lg" />
                        {d.verified ? (
                          <Tag tone="ok">
                            <PtIcon name="shieldCheck" size={13} />
                            Verified
                          </Tag>
                        ) : null}
                      </div>
                      <h3 className="sct-card__name" id={`ct-s-${d.id}`}>
                        {d.name}
                      </h3>
                      <p className="sct-card__spec">{clean(d.specialty)}</p>
                      {hospital ? (
                        <p className="sct-card__line">
                          <PtIcon name="building" size={15} />
                          {hospital}
                        </p>
                      ) : null}
                      {facts.length ? <p className="sct-card__line">{facts.join(" · ")}</p> : null}
                      {fee != null ? (
                        <p className="sct-card__fee">
                          <strong>{rupees(fee)}</strong> per visit
                        </p>
                      ) : null}
                      <div className="sct-card__acts">
                        {p.canBook ? (
                          <button type="button" className="pt-btn pt-btn--primary pt-btn--sm" onClick={() => p.book(d)}>
                            Book<span className="pt-sr"> a visit with {d.name}</span>
                          </button>
                        ) : null}
                        <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={() => p.message(d)}>
                          Message<span className="pt-sr"> {d.name}</span>
                        </button>
                      </div>
                    </article>
                  </li>
                );
              })}
        </ul>
      </section>

      {!p.isDoctor ? (
        <div className="sct-lower">
          <section className="pt-card sct-panel sct-tips" aria-labelledby="ct-s-tips">
            <div className="pt-card__head">
              <span className="sct-ico sct-ico--butter" aria-hidden>
                <PtIcon name="sun" size={17} />
              </span>
              <h2 className="sct-panel__title" id="ct-s-tips">
                Care tips
              </h2>
            </div>
            <TipList t={t} />
            <SageSprig className="sct-tips__art" />
          </section>
          <section className="pt-card sct-panel" aria-labelledby="ct-s-hosp">
            <div className="pt-card__head">
              <span className="sct-ico sct-ico--sky" aria-hidden>
                <PtIcon name="mapPin" size={17} />
              </span>
              <h2 className="sct-panel__title" id="ct-s-hosp">
                {f.title}
              </h2>
              {f.places.length ? <Tag tone="info">{f.places.length}</Tag> : null}
            </div>
            <div className="sct-hosp">
              <FinderControls f={f} />
              <HospitalList f={f} theme="sage" />
            </div>
          </section>
        </div>
      ) : null}
      <p className="sct-foot">Soft Wellness by Agents Assemble · Not for emergencies — call 112.</p>
    </div>
  );
}
