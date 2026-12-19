import type { DrinkKind, Mode } from "./types";

export type AiCandidate = {
  id: string;
  name: string;
  group: string;
};

export type AiHistoryEntry = {
  name: string;
  kind: string;
  brand?: string;
  timestamp: number;
};

export type AiRecommendRequest = {
  mode: Mode;
  drinkZone: DrinkKind;
  preference: string;
  localHour: number;
  candidates: AiCandidate[];
  history: AiHistoryEntry[];
};

export type AiRecommendSuccess = {
  ok: true;
  matchedIds: string[];
  reason: string;
  notes: Record<string, string>;
  model: string;
};

export type AiRecommendError = {
  ok: false;
  code: "missing_key" | "bad_request" | "rate_limited" | "upstream_error";
  message: string;
};

export type AiRecommendResponse = AiRecommendSuccess | AiRecommendError;

export type AiPickState = {
  poolKey: string;
  preference: string;
  reason: string;
  ids: string[];
  notes: Record<string, string>;
};
