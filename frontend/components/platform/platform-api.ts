/**
 * Thin client for the /api/platform backend, mirroring the fetch helper that
 * the legacy public/platform/platform-bridge.js used (Bearer token from
 * localStorage, JSON body, error surfaced from the `error` field).
 */
import { getPlatformToken } from "../../lib/platform-client";

const API_PREFIX = "/api/platform";

export async function platformApi<T = unknown>(
  path: string,
  opts: RequestInit = {}
): Promise<T> {
  const token = getPlatformToken() || "";
  const hasBody = opts.body != null;
  const headers: Record<string, string> = {
    ...(hasBody ? { "Content-Type": "application/json" } : {}),
    ...((opts.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_PREFIX}${path}`, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      (data as { error?: string }).error || res.statusText || "Request failed"
    );
  }
  return data as T;
}

export type Role = "doctor" | "patient";

export type PlatformUser = {
  id: string;
  name: string;
  email: string;
  initials: string;
  role: Role;
  /** ISO timestamp — used for "Member since" */
  createdAt?: string;
};

export function mapUser(u: {
  id: string;
  name: string;
  email?: string;
  role?: string;
  initials?: string;
  createdAt?: string;
}): PlatformUser {
  return {
    id: u.id,
    name: u.name,
    email: u.email ?? "",
    initials:
      u.initials ||
      authorInitials(u.name),
    role: ((u.role || "PATIENT").toLowerCase() as Role) || "patient",
    createdAt: u.createdAt,
  };
}

export function authorInitials(name?: string): string {
  return (name || "P")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export type DoctorReply = {
  id: string;
  doctorId: string;
  doctor: string;
  specialty: string;
  initials: string;
  text: string;
  time: string;
};

export type PostComment = {
  id: string;
  authorId: string;
  author: string;
  role: string;
  initials: string;
  text: string;
  time: string;
};

export type BoardPost = {
  id: string;
  title: string;
  body: string;
  tags: string[];
  views: number;
  likes: number;
  likedByMe: boolean;
  replies: number;
  time: string;
  author: string;
  doctorReplies: DoctorReply[];
  comments: PostComment[];
};

export type DoctorCard = {
  id: string;
  name: string;
  initials: string;
  specialty: string;
  hospital: string;
  rating: string | number;
  consults: string | number;
  status?: string;
  verified?: boolean;
};

export type PatientCard = {
  id: string;
  name: string;
  initials: string;
  condition: string;
};

export type ConsultMessage = {
  id: string;
  senderId: string;
  body: string;
  sentAt: string;
};

export type ProfileData = {
  name?: string;
  age?: number | null;
  bloodGroup?: string;
  city?: string;
  languages?: string;
  medications?: string;
  conditions?: string[];
  allergies?: string[];
  // Soft Wellness patient fields
  gender?: string;
  /** ISO yyyy-mm-dd */
  dob?: string;
  phone?: string;
  maritalStatus?: string;
  occupation?: string;
  heightCm?: number | null;
  weightKg?: number | null;
  sleepHours?: string;
  energyLevel?: string;
  diet?: string;
  exercise?: string;
  waterIntake?: string;
  smoking?: string;
  alcohol?: string;
  /** one goal per line */
  goals?: string;
  notes?: string;
  about?: string;
  // doctor professional fields
  specialty?: string;
  regNo?: string;
  hospital?: string;
  experience?: number;
  bio?: string;
  fee?: number;
};

export type ProfileStats = {
  posts?: number;
  consultations?: number;
  tipsGivenCount?: number;
};

export type ReceivedTip = { patient: string; type: string; amount: string };

export type BillingInvoice = {
  id: string;
  shortId: string;
  type: string;
  description: string;
  amount: number;
  currency: string;
  status: string;
  date: string;
};

export const POST_TAGS = [
  "Liver",
  "Diabetes",
  "Heart",
  "Kidney",
  "Fatigue",
  "Pain",
  "Blood work",
  "Urgent",
];
