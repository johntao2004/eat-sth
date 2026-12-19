import type { AiCandidate, AiHistoryEntry, AiRecommendRequest, AiRecommendResponse } from "./ai-types";
import { optionIdentity } from "./option-helpers";
import type { DrinkKind, HistoryItem, Mode, Option } from "./types";

export const MAX_AI_PREFERENCE_LENGTH = 120;
export const MAX_AI_CANDIDATES = 160;
const MAX_AI_HISTORY = 10;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export const AI_QUICK_CHIPS: Record<"food" | DrinkKind, string[]> = {
  food: ["清淡暖胃", "重口解压", "高蛋白", "快手省事", "一个人吃", "夜宵解馋"],
  奶茶: ["清爽解腻", "果茶果香", "少甜不腻", "浓郁奶茶", "低咖啡因", "热饮暖手"],
  咖啡: ["提神醒脑", "不酸顺口", "清爽冰饮", "低负担", "偏甜一点", "奶香浓郁"],
};

function preferenceTokens(preference: string): string[] {
  const cleaned = preference.trim().toLocaleLowerCase("zh-CN");
  if (!cleaned) return [];
  const rawParts = cleaned
    .split(/[\s,，。；;、/]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const tokens = new Set<string>();
  rawParts.forEach((part) => {
    tokens.add(part);
    if (part.length >= 2) {
      for (let index = 0; index <= part.length - 2; index += 1) {
        tokens.add(part.slice(index, index + 2));
      }
    }
  });
  return Array.from(tokens).slice(0, 24);
}

function toCandidate(option: Option): AiCandidate {
  return {
    id: optionIdentity(option),
    name: option.name,
    group: option.brand ?? option.tags[0] ?? "其他",
  };
}

export function selectAiCandidates(pool: Option[], preference: string, limit = MAX_AI_CANDIDATES): AiCandidate[] {
  if (pool.length <= limit) return pool.map(toCandidate);

  const tokens = preferenceTokens(preference);
  const picked = new Map<string, Option>();

  if (tokens.length > 0) {
    const scored = pool
      .map((option) => {
        const haystack = `${option.name} ${option.brand ?? ""} ${option.tags.join(" ")}`.toLocaleLowerCase("zh-CN");
        const score = tokens.reduce((sum, token) => sum + (haystack.includes(token) ? token.length : 0), 0);
        return { option, score };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score);

    for (const { option } of scored) {
      if (picked.size >= Math.floor(limit * 0.55)) break;
      picked.set(optionIdentity(option), option);
    }
  }

  // Round-robin remaining budget across groups so every category/brand is represented.
  const buckets = new Map<string, Option[]>();
  pool.forEach((option) => {
    const id = optionIdentity(option);
    if (picked.has(id)) return;
    const group = option.brand ?? option.tags[0] ?? "其他";
    const list = buckets.get(group);
    if (list) list.push(option);
    else buckets.set(group, [option]);
  });

  const bucketLists = Array.from(buckets.values());
  // Shuffle within each bucket slightly so repeated queries explore more of the pool.
  bucketLists.forEach((list) => {
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
  });

  let cursor = 0;
  let added = true;
  while (picked.size < limit && added) {
    added = false;
    for (const list of bucketLists) {
      if (picked.size >= limit) break;
      const option = list[cursor];
      if (!option) continue;
      picked.set(optionIdentity(option), option);
      added = true;
    }
    cursor += 1;
  }

  return Array.from(picked.values()).map(toCandidate);
}

export function selectAiHistory(history: HistoryItem[], now = Date.now()): AiHistoryEntry[] {
  return history
    .filter((item) => !item.timestamp || now - item.timestamp <= SEVEN_DAYS_MS)
    .slice(0, MAX_AI_HISTORY)
    .map((item) => ({
      name: item.name,
      kind: item.kind,
      brand: item.brand,
      timestamp: item.timestamp,
    }));
}

export async function requestAiRecommend(params: {
  mode: Mode;
  drinkZone: DrinkKind;
  preference: string;
  pool: Option[];
  history: HistoryItem[];
  signal?: AbortSignal;
}): Promise<AiRecommendResponse> {
  const payload: AiRecommendRequest = {
    mode: params.mode,
    drinkZone: params.drinkZone,
    preference: params.preference.trim().slice(0, MAX_AI_PREFERENCE_LENGTH),
    localHour: new Date().getHours(),
    candidates: selectAiCandidates(params.pool, params.preference),
    history: selectAiHistory(params.history),
  };

  const response = await fetch("/api/ai/recommend", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: params.signal,
  });

  const data = (await response.json().catch(() => null)) as AiRecommendResponse | null;
  if (data && typeof data.ok === "boolean") return data;

  return {
    ok: false,
    code: "upstream_error",
    message: "AI 服务暂时不可用，已继续使用本地随机",
  };
}
