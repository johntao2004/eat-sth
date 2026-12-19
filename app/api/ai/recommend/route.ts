import { NextResponse } from "next/server";
import {
  createRateLimiter,
  extractJsonObject,
  getClientIp,
  getDeepSeekConfig,
} from "../../../../lib/ai-server";
import type {
  AiCandidate,
  AiHistoryEntry,
  AiRecommendRequest,
  AiRecommendResponse,
} from "../../../../lib/ai-types";

export const runtime = "nodejs";

const MAX_PREFERENCE_LEN = 120;
const MAX_CANDIDATES = 180;
const MAX_HISTORY = 12;
const UPSTREAM_TIMEOUT_MS = 12_000;

const isRateLimited = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 15,
});

function timeSlotLabel(hour: number): string {
  if (hour >= 5 && hour < 10) return "早餐时段";
  if (hour >= 10 && hour < 14) return "午餐时段";
  if (hour >= 14 && hour < 17) return "下午茶时段";
  if (hour >= 17 && hour < 21) return "晚餐时段";
  return "夜宵/深夜时段";
}

function sanitizeCandidates(raw: unknown): AiCandidate[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: AiCandidate[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id.trim().slice(0, 120) : "";
    const name = typeof record.name === "string" ? record.name.trim().slice(0, 40) : "";
    const group = typeof record.group === "string" ? record.group.trim().slice(0, 32) : "";
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    result.push({ id, name, group: group || "其他" });
    if (result.length >= MAX_CANDIDATES) break;
  }
  return result;
}

function sanitizeHistory(raw: unknown): AiHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const result: AiHistoryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const name = typeof record.name === "string" ? record.name.trim().slice(0, 40) : "";
    const kind = typeof record.kind === "string" ? record.kind.trim().slice(0, 24) : "";
    const brand = typeof record.brand === "string" ? record.brand.trim().slice(0, 24) : undefined;
    const timestamp =
      typeof record.timestamp === "number" && Number.isFinite(record.timestamp)
        ? record.timestamp
        : 0;
    if (!name) continue;
    result.push({ name, kind, brand, timestamp });
    if (result.length >= MAX_HISTORY) break;
  }
  return result;
}

export async function POST(request: Request) {
  const { apiKey, baseUrl, model } = getDeepSeekConfig();
  if (!apiKey) {
    return NextResponse.json<AiRecommendResponse>(
      {
        ok: false,
        code: "missing_key",
        message: "尚未配置 DEEPSEEK_API_KEY，已继续使用本地随机",
      },
      { status: 503 },
    );
  }

  if (isRateLimited(getClientIp(request))) {
    return NextResponse.json<AiRecommendResponse>(
      {
        ok: false,
        code: "rate_limited",
        message: "点得太快啦，稍等一分钟再让 AI 挑吧",
      },
      { status: 429 },
    );
  }

  let body: Partial<AiRecommendRequest>;
  try {
    body = (await request.json()) as Partial<AiRecommendRequest>;
  } catch {
    return NextResponse.json<AiRecommendResponse>(
      { ok: false, code: "bad_request", message: "请求格式不正确" },
      { status: 400 },
    );
  }

  const mode = body.mode === "drink" ? "drink" : "food";
  const drinkZone = body.drinkZone === "咖啡" ? "咖啡" : "奶茶";
  const preference =
    typeof body.preference === "string" ? body.preference.trim().slice(0, MAX_PREFERENCE_LEN) : "";
  const localHour =
    typeof body.localHour === "number" && Number.isFinite(body.localHour)
      ? Math.max(0, Math.min(23, Math.floor(body.localHour)))
      : 12;
  const candidates = sanitizeCandidates(body.candidates);
  const history = sanitizeHistory(body.history);

  if (!preference) {
    return NextResponse.json<AiRecommendResponse>(
      { ok: false, code: "bad_request", message: "先告诉我一个偏好或关键词吧" },
      { status: 400 },
    );
  }

  if (candidates.length === 0) {
    return NextResponse.json<AiRecommendResponse>(
      { ok: false, code: "bad_request", message: "当前筛选池里没有可选内容" },
      { status: 400 },
    );
  }

  const validIdSet = new Set(candidates.map((item) => item.id));
  const candidateIndexMap = new Map(candidates.map((item, index) => [String(index + 1), item.id]));
  const compactCandidates = candidates
    .map((item, index) => `${index + 1}|${item.name}|${item.group}`)
    .join("\n");
  const historyText = history.length
    ? history.map((item) => `${item.name}(${item.brand ?? item.kind})`).join("、")
    : "暂无近期记录";

  const domainLabel = mode === "food" ? "菜品" : drinkZone;
  const systemPrompt = [
    "你是「就这个」轻决策选餐小助手，语气温暖、简短、俏皮但不油腻。",
    "任务：根据用户的即时偏好、当前时段、以及最近抽过的记录（尽量避免刚吃/喝过的重复项），从给定候选清单中挑选最合适的一组选项，用于接下来的随机抽选。",
    "硬性规则：",
    "1. 只能从候选清单中选择，绝对不能编造新选项。",
    "2. 候选格式为：序号|名称|分类或品牌。返回时只使用对应的纯数字序号字符串（如 \"12\"）。",
    "3. 挑选 4～12 个最匹配的选项（若候选总数不足 4 个，则全选）。",
    "4. 必须严格输出合法 JSON 对象，不要附加任何 markdown 或解释文字。",
    "JSON 格式：",
    '{"picks":["1","5"],"reason":"一句话总结这批筛选思路(<=26字)","notes":{"1":"给该选项的专属短评(<=26字)","5":"..."}}',
  ].join("\n");

  const userPrompt = [
    `当前类型：${domainLabel}`,
    `当前时段：${timeSlotLabel(localHour)}（约 ${localHour} 点）`,
    `用户偏好：${preference}`,
    `近期记录（尽量防腻避开）：${historyText}`,
    "候选清单（序号|名称|分类/品牌）：",
    compactCandidates,
  ].join("\n");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        response_format: { type: "json_object" },
        temperature: 0.7,
        max_tokens: 600,
      }),
      signal: controller.signal,
    });

    if (!upstream.ok) {
      const errorText = await upstream.text().catch(() => "");
      console.error("[eat-sth/ai] DeepSeek upstream error:", upstream.status, errorText.slice(0, 300));
      return NextResponse.json<AiRecommendResponse>(
        {
          ok: false,
          code: "upstream_error",
          message:
            upstream.status === 401
              ? "DeepSeek API Key 无效，请检查环境变量配置"
              : "AI 暂时没响应过来，已为你保留本地随机",
        },
        { status: 502 },
      );
    }

    const payload = (await upstream.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content ?? "";
    const parsed = extractJsonObject(content);
    if (!parsed) {
      return NextResponse.json<AiRecommendResponse>(
        { ok: false, code: "upstream_error", message: "AI 返回格式异常，已继续使用本地随机" },
        { status: 502 },
      );
    }

    const rawPicks = Array.isArray(parsed.picks) ? parsed.picks : [];
    const matchedIds: string[] = [];
    const matchedSeen = new Set<string>();
    const notes: Record<string, string> = {};
    const rawNotes =
      parsed.notes && typeof parsed.notes === "object" && !Array.isArray(parsed.notes)
        ? (parsed.notes as Record<string, unknown>)
        : {};

    for (const rawPick of rawPicks) {
      const pickKey = String(rawPick).trim();
      const mappedId =
        candidateIndexMap.get(pickKey) ?? (validIdSet.has(pickKey) ? pickKey : undefined);
      if (!mappedId || matchedSeen.has(mappedId)) continue;
      matchedSeen.add(mappedId);
      matchedIds.push(mappedId);

      const noteRaw = rawNotes[pickKey] ?? rawNotes[mappedId];
      if (typeof noteRaw === "string" && noteRaw.trim()) {
        notes[mappedId] = noteRaw.trim().slice(0, 48);
      }
      if (matchedIds.length >= 12) break;
    }

    if (matchedIds.length === 0) {
      return NextResponse.json<AiRecommendResponse>(
        { ok: false, code: "upstream_error", message: "没有挑出合适选项，换个说法试试吧" },
        { status: 502 },
      );
    }

    const reason =
      typeof parsed.reason === "string" && parsed.reason.trim()
        ? parsed.reason.trim().slice(0, 42)
        : `按「${preference.slice(0, 12)}」帮你精选了 ${matchedIds.length} 个`;

    return NextResponse.json<AiRecommendResponse>({
      ok: true,
      matchedIds,
      reason,
      notes,
      model,
    });
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    return NextResponse.json<AiRecommendResponse>(
      {
        ok: false,
        code: "upstream_error",
        message: aborted ? "AI 响应超时，已为你保留本地随机" : "AI 服务连接失败，已继续使用本地随机",
      },
      { status: 504 },
    );
  } finally {
    clearTimeout(timeout);
  }
}
