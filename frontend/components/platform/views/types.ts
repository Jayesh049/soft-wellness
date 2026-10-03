/** Shared shapes for the Doctors & Patients sections (moved out of PlatformApp). */
import type { ConsultMessage } from "../platform-api";

export type NotifRow = {
  id: string;
  type: string;
  title: string;
  body?: string | null;
  link?: string | null;
  read: boolean;
  createdAt: string;
};

export type DashStats = {
  consultations: number;
  activeConsultations: number;
  posts: number;
  replies: number;
  tipsReceivedTotal: number;
  tipsReceivedCount: number;
  tipsGivenTotal: number;
  tipsGivenCount: number;
  rating: number | null;
  ratingCount: number;
};

/** GET /earnings: the first four count real payments only; test payments (no money moved) are counted apart. */
export type EarningsAgg = { total: number; thisMonth: number; count: number; avg: number; testCount: number; testTotal: number };

/* render-model for consultation messages (demo or live) */
export type RenderMsg = { id?: string; mine: boolean; text: string; time: string; avatar?: "doc" | "pat"; avatarText?: string };

export type ConsultStatus = "REQUESTED" | "ACTIVE" | "REJECTED" | "CLOSED";

export type ConsultParticipant = {
  id: string;
  name: string;
  role?: string;
  doctor?: { specialty?: string | null; hospital?: string | null; experience?: number | null } | null;
  patient?: {
    age?: number | null;
    bloodGroup?: string | null;
    conditions?: string[] | null;
    allergies?: string[] | null;
  } | null;
};

export type ConsultApiRow = {
  id: string;
  status: ConsultStatus;
  requestedById?: string | null;
  notes?: string | null;
  startedAt?: string | null;
  closedAt?: string | null;
  messages?: ConsultMessage[];
  user1?: ConsultParticipant | null;
  user2?: ConsultParticipant | null;
};

export type ConsultDetail = { lbl: string; val: string };

export type ConsultState = {
  id: string | null;
  name: string;
  sub: string;
  cardTitle: string;
  avatar: string;
  status: string;
  consultStatus: ConsultStatus | null;
  requestedById: string | null;
  /** The other person in this consultation (the doctor, for a patient); a tip goes to them. */
  otherId: string | null;
  details: ConsultDetail[];
  notes: string;
  messages: RenderMsg[];
};

