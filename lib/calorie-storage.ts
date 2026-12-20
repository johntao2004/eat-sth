import type { CalorieAnalysis, CalorieFoodItem } from "./calorie-types";

export type CalorieHistoryRecord = {
  id: string;
  timestamp: number;
  note?: string;
  analysis: CalorieAnalysis;
};

export const CALORIE_HISTORY_KEY = "pick-one-calorie-history-v1";
export const MAX_CALORIE_HISTORY = 365;
export const EMPTY_CALORIE_HISTORY: CalorieHistoryRecord[] = [];

type Listener = () => void;

const listeners = new Set<Listener>();
let cachedRaw: string | null | undefined;
let cachedValue: CalorieHistoryRecord[] = EMPTY_CALORIE_HISTORY;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value);
}

function normalizeFoodItem(raw: unknown): CalorieFoodItem | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.name !== "string" || !raw.name.trim()) return null;
  const calories = toNumber(raw.calories);
  const protein = toNumber(raw.protein);
  const carbs = toNumber(raw.carbs);
  const fat = toNumber(raw.fat);
  if (calories === null || protein === null || carbs === null || fat === null) return null;
  return {
    name: raw.name.trim(),
    portion: typeof raw.portion === "string" && raw.portion.trim() ? raw.portion.trim() : "常规份",
    calories,
    protein,
    carbs,
    fat,
  };
}

function normalizeAnalysis(raw: unknown): CalorieAnalysis | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.title !== "string" || !raw.title.trim()) return null;
  const totalCalories = toNumber(raw.totalCalories);
  const protein = toNumber(raw.protein);
  const carbs = toNumber(raw.carbs);
  const fat = toNumber(raw.fat);
  if (totalCalories === null || protein === null || carbs === null || fat === null) return null;
  const healthLevel =
    raw.healthLevel === "light" || raw.healthLevel === "balanced" || raw.healthLevel === "indulgent"
      ? raw.healthLevel
      : "balanced";
  const items = Array.isArray(raw.items)
    ? raw.items.map(normalizeFoodItem).filter((item): item is CalorieFoodItem => Boolean(item))
    : [];
  return {
    title: raw.title.trim(),
    totalCalories,
    protein,
    carbs,
    fat,
    healthLevel,
    summary: typeof raw.summary === "string" ? raw.summary.trim() : "",
    tip: typeof raw.tip === "string" ? raw.tip.trim() : "",
    items,
  };
}

function normalizeRecord(raw: unknown): CalorieHistoryRecord | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== "string" || !raw.id.trim()) return null;
  if (typeof raw.timestamp !== "number" || !Number.isFinite(raw.timestamp)) return null;
  const analysis = normalizeAnalysis(raw.analysis);
  if (!analysis) return null;
  return {
    id: raw.id,
    timestamp: raw.timestamp,
    note: typeof raw.note === "string" && raw.note.trim() ? raw.note.trim() : undefined,
    analysis,
  };
}

function parseHistory(raw: string | null): CalorieHistoryRecord[] {
  if (!raw) return EMPTY_CALORIE_HISTORY;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY_CALORIE_HISTORY;
    return parsed
      .map(normalizeRecord)
      .filter((record): record is CalorieHistoryRecord => Boolean(record))
      .slice(0, MAX_CALORIE_HISTORY);
  } catch {
    return EMPTY_CALORIE_HISTORY;
  }
}

function notify(): void {
  listeners.forEach((listener) => listener());
}

function persist(records: CalorieHistoryRecord[]): boolean {
  const next = records.slice(0, MAX_CALORIE_HISTORY);
  try {
    const serialized = JSON.stringify(next);
    window.localStorage.setItem(CALORIE_HISTORY_KEY, serialized);
    cachedRaw = serialized;
    cachedValue = next;
    notify();
    return true;
  } catch {
    cachedValue = next;
    notify();
    return false;
  }
}

export function loadCalorieHistory(): CalorieHistoryRecord[] {
  if (typeof window === "undefined") return EMPTY_CALORIE_HISTORY;
  try {
    const raw = window.localStorage.getItem(CALORIE_HISTORY_KEY);
    if (raw === cachedRaw) return cachedValue;
    cachedRaw = raw;
    cachedValue = parseHistory(raw);
    return cachedValue;
  } catch {
    return cachedValue;
  }
}

export function saveCalorieRecord(analysis: CalorieAnalysis, note?: string): CalorieHistoryRecord {
  const cleanNote = note?.trim() ? note.trim() : undefined;
  const record: CalorieHistoryRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: Date.now(),
    note: cleanNote,
    analysis,
  };
  const current = loadCalorieHistory();
  persist([record, ...current]);
  return record;
}

export function removeCalorieRecord(id: string): void {
  const current = loadCalorieHistory();
  persist(current.filter((item) => item.id !== id));
}

export function clearCalorieHistory(): void {
  persist([]);
}

export function subscribeCalorieHistory(listener: Listener): () => void {
  listeners.add(listener);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === CALORIE_HISTORY_KEY || event.key === null) {
      cachedRaw = undefined;
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

export function getTodayCalorieTotal(records: CalorieHistoryRecord[]): number {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return records
    .filter((record) => record.timestamp >= startOfDay)
    .reduce((sum, record) => sum + record.analysis.totalCalories, 0);
}
