import type { CalorieAnalyzeRequest, CalorieAnalyzeResponse } from "./calorie-types";

export const MAX_CALORIE_NOTE_LENGTH = 120;
const MAX_SOURCE_IMAGE_BYTES = 18 * 1024 * 1024;
const MAX_ENCODED_DATA_URL_LENGTH = 8 * 1024 * 1024;

type DecodedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
};

async function decodeImageBlob(file: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      return decodeWithImageElement(file);
    }
  }
  return decodeWithImageElement(file);
}

function decodeWithImageElement(file: Blob): Promise<DecodedImage> {
  const url = URL.createObjectURL(file);
  return new Promise<DecodedImage>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      resolve({
        source: image,
        width: image.naturalWidth || image.width,
        height: image.naturalHeight || image.height,
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("无法读取这张图片，请换一张 JPG、PNG 或 WebP 照片"));
    };
    image.src = url;
  });
}

export async function compressImageToDataUrl(
  file: Blob,
  maxDimension = 1024,
  quality = 0.82,
): Promise<string> {
  if (file.size === 0) {
    throw new Error("图片内容为空，请重新选择照片");
  }
  if (file.size > MAX_SOURCE_IMAGE_BYTES) {
    throw new Error("原图超过 18MB，请换一张更小的照片");
  }
  if (file.type && !file.type.startsWith("image/")) {
    throw new Error("请选择图片文件（JPG、PNG 或 WebP）");
  }

  const limit = Math.max(256, Math.min(2048, Math.round(maxDimension)));
  const clampedQuality = Math.max(0.4, Math.min(0.95, quality));
  const decoded = await decodeImageBlob(file);

  try {
    if (decoded.width <= 0 || decoded.height <= 0) {
      throw new Error("图片尺寸异常，请重新拍摄或选择");
    }

    const scale = Math.min(1, limit / Math.max(decoded.width, decoded.height));
    const targetWidth = Math.max(1, Math.round(decoded.width * scale));
    const targetHeight = Math.max(1, Math.round(decoded.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("当前浏览器无法处理图片");
    }

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, targetWidth, targetHeight);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(decoded.source, 0, 0, targetWidth, targetHeight);

    let dataUrl = canvas.toDataURL("image/jpeg", clampedQuality);
    if (dataUrl.length > MAX_ENCODED_DATA_URL_LENGTH) {
      dataUrl = canvas.toDataURL("image/jpeg", Math.max(0.5, clampedQuality - 0.2));
    }
    if (!dataUrl.startsWith("data:image/jpeg;base64,")) {
      throw new Error("图片压缩失败，请重试");
    }
    return dataUrl;
  } finally {
    decoded.cleanup();
  }
}

export async function requestCalorieAnalysis(params: {
  imageDataUrl: string;
  note?: string;
  signal?: AbortSignal;
}): Promise<CalorieAnalyzeResponse> {
  const trimmedNote = params.note?.trim().slice(0, MAX_CALORIE_NOTE_LENGTH);
  const payload: CalorieAnalyzeRequest = {
    imageDataUrl: params.imageDataUrl,
    ...(trimmedNote ? { note: trimmedNote } : {}),
  };

  const response = await fetch("/api/ai/calories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: params.signal,
  });

  const data = (await response.json().catch(() => null)) as CalorieAnalyzeResponse | null;
  if (data && typeof data.ok === "boolean") return data;

  return {
    ok: false,
    code: "upstream_error",
    message: "AI 识图服务暂时不可用，请稍后再试",
  };
}
