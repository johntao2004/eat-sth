export const OPTION_IMAGE_DB = "pick-one-option-images-v1";
export const OPTION_IMAGE_STORE = "images";
export const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
export const MAX_SAVED_IMAGE_BYTES = 180 * 1024;

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const COMPRESSION_STEPS = [
  [192, 0.82],
  [160, 0.74],
  [128, 0.66],
] as const;

const optionImageUrlCache = new Map<string, string>();
const optionImageLoadPromises = new Map<string, Promise<string | undefined>>();
const deletedOptionImageIds = new Set<string>();
let optionImageCacheEpoch = 0;

export function getCachedOptionImageUrl(imageId: string): string | undefined {
  return optionImageUrlCache.get(imageId);
}

function openOptionImageDatabase(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("当前环境不支持图片存储"));
      return;
    }
    const request = indexedDB.open(OPTION_IMAGE_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(OPTION_IMAGE_STORE)) {
        request.result.createObjectStore(OPTION_IMAGE_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("无法打开图片存储"));
  });
}

export async function saveOptionImage(blob: Blob): Promise<string> {
  const randomPart = typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
  const imageId = `image-${Date.now()}-${randomPart}`;
  const database = await openOptionImageDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(OPTION_IMAGE_STORE, "readwrite");
      transaction.objectStore(OPTION_IMAGE_STORE).put(blob, imageId);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("图片保存失败"));
      transaction.onabort = () => reject(transaction.error ?? new Error("图片保存已取消"));
    });
    return imageId;
  } finally {
    database.close();
  }
}

async function readOptionImage(imageId: string, epoch: number): Promise<string | undefined> {
  const cached = optionImageUrlCache.get(imageId);
  if (cached) return cached;
  const database = await openOptionImageDatabase();
  let blob: Blob | undefined;
  try {
    blob = await new Promise<Blob | undefined>((resolve, reject) => {
      const transaction = database.transaction(OPTION_IMAGE_STORE, "readonly");
      const request = transaction.objectStore(OPTION_IMAGE_STORE).get(imageId);
      request.onsuccess = () => resolve(request.result instanceof Blob ? request.result : undefined);
      request.onerror = () => reject(request.error ?? new Error("图片读取失败"));
    });
  } finally {
    database.close();
  }
  if (!blob || deletedOptionImageIds.has(imageId) || epoch !== optionImageCacheEpoch) return undefined;
  const url = URL.createObjectURL(blob);
  if (deletedOptionImageIds.has(imageId) || epoch !== optionImageCacheEpoch) {
    URL.revokeObjectURL(url);
    return undefined;
  }
  optionImageUrlCache.set(imageId, url);
  return url;
}

export function loadOptionImage(imageId: string): Promise<string | undefined> {
  const cached = optionImageUrlCache.get(imageId);
  if (cached) return Promise.resolve(cached);
  const pending = optionImageLoadPromises.get(imageId);
  if (pending) return pending;
  const epoch = optionImageCacheEpoch;
  const request = readOptionImage(imageId, epoch).finally(() => {
    if (optionImageLoadPromises.get(imageId) === request) {
      optionImageLoadPromises.delete(imageId);
    }
  });
  optionImageLoadPromises.set(imageId, request);
  return request;
}

export function clearOptionImageCache(): void {
  optionImageCacheEpoch += 1;
  optionImageUrlCache.forEach((url) => URL.revokeObjectURL(url));
  optionImageUrlCache.clear();
  optionImageLoadPromises.clear();
  deletedOptionImageIds.clear();
}

export async function deleteOptionImage(imageId: string): Promise<void> {
  deletedOptionImageIds.add(imageId);
  const cached = optionImageUrlCache.get(imageId);
  if (cached) {
    URL.revokeObjectURL(cached);
    optionImageUrlCache.delete(imageId);
  }
  try {
    const database = await openOptionImageDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(OPTION_IMAGE_STORE, "readwrite");
        transaction.objectStore(OPTION_IMAGE_STORE).delete(imageId);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error ?? new Error("图片删除失败"));
      });
    } finally {
      database.close();
    }
  } finally {
    const lateUrl = optionImageUrlCache.get(imageId);
    if (lateUrl) URL.revokeObjectURL(lateUrl);
    optionImageUrlCache.delete(imageId);
    optionImageLoadPromises.delete(imageId);
  }
}

async function decodeUpload(file: File) {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return {
      source: bitmap as CanvasImageSource,
      width: bitmap.width,
      height: bitmap.height,
      cleanup: () => bitmap.close(),
    };
  }
  const url = URL.createObjectURL(file);
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("无法读取这张图片"));
    };
    element.src = url;
  });
  return {
    source: image as CanvasImageSource,
    width: image.naturalWidth,
    height: image.naturalHeight,
    cleanup: () => URL.revokeObjectURL(url),
  };
}

async function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  const webp = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
  if (webp) return webp;
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

export async function prepareOptionImage(file: File): Promise<Blob> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error("请选择 JPG、PNG 或 WebP 图片");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("图片不能超过 6MB");
  }

  const decoded = await decodeUpload(file);
  try {
    const cropSize = Math.min(decoded.width, decoded.height);
    const sourceX = (decoded.width - cropSize) / 2;
    const sourceY = (decoded.height - cropSize) / 2;
    for (const [size, quality] of COMPRESSION_STEPS) {
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("当前浏览器无法处理图片");
      context.fillStyle = "#fffaf4";
      context.fillRect(0, 0, size, size);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(decoded.source, sourceX, sourceY, cropSize, cropSize, 0, 0, size, size);
      const blob = await canvasToBlob(canvas, quality);
      if (blob && blob.size <= MAX_SAVED_IMAGE_BYTES) return blob;
    }
    throw new Error("图片压缩后仍然太大，请换一张更简单的图片");
  } finally {
    decoded.cleanup();
  }
}
