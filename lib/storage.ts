import { isRecord, normalizeBuiltinEdit, normalizeCustomOption, normalizeHistoryItem } from "./option-helpers";
import type { AddOptionResult, BuiltinEdit, HistoryItem, Option, OptionSettings } from "./types";

export const OPTION_SETTINGS_KEY = "pick-one-option-settings-v1";
export const HISTORY_KEY = "pick-one-history";
export const MAX_HISTORY_ITEMS = 100;

export const EMPTY_OPTION_SETTINGS: OptionSettings = {
  custom: [],
  removed: [],
  edits: [],
};

export const EMPTY_HISTORY: HistoryItem[] = [];

type Listener = () => void;

const settingsListeners = new Set<Listener>();
const historyListeners = new Set<Listener>();

let cachedSettingsRaw: string | null | undefined;
let cachedSettingsValue: OptionSettings = EMPTY_OPTION_SETTINGS;

let cachedHistoryRaw: string | null | undefined;
let cachedHistoryValue: HistoryItem[] = EMPTY_HISTORY;

function warnInDev(context: string, error: unknown): void {
  if (process.env.NODE_ENV !== "production") {
    console.warn(`[eat-sth/storage] ${context}`, error);
  }
}

function notify(listeners: Set<Listener>): void {
  listeners.forEach((listener) => listener());
}

function parseOptionSettings(raw: string | null): OptionSettings {
  if (!raw) return EMPTY_OPTION_SETTINGS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return EMPTY_OPTION_SETTINGS;

    const custom = Array.isArray(parsed.custom)
      ? parsed.custom
          .map((item, index) => normalizeCustomOption(item, index))
          .filter((option): option is Option => Boolean(option))
      : [];
    const removed = Array.isArray(parsed.removed)
      ? parsed.removed.filter((key): key is string => typeof key === "string")
      : [];
    const edits = Array.isArray(parsed.edits)
      ? parsed.edits
          .map((item) => normalizeBuiltinEdit(item))
          .filter((edit): edit is BuiltinEdit => Boolean(edit))
      : [];

    return { custom, removed, edits };
  } catch (error) {
    warnInDev("Failed to parse option settings", error);
    return EMPTY_OPTION_SETTINGS;
  }
}

function parseHistory(raw: string | null): HistoryItem[] {
  if (!raw) return EMPTY_HISTORY;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY_HISTORY;
    return parsed
      .map((item) => normalizeHistoryItem(item))
      .filter((item): item is HistoryItem => Boolean(item));
  } catch (error) {
    warnInDev("Failed to parse history", error);
    return EMPTY_HISTORY;
  }
}

export function loadOptionSettings(): OptionSettings {
  if (typeof window === "undefined") return EMPTY_OPTION_SETTINGS;
  try {
    const raw = window.localStorage.getItem(OPTION_SETTINGS_KEY);
    if (raw === cachedSettingsRaw) return cachedSettingsValue;
    cachedSettingsRaw = raw;
    cachedSettingsValue = parseOptionSettings(raw);
    return cachedSettingsValue;
  } catch (error) {
    warnInDev("Failed to read option settings", error);
    return cachedSettingsValue;
  }
}

export function persistOptionSettings(custom: Option[], removed: string[], edits: BuiltinEdit[]): AddOptionResult {
  try {
    const nextValue: OptionSettings = { custom, removed, edits };
    const serialized = JSON.stringify(nextValue);
    window.localStorage.setItem(OPTION_SETTINGS_KEY, serialized);
    cachedSettingsRaw = serialized;
    cachedSettingsValue = nextValue;
    notify(settingsListeners);
    return { ok: true, message: "" };
  } catch (error) {
    warnInDev("Failed to persist option settings", error);
    return { ok: false, message: "当前设备无法继续保存，请删除一些自定义内容后再试" };
  }
}

export function subscribeOptionSettings(listener: Listener): () => void {
  settingsListeners.add(listener);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === OPTION_SETTINGS_KEY || event.key === null) {
      cachedSettingsRaw = undefined;
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    settingsListeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

export function loadHistory(): HistoryItem[] {
  if (typeof window === "undefined") return EMPTY_HISTORY;
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (raw === cachedHistoryRaw) return cachedHistoryValue;
    cachedHistoryRaw = raw;
    cachedHistoryValue = parseHistory(raw);
    return cachedHistoryValue;
  } catch (error) {
    warnInDev("Failed to read history", error);
    return cachedHistoryValue;
  }
}

export function saveHistory(items: HistoryItem[]): boolean {
  const next = items.slice(0, MAX_HISTORY_ITEMS);
  try {
    const serialized = JSON.stringify(next);
    window.localStorage.setItem(HISTORY_KEY, serialized);
    cachedHistoryRaw = serialized;
    cachedHistoryValue = next;
    notify(historyListeners);
    return true;
  } catch (error) {
    warnInDev("Failed to save history", error);
    cachedHistoryValue = next;
    notify(historyListeners);
    return false;
  }
}

export function subscribeHistory(listener: Listener): () => void {
  historyListeners.add(listener);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === HISTORY_KEY || event.key === null) {
      cachedHistoryRaw = undefined;
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    historyListeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}
