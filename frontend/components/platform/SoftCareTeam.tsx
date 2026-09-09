"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DoctorCard, PatientCard, Role } from "./platform-api";
import { platformApi } from "./platform-api";
import { fetchDiseases } from "../../lib/api";
import { IconCareTeam, SoftIconBadge } from "./SoftNavIcons";
import { ORGAN_ICONS, floraForNamesAz, specialtyForOrgan } from "../../lib/care-team-art";
import { resolveHospitalImage } from "../../lib/hospital-images";
import { CARE_ORGAN_CHIPS, CARE_ORGAN_SEARCH_WORDS, type CareOrganChip } from "../../lib/care-organs";
import { CareTeamLeaf } from "./CareTeamLeaf";
import { googleMapsSearchUrl, googleWebSearchUrl } from "../../lib/google-maps";
import { getPlatformToken } from "../../lib/platform-client";
import { STATE_NAMES } from "../../lib/india-states";
import { CARE_SEARCH_ALIASES } from "../../lib/care-search-aliases";
import { useTrackedLoading } from "../../lib/loading-gate";
import { CalmLoader, CalmInlineLoader } from "../ui/CalmLoader";

const ORGAN_NEAR_KM = 45;

type Geo = { lat: number; lng: number };

type Place = {
  id: string;
  name: string;
  area: string;
  kind: "hospital" | "clinic" | "specialist";
  lat: number;
  lng: number;
  km: number;
  doctors: DoctorCard[];
  matchScore: number;
  bestForReport: boolean;
  why: string;
  spec?: string;
  far?: boolean;
  doctorName?: string;
  reception?: string | null;
  phone?: string | null;
  ownership?: "GOVT" | "PRIVATE";
  mapsUrl?: string;
  googleUrl?: string;
  rating?: number | null;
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
  phone?: string | null;
  reception?: string | null;
  email?: string | null;
  ownership?: "GOVT" | "PRIVATE";
  mapsUrl?: string;
  googleUrl?: string;
  rating?: number | null;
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
  suggestions: Array<{
    query: string;
    organ: string;
    slug: string;
    label: string;
    specialties: string[];
  }>;
  emptyReason?: string;
};

type LeafletMap = {
  setView: (ll: [number, number], z: number) => LeafletMap;
  panTo: (ll: [number, number]) => void;
  remove: () => void;
  invalidateSize: () => void;
  on: (ev: string, fn: () => void) => void;
};

type LeafletMarker = {
  addTo: (m: LeafletMap) => LeafletMarker;
  bindPopup: (html: string) => LeafletMarker;
  on: (ev: string, fn: () => void) => LeafletMarker;
  setLatLng: (ll: [number, number]) => void;
};

type LeafletNS = {
  map: (el: HTMLElement, opts?: object) => LeafletMap;
  tileLayer: (url: string, opts?: object) => { addTo: (m: LeafletMap) => void };
  marker: (ll: [number, number], opts?: object) => LeafletMarker;
  circleMarker: (ll: [number, number], opts?: object) => LeafletMarker;
  divIcon: (opts: object) => object;
};

declare global {
  interface Window {
    L?: LeafletNS;
  }
}

const LEAFLET_CSS = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
const LEAFLET_JS = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";

const ORGAN_CHIPS = CARE_ORGAN_CHIPS;
const ORGAN_SEARCH_WORDS = CARE_ORGAN_SEARCH_WORDS;

function resolveOrganSearch(
  query: string,
  diseases: Array<{ slug: string; name: string }>
): (typeof ORGAN_CHIPS)[number] | { key: string; label: string; slug: string; name: string } | null {
  const t = query.trim().toLowerCase();
  if (!t) return null;
  const exactChip = ORGAN_CHIPS.find(
    (c) => c.label.toLowerCase() === t || c.slug === t || c.name.toLowerCase() === t
  );
  if (exactChip) return exactChip;
  for (const chip of ORGAN_CHIPS) {
    const words = ORGAN_SEARCH_WORDS[chip.key] || [chip.label.toLowerCase()];
    if (words.some((w) => t === w || t.startsWith(w) || (t.length >= 4 && w.startsWith(t)))) {
      return chip;
    }
  }
  const labelChip = ORGAN_CHIPS.find(
    (c) => t.length >= 4 && (c.label.toLowerCase().includes(t) || t.includes(c.label.toLowerCase()))
  );
  if (labelChip) return labelChip;
  const disease =
    diseases.find((d) => d.name.toLowerCase() === t || d.slug === t) ||
    diseases.find((d) => d.name.toLowerCase().includes(t) || d.slug.includes(t));
  if (!disease) return null;
  const chip = ORGAN_CHIPS.find((c) => c.slug === disease.slug);
  return chip || { key: "", label: disease.name, slug: disease.slug, name: disease.name };
}

function OrganChipIcon({ kind, size = 44, className }: { kind: string; size?: number; className?: string }) {
  const src = ORGAN_ICONS[kind];
  if (src) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        className={className || "sw-ct-organ-img"}
        draggable={false}
      />
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M4.2 10.2c.3-3.2 2.8-5.6 6-5.8 1.2-.1 2.3.3 3.2 1.1.9-1.6 2.6-2.5 4.5-2.2 2.4.4 4.1 2.5 4.3 5 .2 2.6-1.1 5.1-3.4 6.4-1.2.7-2.6.9-4 .6-.2 1.6-1.3 3-2.8 3.6-2 .8-4.3.2-5.5-1.5-1-1.4-1.2-3.2-.5-4.7-.7-.7-1.2-1.7-1.8-2.5z"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M7 3.5h3.2l1 4.2-2 1.2a12.5 12.5 0 0 0 6 6l1.2-2 4.2 1V17.8A2.2 2.2 0 0 1 18.4 20 15.5 15.5 0 0 1 4 5.6 2.2 2.2 0 0 1 6.2 3.5H7z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 21s7-6.2 7-11.2A7 7 0 0 0 5 9.8C5 14.8 12 21 12 21z"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <circle cx="12" cy="9.5" r="2.2" fill="currentColor" />
    </svg>
  );
}

function MapFoldIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M9 4v16l6-2V2L9 4zM3 7v13l6-2V4L3 7zm18 1-6-2v16l6 2V8z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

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

function haversineKm(a: Geo, b: Geo) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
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
  if (rows.length < 2) return 11;
  const ref = origin || { lat: rows[0]!.lat, lng: rows[0]!.lng };
  const maxKm = Math.max(...rows.map((p) => haversineKm(ref, { lat: p.lat, lng: p.lng })));
  if (maxKm > 400) return 5;
  if (maxKm > 80) return 7;
  if (maxKm > 25) return 10;
  return 12;
}

function placesForOrgan(
  organKey: string,
  rag: CareMatchPayload | null,
  origin: Geo | null,
  coverage: "nearby" | "india"
): Place[] {
  // API already filters by organ — always trust returned matches (do not drop on specialty string mismatch).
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
      kind: "specialist",
      lat: m.lat,
      lng: m.lng,
      km: origin ? haversineKm(origin, { lat: m.lat, lng: m.lng }) : 0,
      doctors: [],
      matchScore: 120 + m.score * 20,
      bestForReport: true,
      why: m.why,
      spec: m.specialty || specialtyForOrgan(organKey),
      doctorName: m.doctorName,
      reception: m.reception,
      phone: m.phone,
      ownership: m.ownership,
      mapsUrl: m.mapsUrl,
      googleUrl: m.googleUrl,
      rating: m.rating,
      placeId: m.placeId,
    });
  }
  if (coverage === "nearby" && !origin) return [];
  const rows = fromRag
    .map((p) => ({
      ...p,
      km: origin ? haversineKm(origin, { lat: p.lat, lng: p.lng }) : p.km,
    }))
    .filter((p) => (coverage === "india" || !origin ? true : p.km <= ORGAN_NEAR_KM))
    .sort((a, b) => a.km - b.km || b.matchScore - a.matchScore);
  return rows;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] || c);
}

function openHospitalMaps(loc: {
  lat: number;
  lng: number;
  name: string;
  area: string;
  mapsUrl?: string;
  placeId?: string | null;
}) {
  window.open(
    loc.mapsUrl ||
      googleMapsSearchUrl({ lat: loc.lat, lng: loc.lng, name: loc.name, area: loc.area, placeId: loc.placeId }),
    "_blank",
    "noopener,noreferrer"
  );
}

function HospitalGoogleCover({ loc }: { loc: Place }) {
  const curated = resolveHospitalImage(loc.name, loc.area.split(",")[0]?.trim() || "");
  const [src, setSrc] = useState<string | null>(curated.src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setSrc(curated.src);
    setFailed(false);
  }, [loc.id, curated.src]);

  useEffect(() => {
    // Prefer curated photo/logo; otherwise fetch Google Places photo when keyed.
    if (curated.src && !curated.src.endsWith(".svg")) return;
    let dead = false;
    let objectUrl = "";
    const token = getPlatformToken() || "";
    const city = loc.area.split(",")[0]?.trim() || "";
    const q = new URLSearchParams({
      name: loc.name,
      city,
      lat: String(loc.lat),
      lng: String(loc.lng),
    });
    fetch(`/api/platform/care-team/google-photo?${q.toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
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
  }, [loc.id, loc.name, loc.area, loc.lat, loc.lng, curated.src]);

  if (src && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        className="sw-ct-hosp-photo"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span className={`sw-ct-hosp-mark sw-ct-hosp-mark-${curated.brand}`} aria-hidden>
      {curated.mark}
    </span>
  );
}

function loadLeaflet(): Promise<LeafletNS> {
  if (window.L) return Promise.resolve(window.L);
  return new Promise((resolve, reject) => {
    if (!document.querySelector(`link[href="${LEAFLET_CSS}"]`)) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = LEAFLET_CSS;
      document.head.appendChild(link);
    }
    const existing = document.querySelector(`script[src="${LEAFLET_JS}"]`) as HTMLScriptElement | null;
    const done = () => (window.L ? resolve(window.L) : reject(new Error("Leaflet failed to load")));
    if (existing) {
      if (window.L) resolve(window.L);
      else existing.addEventListener("load", done);
      return;
    }
    const script = document.createElement("script");
    script.src = LEAFLET_JS;
    script.async = true;
    script.onload = done;
    script.onerror = () => reject(new Error("Leaflet failed to load"));
    document.body.appendChild(script);
  });
}

export function SoftCareTeam({
  active,
  role,
  doctors: _doctors,
  patients,
  error,
  onMessage,
  onBook,
}: {
  active: boolean;
  role: Role;
  doctors: DoctorCard[];
  patients: PatientCard[];
  error: string | null;
  onMessage: (id: string, name: string, initials: string, sub: string) => void;
  onBook: (id: string, name: string, initials: string, sub: string) => void;
}) {
  const [selectedLocId, setSelectedLocId] = useState<string | null>(null);
  const [origin, setOrigin] = useState<Geo | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [rag, setRag] = useState<CareMatchPayload | null>(null);
  const [diseaseQuery, setDiseaseQuery] = useState("");
  const [diseaseOpen, setDiseaseOpen] = useState(false);
  const [pickedDisease, setPickedDisease] = useState<{ slug: string; name: string } | null>(
    ORGAN_CHIPS[0] ? { slug: ORGAN_CHIPS[0].slug, name: ORGAN_CHIPS[0].name } : null
  );
  const [diseaseList, setDiseaseList] = useState(FALLBACK_DISEASES);
  const [matchBusy, setMatchBusy] = useState(false);
  const [geoSettled, setGeoSettled] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [viewMode, setViewMode] = useState<"organ" | "broader">("organ");
  const [coverage, setCoverage] = useState<"nearby" | "india">("nearby");
  const [indiaState, setIndiaState] = useState("Delhi");
  const [organKey, setOrganKey] = useState("liver");
  const [organChips, setOrganChips] = useState(CARE_ORGAN_CHIPS);
  /** Keep the app CalmLoader up until the first Care Team settle (geo + match). */
  const bootLoading = active && role !== "doctor" && !hydrated;
  useTrackedLoading(bootLoading);
  const organChipRow = useMemo(() => {
    // Show every organ system (not only the 5 mockup chips).
    const byKey = new Map(organChips.map((c) => [c.key, c]));
    return CARE_ORGAN_CHIPS.map((c) => byKey.get(c.key) || c);
  }, [organChips]);
  const [intentHit, setIntentHit] = useState<SearchHit | null>(null);
  const [intentSuggestions, setIntentSuggestions] = useState<SearchHit[]>([]);
  const [intentEmpty, setIntentEmpty] = useState<string | null>(null);
  const mapEl = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markersRef = useRef<LeafletMarker[]>([]);
  const youRef = useRef<LeafletMarker | null>(null);
  const zoomPickRef = useRef(false);
  const hospRowRef = useRef<HTMLDivElement | null>(null);
  const [hospScroll, setHospScroll] = useState({ left: false, right: false });

  const searchFocus = useMemo<SearchHit | null>(() => {
    const fromQuery = resolveOrganSearch(diseaseQuery, diseaseList);
    if (fromQuery) {
      return {
        key: fromQuery.key,
        slug: fromQuery.slug,
        name: fromQuery.name,
        label: fromQuery.label,
        specialties: undefined as string[] | undefined,
      };
    }
    if (viewMode === "broader") {
      const q = diseaseQuery.trim().toLowerCase();
      const alias = CARE_SEARCH_ALIASES.find(
        (a) =>
          a.query === q ||
          (q.length >= 4 && a.query.length >= 4 && (q.includes(a.query) || a.query.startsWith(q)))
      );
      if (alias) {
        return {
          key: alias.key,
          slug: alias.slug,
          name: alias.name,
          label: alias.label,
          specialties: alias.specialties,
          understood: `${diseaseQuery.trim()} is usually looked up as ${alias.name} (${alias.key}) care. Navigation help only, not a diagnosis.`,
        };
      }
      return intentHit;
    }
    const chip = ORGAN_CHIPS.find((c) => c.key === organKey) || ORGAN_CHIPS[0];
    return chip
      ? { key: chip.key, slug: chip.slug, name: chip.name, label: chip.label }
      : null;
  }, [diseaseQuery, diseaseList, viewMode, organKey, intentHit]);

  useEffect(() => {
    if (!active || role === "doctor") return;
    if (!navigator.geolocation) {
      setGeoError("This browser cannot share location.");
      setGeoSettled(true);
      return;
    }
    const watch = navigator.geolocation.watchPosition(
      (pos) => {
        setOrigin({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGeoError(null);
        setGeoSettled(true);
      },
      (err) => {
        setGeoError(
          err.code === err.PERMISSION_DENIED
            ? "Allow location to see hospitals and doctors near you."
            : "Could not read your location. Check GPS and try again."
        );
        setGeoSettled(true);
      },
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 12_000 }
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, [active, role]);

  useEffect(() => {
    if (!active || role === "doctor") return;
    fetchDiseases()
      .then((rows) => {
        const slim = rows.map((d) => ({ slug: d.slug, name: d.name.split("(")[0]!.trim() }));
        if (slim.length) setDiseaseList(slim);
      })
      .catch(() => undefined);
  }, [active, role]);

  useEffect(() => {
    if (!active || role === "doctor") return;
    platformApi<{ organs: CareOrganChip[] }>("/care-team/organs")
      .then((d) => {
        if (Array.isArray(d.organs) && d.organs.length) setOrganChips(d.organs);
      })
      .catch(() => undefined);
  }, [active, role]);

  useEffect(() => {
    if (!active || role === "doctor" || viewMode !== "broader") return;
    const q = diseaseQuery.trim();
    if (q.length < 2) {
      setIntentHit(null);
      setIntentSuggestions([]);
      setIntentEmpty(null);
      return;
    }
    const t = window.setTimeout(() => {
      void platformApi<IntentApiPayload>(`/care-team/search-intent?q=${encodeURIComponent(q)}`)
        .then((data) => {
          setIntentSuggestions(
            (data.suggestions || []).map((s) => ({
              key: s.organ,
              slug: s.slug,
              name: s.label,
              label: s.query,
              specialties: s.specialties,
            }))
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
            const local = CARE_SEARCH_ALIASES.some(
              (a) => a.query.length >= 4 && (qn.includes(a.query) || a.query.includes(qn))
            );
            if (!local) {
              setIntentHit(null);
              setIntentEmpty(
                data.emptyReason ||
                  "Could not tell which body part that search refers to. Try naming a region or symptom."
              );
            }
          }
        })
        .catch(() => undefined);
    }, 280);
    return () => window.clearTimeout(t);
  }, [active, role, viewMode, diseaseQuery]);

  const runMatch = useCallback(
    async (opts: {
      slug?: string;
      name?: string;
      labs?: string;
      origin?: Geo | null;
      coverage?: "nearby" | "india";
      state?: string;
      organ?: string;
      specialties?: string[];
    }) => {
      setMatchBusy(true);
      try {
        const q = new URLSearchParams();
        if (opts.slug) q.set("diseaseSlug", opts.slug);
        if (opts.name) q.set("diseaseName", opts.name);
        if (opts.labs) q.set("labs", opts.labs);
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
        setRag(data);
      } catch {
        setRag(null);
      } finally {
        setMatchBusy(false);
      }
    },
    []
  );

  useEffect(() => {
    zoomPickRef.current = false;
    setSelectedLocId(null);
  }, [organKey, coverage, indiaState, viewMode]);

  useEffect(() => {
    if (!active || role === "doctor") return;
    if (viewMode === "organ") {
      const chip = ORGAN_CHIPS.find((c) => c.key === organKey) || ORGAN_CHIPS[0];
      if (!chip) return;
      if (coverage === "nearby" && !origin) {
        // Still waiting on the browser GPS prompt — keep loading, do not flash empty UI.
        if (!geoSettled) {
          setRag(null);
          return;
        }
        setRag({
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
        origin,
        coverage,
        state: coverage === "india" ? indiaState : undefined,
        organ: chip.key,
        specialties: undefined,
      });
      return;
    }
    if (searchFocus?.slug || searchFocus?.name) {
      void runMatch({
        slug: searchFocus.slug,
        name: searchFocus.name,
        organ: searchFocus.key || undefined,
        specialties: searchFocus.specialties,
      });
      return;
    }
    setRag(null);
  }, [
    active,
    role,
    viewMode,
    organKey,
    searchFocus?.slug,
    searchFocus?.name,
    searchFocus?.key,
    searchFocus?.specialties?.join(","),
    runMatch,
    origin?.lat,
    origin?.lng,
    coverage,
    indiaState,
    geoSettled,
    geoError,
  ]);

  useEffect(() => {
    if (!active || role === "doctor" || hydrated) return;
    if (viewMode === "organ" && coverage === "nearby" && !geoSettled) return;
    if (matchBusy) return;
    if (viewMode === "organ") {
      if (rag !== null) setHydrated(true);
      return;
    }
    // Broader view is search-driven — chrome can show once the panel is open.
    setHydrated(true);
  }, [active, role, hydrated, viewMode, coverage, geoSettled, matchBusy, rag]);

  const places = useMemo(() => {
    const key = viewMode === "broader" ? searchFocus?.key || "" : organKey;
    if (viewMode === "broader" && !searchFocus) return [];
    return placesForOrgan(key, rag, origin, viewMode === "broader" ? "india" : coverage);
  }, [viewMode, searchFocus, organKey, rag, origin, coverage]);

  useEffect(() => {
    const el = hospRowRef.current;
    if (!el) {
      setHospScroll({ left: false, right: false });
      return;
    }
    const id = window.requestAnimationFrame(() => {
      setHospScroll({
        left: el.scrollLeft > 8,
        right: el.scrollLeft + el.clientWidth < el.scrollWidth - 8,
      });
    });
    return () => window.cancelAnimationFrame(id);
  }, [places]);

  const selected = useMemo(
    () => places.find((l) => l.id === selectedLocId) || places[0] || null,
    [places, selectedLocId]
  );
  const floraByName = useMemo(() => floraForNamesAz(places.map((p) => p.name)), [places]);

  useEffect(() => {
    if (!active || !mapEl.current) return;
    const center = places[0]
      ? { lat: places[0].lat, lng: places[0].lng }
      : origin;
    if (!center) return;
    let cancelled = false;
    loadLeaflet()
      .then((L) => {
        if (cancelled || !mapEl.current) return;
        if (!mapRef.current) {
          const map = L.map(mapEl.current, { zoomControl: true, attributionControl: true });
          L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 19,
            attribution:
              '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          }).addTo(map);
          map.setView([center.lat, center.lng], places.length ? spreadZoom(places, origin) : viewMode === "broader" ? 12 : 11);
          mapRef.current = map;
          requestAnimationFrame(() => map.invalidateSize());
        }
        const map = mapRef.current;
        if (origin) {
          if (!youRef.current) {
            youRef.current = L.circleMarker([origin.lat, origin.lng], {
              radius: 7,
              color: "#ffffff",
              weight: 2.5,
              fillColor: "#3e563c",
              fillOpacity: 1,
              className: "sw-ct-you-here",
            }).addTo(map);
            youRef.current.bindPopup("You are here");
          } else {
            youRef.current.setLatLng([origin.lat, origin.lng]);
          }
        }

        markersRef.current.forEach((m) => {
          try {
            (m as unknown as { remove: () => void }).remove();
          } catch {
            /* leaflet marker remove */
          }
        });
        markersRef.current = places.map((p, i) => {
          const on = selected?.id === p.id;
          const rank = i + 1;
          const organPins = viewMode !== "broader";
          const dense = places.length > 18;
          const pin = dense ? 20 : 24;
          const icon = L.divIcon({
            className: organPins
              ? `sw-ct-drop-pin${on ? " on" : ""}${dense ? " dense" : ""}`
              : `sw-ct-num-pin${rank === 1 ? " gold" : ""}${on ? " on" : ""}`,
            html: organPins ? '<span class="plus">+</span>' : `<span><i>${rank}</i></span>`,
            iconSize: organPins ? [pin, pin] : [28, 36],
            iconAnchor: organPins ? [pin / 2, pin / 2] : [14, 36],
          });
          const marker = L.marker([p.lat, p.lng], { icon }).addTo(map);
          const spec = `${p.spec || specialtyForOrgan(searchFocus?.key || organKey)}`;
          const maps = p.mapsUrl || googleMapsSearchUrl({ lat: p.lat, lng: p.lng, name: p.name, area: p.area, placeId: p.placeId });
          marker.bindPopup(
            `<strong>${escapeHtml(p.name)}</strong><br/>${escapeHtml(spec)} · ${escapeHtml(p.area)}<br/><a href="${maps}" target="_blank" rel="noopener">Open in Google Maps</a>`
          );
          marker.on("click", () => {
            zoomPickRef.current = true;
            setSelectedLocId(p.id);
            map.setView([p.lat, p.lng], 16);
          });
          return marker;
        });
        if (zoomPickRef.current && selected) {
          map.setView([selected.lat, selected.lng], 16);
        } else if (places[0]) {
          map.setView([places[0].lat, places[0].lng], spreadZoom(places, origin));
        }
      })
      .catch(() => setMapError("Could not load the live map."));
    return () => {
      cancelled = true;
    };
  }, [active, origin, places, selected?.id, viewMode, organKey]);

  useEffect(() => {
    if (!selected || !mapRef.current || !zoomPickRef.current) return;
    mapRef.current.setView([selected.lat, selected.lng], 16);
  }, [selected]);

  useEffect(() => {
    if (!active) return;
    const t = window.setTimeout(() => mapRef.current?.invalidateSize(), 180);
    return () => window.clearTimeout(t);
  }, [active, origin, viewMode, coverage, organKey, places.length]);

  useEffect(() => {
    if (!active) return;
    const onResize = () => mapRef.current?.invalidateSize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [active]);

  useEffect(() => {
    return () => {
      mapRef.current?.remove();
      mapRef.current = null;
      youRef.current = null;
      markersRef.current = [];
    };
  }, []);

  const searchSuggestions = useMemo(() => {
    const q = diseaseQuery.trim().toLowerCase();
    if (!q) return [];
    const aliases = CARE_SEARCH_ALIASES.filter(
      (a) => a.query.includes(q) || a.label.toLowerCase().includes(q) || q.startsWith(a.query)
    ).map((a) => ({
      key: a.key,
      slug: a.slug,
      name: a.name,
      label: a.label,
      specialties: a.specialties,
    }));
    const organs = ORGAN_CHIPS.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        (ORGAN_SEARCH_WORDS[c.key] || []).some((w) => w.startsWith(q) || q.startsWith(w))
    ).map((c) => ({ key: c.key, slug: c.slug, name: c.name, label: c.label, specialties: undefined as string[] | undefined }));
    const diseases = diseaseList
      .filter((d) => d.name.toLowerCase().includes(q) || d.slug.includes(q))
      .filter((d) => !organs.some((o) => o.slug === d.slug))
      .slice(0, 6)
      .map((d) => {
        const chip = ORGAN_CHIPS.find((c) => c.slug === d.slug);
        return { key: chip?.key || "", slug: d.slug, name: d.name, label: d.name, specialties: undefined as string[] | undefined };
      });
    const merged = [...aliases, ...intentSuggestions, ...organs, ...diseases];
    const seen = new Set<string>();
    const unique: SearchHit[] = [];
    for (const row of merged) {
      const id = `${row.slug}|${row.label}`;
      if (seen.has(id)) continue;
      seen.add(id);
      unique.push(row);
    }
    return unique.slice(0, 8);
  }, [diseaseQuery, diseaseList, intentSuggestions]);

  if (role === "doctor") {
    return (
      <div className={`panel${active ? " active" : ""}`}>
        <div className="sw-ct-page">
          <header className="sw-ct-page-head">
            <h1>My Patients</h1>
            <p>Patients you are consulting with</p>
          </header>
          {error && <p className="sw-err">{error}</p>}
          <div className="sw-ct-list-only">
            {patients.map((p) => (
              <div className="sw-ct-row" key={p.id}>
                <div className="sw-ct-av">{p.initials}</div>
                <div className="sw-ct-meta">
                  <strong>{p.name}</strong>
                  <span>{p.condition}</span>
                </div>
                <button
                  type="button"
                  className="sw-ct-btn-msg"
                  onClick={() => onMessage(p.id, p.name, p.initials, p.condition)}
                >
                  Message
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (bootLoading) {
    return (
      <div className={`panel${active ? " active" : ""}`}>
        <div className="sw-ct-page sw-ct-map-page organ sw-ct-booting" aria-busy="true">
          <header className="sw-ct-page-head">
            <div className="sw-mod-title">
              <SoftIconBadge tone="sage" size={40}>
                <IconCareTeam size={20} />
              </SoftIconBadge>
              <div>
                <h1>Care Team</h1>
                <p>Finding hospitals near you…</p>
              </div>
            </div>
          </header>
          <div className="sw-ct-boot-loader">
            <CalmLoader compact label="Finding care near you…" />
          </div>
        </div>
      </div>
    );
  }

  const leadDoctor = selected?.doctors[0] || null;
  const broader = viewMode === "broader";

  const pickOrgan = (chip: (typeof ORGAN_CHIPS)[number]) => {
    setOrganKey(chip.key);
    setPickedDisease({ slug: chip.slug, name: chip.name });
    setDiseaseQuery("");
    setDiseaseOpen(false);
  };

  const submitSearch = () => {
    const hit =
      resolveOrganSearch(diseaseQuery, diseaseList) ||
      searchSuggestions[0] ||
      intentHit ||
      CARE_SEARCH_ALIASES.find((a) => a.query === diseaseQuery.trim().toLowerCase());
    if (!hit) return;
    const extra = hit as Partial<Pick<SearchHit, "specialties" | "understood">>;
    applySearchHit({
      key: hit.key,
      slug: hit.slug,
      name: hit.name,
      label: hit.label,
      specialties: extra.specialties,
      understood: extra.understood,
    });
  };

  const applySearchHit = (hit: SearchHit) => {
    setPickedDisease({ slug: hit.slug, name: hit.name });
    setDiseaseQuery(hit.label || hit.name);
    setIntentHit(hit);
    if (hit.key && ORGAN_CHIPS.some((c) => c.key === hit.key)) setOrganKey(hit.key);
    setDiseaseOpen(false);
  };

  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className={`sw-ct-page sw-ct-map-page ${broader ? "broader" : "organ"}`}>
        <header className="sw-ct-page-head">
          <div className="sw-mod-title">
            <SoftIconBadge tone="sage" size={40}>
              <IconCareTeam size={20} />
            </SoftIconBadge>
            <div>
          <h1>Care Team</h1>
              <p>
                {broader
                  ? "Search an organ or disease to see where that treatment is available."
                  : "Live map of hospitals near you. Analyze a report to rank them by condition."}
              </p>
            </div>
          </div>
          {broader ? (
          <div className="sw-ct-head-actions">
            <button
              type="button"
              className="sw-ct-view-toggle on"
              onClick={() => setViewMode("organ")}
            >
              By organ
            </button>
                  </div>
          ) : null}
        </header>
        {error && <p className="sw-err">{error}</p>}
        {broader && (geoError || mapError) && <p className="sw-err">{geoError || mapError}</p>}

        <div className={`sw-ct-shell${broader ? "" : " sw-ct-shell-chips"}`}>
          {!broader && (
            <div className="sw-ct-chips" role="tablist" aria-label="Organs">
              {organChipRow.map((chip) => {
                const on = organKey === chip.key;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    role="tab"
                    aria-label={chip.label}
                    aria-selected={on}
                    className={`sw-ct-chip${on ? " on" : ""}`}
                    onClick={() => pickOrgan(chip)}
                  >
                    <OrganChipIcon kind={chip.key} size={18} className="sw-ct-chip-icon" />
                    {chip.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className={`sw-ct-map-slot${broader ? "" : " sw-ct-nearby sw-ct-chips-map"}`}>
            <div
              className="sw-ct-map-canvas"
              role="region"
              aria-label="Live map of nearby hospitals"
            >
            <div ref={mapEl} className="sw-ct-leaflet" />
            {!broader && (
              <div className="sw-ct-atlas-cov" role="group" aria-label="Hospital coverage">
                <button
                  type="button"
                  className={coverage === "nearby" ? "on" : ""}
                  onClick={() => setCoverage("nearby")}
                >
                  Nearby
                </button>
                <button
                  type="button"
                  className={coverage === "india" ? "on" : ""}
                  onClick={() => setCoverage("india")}
                >
                  All India
                </button>
                <button
                  type="button"
                  className={broader ? "on" : ""}
                  onClick={() => {
                    setViewMode("broader");
                    const chip = ORGAN_CHIPS.find((c) => c.key === organKey);
                    if (chip && !diseaseQuery.trim()) {
                      setDiseaseQuery(chip.label);
                      setPickedDisease({ slug: chip.slug, name: chip.name });
                    }
                  }}
                >
                  Broader view
                </button>
                {coverage === "india" ? (
                  <select
                    className="sw-ct-state sw-ct-state-atlas"
                    value={indiaState}
                    onChange={(e) => setIndiaState(e.target.value)}
                    aria-label="State"
                  >
                    {STATE_NAMES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
            )}
            {matchBusy && (
              <div className="sw-ct-map-loading" aria-live="polite">
                <CalmLoader
                  compact
                  label={`Finding ${searchFocus?.label || specialtyForOrgan(organKey)} hospitals…`}
                />
              </div>
            )}
            {broader && matchBusy && (
              <div className="sw-ct-map-status">
                Finding {searchFocus?.label || "treatment"} hospitals…
              </div>
            )}

            {broader && (
              <>
                <div className="sw-ct-float-search">
                  <input
                    type="search"
                    autoComplete="off"
                    placeholder="Search organ or disease — heart, liver, kidney…"
                    value={diseaseQuery}
                    onChange={(e) => {
                      setDiseaseQuery(e.target.value);
                      setDiseaseOpen(true);
                    }}
                    onFocus={() => setDiseaseOpen(true)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        submitSearch();
                      }
                    }}
                  />
                  {diseaseOpen && searchSuggestions.length > 0 && (
                    <ul className="sw-ct-disease-dd" role="listbox">
                      {searchSuggestions.map((d) => (
                        <li key={`${d.slug}-${d.label}`}>
                          <button type="button" onClick={() => applySearchHit(d)}>
                            {d.label}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <aside className="sw-ct-float-list">
                  <strong>
                    {searchFocus
                      ? `${searchFocus.label} treatment`
                      : "Where to go"}
                  </strong>
                  {searchFocus && (
                    <p className="sw-ct-float-hint">
                      We understood:{" "}
                      {searchFocus.understood ||
                        intentHit?.understood ||
                        `${specialtyForOrgan(searchFocus.key || organKey)} · ${searchFocus.label}. Navigation help only, not a diagnosis.`}
                    </p>
                  )}
                  {places.map((loc, i) => (
                    <button
                      key={loc.id}
                      type="button"
                      className={`sw-ct-float-row${selected?.id === loc.id ? " on" : ""}`}
                      onClick={() => {
                        zoomPickRef.current = true;
                        setSelectedLocId(loc.id);
                        mapRef.current?.setView([loc.lat, loc.lng], 16);
                      }}
                    >
                      <em>{i + 1}</em>
                      <span>
                        <b>{loc.name}</b>
                        <small>
                          {loc.spec || specialtyForOrgan(searchFocus?.key || organKey)} · {loc.area}
                        </small>
                        {loc.why ? <small className="sw-ct-float-why">{loc.why}</small> : null}
                      </span>
                      <i>{loc.km.toFixed(1)} km</i>
                    </button>
                  ))}
                  {places.length === 0 && !matchBusy && (
                    <p className="sw-ct-float-hint">
                      {diseaseQuery.trim()
                        ? intentEmpty ||
                          rag?.emptyReason ||
                          "Could not tell which body part that search refers to. Try a symptom or organ name."
                        : "Search an organ or disease to see where treatment is available."}
                    </p>
                  )}
                </aside>
              </>
            )}
            {!broader && (
              <div className="sw-ct-map-legend">
                <span>
                  <i className="you" /> You are here
                </span>
                <span>
                  <i className="care" /> Care locations
                </span>
              </div>
            )}
                  </div>
                </div>

          {!broader && (
            <section className="sw-ct-network" aria-label="Hospital matches">
              <div className="sw-ct-hosp-scroller">
              {hospScroll.left && (
                <button
                  type="button"
                  className="sw-ct-hosp-arrow left"
                  aria-label="Previous hospitals"
                  onClick={() => hospRowRef.current?.scrollBy({ left: -264, behavior: "smooth" })}
                >
                  ‹
                </button>
              )}
              {hospScroll.right && (
                <button
                  type="button"
                  className="sw-ct-hosp-arrow right"
                  aria-label="More hospitals"
                  onClick={() => hospRowRef.current?.scrollBy({ left: 264, behavior: "smooth" })}
                >
                  ›
                </button>
              )}
              <div
                ref={hospRowRef}
                className="sw-ct-hosp-row"
                onScroll={() => {
                  const el = hospRowRef.current;
                  if (!el) return;
                  setHospScroll({
                    left: el.scrollLeft > 8,
                    right: el.scrollLeft + el.clientWidth < el.scrollWidth - 8,
                  });
                }}
              >
              {matchBusy && places.length === 0 ? (
                <div className="sw-ct-hosp-loading">
                  <CalmInlineLoader label={`Finding ${specialtyForOrgan(organKey)} hospitals…`} />
                </div>
              ) : null}
              {!matchBusy || places.length > 0
                ? places.map((loc, i) => {
                const spec = loc.spec || specialtyForOrgan(organKey);
                return (
                <article
                  key={loc.id}
                  className={`sw-ct-hosp-card sw-ct-hosp-card-chips${selected?.id === loc.id ? " on" : ""}`}
                  onClick={() => {
                    zoomPickRef.current = true;
                    setSelectedLocId(loc.id);
                    mapRef.current?.setView([loc.lat, loc.lng], 16);
                  }}
                >
                  <CareTeamLeaf hospitalId={loc.id} art={floraByName[loc.name]} />
                  {i === 0 && <span className="sw-ct-top-match">Top match</span>}
                  <div className="sw-ct-hosp-logo sw-ct-hosp-logo-chips">
                    <HospitalGoogleCover loc={loc} />
                  </div>
                  <div className="sw-ct-hosp-body">
                    <h3>{loc.name}</h3>
                    <p className="sw-ct-hosp-spec">{spec}</p>
                    <p className="sw-ct-hosp-km">
                      <span className="sw-ct-pin" aria-hidden />
                      {coverage === "india" || !origin
                        ? loc.area
                        : `${loc.km.toFixed(1)} km away`}
                    </p>
                    <button
                      type="button"
                      className="sw-ct-view-map"
                      onClick={(e) => {
                        e.stopPropagation();
                        zoomPickRef.current = true;
                        setSelectedLocId(loc.id);
                        mapRef.current?.setView([loc.lat, loc.lng], 16);
                        openHospitalMaps(loc);
                      }}
                    >
                      View on map
                    </button>
                  </div>
                </article>
              );
              })
                : null}
              {places.length === 0 && !matchBusy && (
                <p className="sw-ct-map-empty">
                  {!organKey
                    ? "Select an organ system to filter hospitals."
                    : coverage === "nearby" && !origin
                      ? geoError || "Allow location to see hospitals near you."
                      : rag?.emptyReason ||
                        (coverage === "india"
                          ? `No ${specialtyForOrgan(organKey)} hospitals listed in ${indiaState} yet. Try another state.`
                          : `No ${specialtyForOrgan(organKey)} hospitals within ${ORGAN_NEAR_KM} km. Try All India.`)}
                </p>
              )}
              </div>
                </div>
            </section>
            )}
        </div>

        {leadDoctor && (
          <div className="sw-ct-map-actions inline">
            <button
              type="button"
              className="sw-ct-btn-msg"
              onClick={() => onMessage(leadDoctor.id, leadDoctor.name, leadDoctor.initials, leadDoctor.specialty)}
            >
              Message {leadDoctor.name.split(" ")[0]}
            </button>
            <button
              type="button"
              className="sw-ct-btn-book"
              onClick={() => onBook(leadDoctor.id, leadDoctor.name, leadDoctor.initials, leadDoctor.specialty)}
            >
              Book Appointment
            </button>
          </div>
        )}

        <p className="sw-ct-page-foot">Soft Wellness. Nurturing health. Enriching lives.</p>
      </div>
    </div>
  );
}
