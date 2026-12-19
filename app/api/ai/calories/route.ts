import { NextResponse } from "next/server";
import {
  createRateLimiter,
  extractJsonObject,
  getClientIp,
  getDeepSeekConfig,
} from "../../../../lib/ai-server";
import type {
  CalorieAnalysis,
  CalorieAnalyzeRequest,
  CalorieAnalyzeResponse,
  CalorieFoodItem,
} from "../../../../lib/calorie-types";

export const runtime = "nodejs";

const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_NOTE_LEN = 120;
const MAX_ITEMS = 10;
const UPSTREAM_TIMEOUT_MS = 25_000;

const isRateLimited = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 10,
});

const UNSUPPORTED_VISION_PATTERN =
  /image_url|vision|multimodal|does not support image|unsupported.*image|unknown variant [`'"]?image_url/i;

const RESPONSE_FORMAT_ERROR_PATTERN = /response_format|json_object/i;

function validateImageDataUrl(
  raw: unknown,
): { ok: true; dataUrl: string } | { ok: false; message: string } {
  if (typeof raw !== "string") {
    return { ok: false, message: "请先上传一张食物照片" };
  }
  const trimmed = raw.trim();
  const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(trimmed);
  if (!match) {
    return { ok: false, message: "仅支持 JPG、PNG 或 WebP 格式的照片" };
  }
  const mimeSubtype = match[1].toLowerCase() === "jpg" ? "jpeg" : match[1].toLowerCase();
  const base64 = match[2].replace(/\s+/g, "");
  if (!base64 || base64.length % 4 === 1 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    return { ok: false, message: "图片数据格式无效，请重新选择照片" };
  }
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const byteLength = Math.floor((base64.length * 3) / 4) - padding;
  if (byteLength <= 0) {
    return { ok: false, message: "图片内容为空，请重新选择照片" };
  }
  if (byteLength > MAX_IMAGE_BYTES) {
    return { ok: false, message: "图片不能超过 6MB，请压缩后再试" };
  }
  return { ok: true, dataUrl: `data:image/${mimeSubtype};base64,${base64}` };
}

function clampInt(value: unknown, min: number, max: number): number | null {
  const numeric = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(numeric)) return null;
  return Math.max(min, Math.min(max, Math.round(numeric)));
}

function sanitizeItems(raw: unknown): CalorieFoodItem[] {
  if (!Array.isArray(raw)) return [];
  const items: CalorieFoodItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const name = typeof record.name === "string" ? record.name.trim().slice(0, 24) : "";
    if (!name) continue;
    const portion =
      typeof record.portion === "string" && record.portion.trim()
        ? record.portion.trim().slice(0, 24)
        : "1份";
    const calories = clampInt(record.calories, 0, 5000) ?? 0;
    const protein = clampInt(record.protein, 0, 400) ?? 0;
    const carbs = clampInt(record.carbs, 0, 600) ?? 0;
    const fat = clampInt(record.fat, 0, 400) ?? 0;
    items.push({ name, portion, calories, protein, carbs, fat });
    if (items.length >= MAX_ITEMS) break;
  }
  return items;
}

function resolveHealthLevel(
  raw: unknown,
  totalCalories: number,
): CalorieAnalysis["healthLevel"] {
  if (raw === "light" || raw === "balanced" || raw === "indulgent") {
    return raw;
  }
  if (totalCalories <= 450) return "light";
  if (totalCalories >= 800) return "indulgent";
  return "balanced";
}

function sanitizeAnalysis(
  parsed: Record<string, unknown>,
): { ok: true; analysis: CalorieAnalysis } | { ok: false; code: "bad_request" | "upstream_error"; message: string } {
  if (parsed.isFood === false) {
    const reason =
      typeof parsed.reason === "string" && parsed.reason.trim()
        ? parsed.reason.trim().slice(0, 64)
        : "这张照片里好像没有识别到食物或饮品，换张美食照试试吧";
    return { ok: false, code: "bad_request", message: reason };
  }

  const items = sanitizeItems(parsed.items);
  const sumCalories = items.reduce((sum, item) => sum + item.calories, 0);
  const sumProtein = items.reduce((sum, item) => sum + item.protein, 0);
  const sumCarbs = items.reduce((sum, item) => sum + item.carbs, 0);
  const sumFat = items.reduce((sum, item) => sum + item.fat, 0);

  const rawTotalCalories = clampInt(parsed.totalCalories, 0, 8000);
  const totalCalories =
    rawTotalCalories !== null && rawTotalCalories > 0 ? rawTotalCalories : sumCalories;

  if (totalCalories <= 0 && items.length === 0) {
    return {
      ok: false,
      code: "bad_request",
      message: "没有从照片中识别出明确的食物热量，换张更清晰的食物照片试试吧",
    };
  }

  const protein = clampInt(parsed.protein, 0, 500) ?? sumProtein;
  const carbs = clampInt(parsed.carbs, 0, 800) ?? sumCarbs;
  const fat = clampInt(parsed.fat, 0, 500) ?? sumFat;

  const title =
    typeof parsed.title === "string" && parsed.title.trim()
      ? parsed.title.trim().slice(0, 24)
      : items[0]?.name || "今日餐食";

  const finalItems =
    items.length > 0
      ? items
      : [
          {
            name: title,
            portion: "1份",
            calories: totalCalories,
            protein,
            carbs,
            fat,
          },
        ];

  const summary =
    typeof parsed.summary === "string" && parsed.summary.trim()
      ? parsed.summary.trim().slice(0, 80)
      : "热量估算仅供参考，实际数值会随烹饪用油与份量有所浮动。";

  const tip =
    typeof parsed.tip === "string" && parsed.tip.trim()
      ? parsed.tip.trim().slice(0, 80)
      : "搭配适量蔬菜和白开水，这顿会更均衡顺口。";

  return {
    ok: true,
    analysis: {
      title,
      totalCalories: Math.max(1, totalCalories),
      protein,
      carbs,
      fat,
      healthLevel: resolveHealthLevel(parsed.healthLevel, totalCalories),
      summary,
      tip,
      items: finalItems,
    },
  };
}

async function requestVisionCompletion(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  userText: string;
  imageDataUrl: string;
  useJsonFormat: boolean;
  signal: AbortSignal;
}): Promise<Response> {
  const payload: Record<string, unknown> = {
    model: params.model,
    messages: [
      { role: "system", content: params.systemPrompt },
      {
        role: "user",
        content: [
          { type: "text", text: params.userText },
          { type: "image_url", image_url: { url: params.imageDataUrl } },
        ],
      },
    ],
    temperature: 0.3,
    max_tokens: 900,
  };

  if (params.useJsonFormat) {
    payload.response_format = { type: "json_object" };
  }

  return fetch(`${params.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.apiKey}`,
    },
    body: JSON.stringify(payload),
    signal: params.signal,
  });
}

export async function POST(request: Request) {
  const { apiKey, baseUrl, model } = getDeepSeekConfig();
  if (!apiKey) {
    return NextResponse.json<CalorieAnalyzeResponse>(
      {
        ok: false,
        code: "missing_key",
        message: "尚未配置 DEEPSEEK_API_KEY，暂时无法使用 AI 识图估算热量",
      },
      { status: 503 },
    );
  }

  if (isRateLimited(getClientIp(request))) {
    return NextResponse.json<CalorieAnalyzeResponse>(
      {
        ok: false,
        code: "rate_limited",
        message: "识别太频繁啦，稍等一分钟再拍吧",
      },
      { status: 429 },
    );
  }

  let body: Partial<CalorieAnalyzeRequest>;
  try {
    body = (await request.json()) as Partial<CalorieAnalyzeRequest>;
  } catch {
    return NextResponse.json<CalorieAnalyzeResponse>(
      { ok: false, code: "bad_request", message: "请求格式不正确" },
      { status: 400 },
    );
  }

  const imageCheck = validateImageDataUrl(body.imageDataUrl);
  if (!imageCheck.ok) {
    return NextResponse.json<CalorieAnalyzeResponse>(
      { ok: false, code: "bad_request", message: imageCheck.message },
      { status: 400 },
    );
  }

  const note =
    typeof body.note === "string" ? body.note.trim().slice(0, MAX_NOTE_LEN) : "";

  const systemPrompt = [
    "你是「就这个」食物热量估算小助手，语气温暖、简明、实用。",
    "任务：根据用户上传的食物或饮品照片，结合补充说明（如有），估算整份餐食的热量与三大营养素。",
    "规则：",
    "1. 先判断照片中是否包含清晰可识别的食物或饮品。如果完全不是食物/饮品（例如风景、人物自拍、纯文字截图、文档、空桌面），返回：{\"isFood\":false,\"reason\":\"简短说明未识别到食物\"}。",
    "2. 如果是食物或饮品，拆分 1～8 个可见组成部分，按常见中餐/饮品份量给出尽量贴近真实的整数估算值（calories 单位 kcal，protein/carbs/fat 单位 g）。",
    "3. healthLevel 仅允许三个值：\"light\"（轻盈低负担，通常 <=450 kcal 或高纤低油）、\"balanced\"（营养较均衡）、\"indulgent\"（放纵高热量/高油高糖，通常 >=800 kcal 或油炸甜品）。",
    "4. 必须严格输出合法 JSON 对象，不要包含任何 markdown 代码块或额外解释。",
    "JSON 格式：",
    '{"isFood":true,"title":"餐食简短名称(<=18字)","totalCalories":620,"protein":26,"carbs":68,"fat":24,"healthLevel":"balanced","summary":"一句话点评这顿饭的营养特点(<=40字)","tip":"一条实用温和的饮食搭配建议(<=40字)","items":[{"name":"菜品或食材名(<=16字)","portion":"约1碗(200g)","calories":260,"protein":5,"carbs":56,"fat":1}]}',
  ].join("\n");

  const userText = note
    ? `请识别这张照片里的食物并估算热量与三大营养素。用户补充说明：${note}`
    : "请识别这张照片里的食物并估算热量与三大营养素。";

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    let upstream = await requestVisionCompletion({
      baseUrl,
      apiKey,
      model,
      systemPrompt,
      userText,
      imageDataUrl: imageCheck.dataUrl,
      useJsonFormat: true,
      signal: controller.signal,
    });

    if (!upstream.ok) {
      let errorText = await upstream.text().catch(() => "");
      if (
        (upstream.status === 400 || upstream.status === 422) &&
        RESPONSE_FORMAT_ERROR_PATTERN.test(errorText) &&
        !UNSUPPORTED_VISION_PATTERN.test(errorText)
      ) {
        upstream = await requestVisionCompletion({
          baseUrl,
          apiKey,
          model,
          systemPrompt,
          userText,
          imageDataUrl: imageCheck.dataUrl,
          useJsonFormat: false,
          signal: controller.signal,
        });
        if (!upstream.ok) {
          errorText = await upstream.text().catch(() => "");
        }
      }

      if (!upstream.ok) {
        console.error("[eat-sth/calories] upstream error:", upstream.status, errorText.slice(0, 300));
        if (
          (upstream.status === 400 || upstream.status === 404 || upstream.status === 422) &&
          UNSUPPORTED_VISION_PATTERN.test(errorText)
        ) {
          return NextResponse.json<CalorieAnalyzeResponse>(
            {
              ok: false,
              code: "unsupported_vision",
              message: "当前配置的 AI 模型暂不支持图片识别，请检查视觉模型配置",
            },
            { status: 422 },
          );
        }
        return NextResponse.json<CalorieAnalyzeResponse>(
          {
            ok: false,
            code: "upstream_error",
            message:
              upstream.status === 401
                ? "AI API Key 无效，请检查环境变量配置"
                : "AI 识图暂时没响应过来，请稍后再试",
          },
          { status: 502 },
        );
      }
    }

    const payload = (await upstream.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content ?? "";
    const parsed = extractJsonObject(content);
    if (!parsed) {
      return NextResponse.json<CalorieAnalyzeResponse>(
        {
          ok: false,
          code: "upstream_error",
          message: "AI 返回格式异常，请重新拍一张试试",
        },
        { status: 502 },
      );
    }

    const sanitized = sanitizeAnalysis(parsed);
    if (!sanitized.ok) {
      return NextResponse.json<CalorieAnalyzeResponse>(
        {
          ok: false,
          code: sanitized.code,
          message: sanitized.message,
        },
        { status: sanitized.code === "bad_request" ? 400 : 502 },
      );
    }

    const resolvedModel =
      typeof payload.model === "string" && payload.model.trim()
        ? payload.model.trim()
        : model;

    return NextResponse.json<CalorieAnalyzeResponse>({
      ok: true,
      analysis: sanitized.analysis,
      model: resolvedModel,
    });
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    return NextResponse.json<CalorieAnalyzeResponse>(
      {
        ok: false,
        code: "upstream_error",
        message: aborted ? "AI 识图响应超时，请稍后再试" : "AI 识图服务连接失败，请稍后再试",
      },
      { status: 504 },
    );
  } finally {
    clearTimeout(timeout);
  }
}
