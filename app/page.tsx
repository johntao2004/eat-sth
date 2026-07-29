"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";

type Mode = "food" | "drink";
type Option = {
  name: string;
  emoji: string;
  imageId?: string;
  tags: string[];
  note: string;
  color: string;
  brand?: string;
  kind?: "奶茶" | "咖啡";
  customId?: string;
  createdAt?: number;
  builtinKey?: string;
  isEdited?: boolean;
};

type ManagerTab = "food" | "奶茶" | "咖啡";
type AddOptionInput = { tab: ManagerTab; name: string; group: string; emoji: string; imageBlob?: Blob; existingImageId?: string; visualCustomized: boolean };
type AddOptionResult = { ok: boolean; message: string };
type BuiltinEdit = { builtinKey: string; name: string; group: string; emoji: string; imageId?: string };

const OPTION_SETTINGS_KEY = "pick-one-option-settings-v1";
const OPTION_IMAGE_DB = "pick-one-option-images-v1";
const OPTION_IMAGE_STORE = "images";
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const MAX_SAVED_IMAGE_BYTES = 180 * 1024;

const ICON_LIBRARY: Record<ManagerTab, string[]> = {
  food: [
    "🍽️", "🍲", "🍛", "🍜", "🍝", "🍚", "🍙", "🥘", "🍳", "🥢", "🥟", "🥠",
    "🥡", "🍢", "🍡", "🍤", "🍗", "🍖", "🥩", "🥓", "🐟", "🍣", "🍱", "🍔",
    "🍟", "🍕", "🌭", "🥪", "🌮", "🌯", "🫔", "🥙", "🧆", "🥞", "🧇", "🥯",
    "🥐", "🍞", "🥖", "🥨", "🧀", "🥚", "🥗", "🥦", "🌽", "🍠", "🥔", "🍄",
    "🌶️", "🍧", "🍨", "🍰", "🍮", "🍓", "🥭", "🍉",
  ],
  奶茶: [
    "🧋", "🥤", "🍵", "🫖", "🥛", "🍶", "🧃", "🍹", "🍸", "🍨", "🍧", "🧊",
    "🍓", "🍑", "🍊", "🍋", "🍍", "🥭", "🥥", "🍇", "🫐", "🍒", "🍉", "🍈",
    "🥝", "🍎", "🍐", "🌿", "🌸", "🫘", "🍮", "🍯", "🤎", "🩷", "💜", "✨",
  ],
  咖啡: [
    "☕", "🫘", "🥛", "🧊", "🍫", "🍯", "🍮", "🥐", "🥯", "🍪", "🍩", "🧁",
    "🍰", "🥧", "🍞", "🤎", "🖤", "🤍", "🥤", "🫗", "🌰", "🥜", "🍊", "🍋",
    "🍓", "🥥", "🌿", "✨", "🌙", "☀️", "🌸", "🍂", "🪵", "🕯️", "📖", "💫",
  ],
};

const optionImageUrlCache = new Map<string, string>();
const optionImageLoadPromises = new Map<string, Promise<string | undefined>>();
const deletedOptionImageIds = new Set<string>();
let optionImageCacheEpoch = 0;

function openOptionImageDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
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

async function saveOptionImage(blob: Blob) {
  const randomPart = typeof crypto.randomUUID === "function" ? crypto.randomUUID() : Math.random().toString(36).slice(2);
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

async function readOptionImage(imageId: string, epoch: number) {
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

function loadOptionImage(imageId: string) {
  const cached = optionImageUrlCache.get(imageId);
  if (cached) return Promise.resolve(cached);
  const pending = optionImageLoadPromises.get(imageId);
  if (pending) return pending;
  const epoch = optionImageCacheEpoch;
  const request = readOptionImage(imageId, epoch).finally(() => optionImageLoadPromises.delete(imageId));
  optionImageLoadPromises.set(imageId, request);
  return request;
}

function clearOptionImageCache() {
  optionImageCacheEpoch += 1;
  optionImageUrlCache.forEach((url) => URL.revokeObjectURL(url));
  optionImageUrlCache.clear();
  optionImageLoadPromises.clear();
}

async function deleteOptionImage(imageId: string) {
  deletedOptionImageIds.add(imageId);
  const cached = optionImageUrlCache.get(imageId);
  if (cached) {
    URL.revokeObjectURL(cached);
    optionImageUrlCache.delete(imageId);
  }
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
    const lateUrl = optionImageUrlCache.get(imageId);
    if (lateUrl) URL.revokeObjectURL(lateUrl);
    optionImageUrlCache.delete(imageId);
    optionImageLoadPromises.delete(imageId);
  }
}

async function decodeUpload(file: File) {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return { source: bitmap as CanvasImageSource, width: bitmap.width, height: bitmap.height, cleanup: () => bitmap.close() };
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
  return { source: image as CanvasImageSource, width: image.naturalWidth, height: image.naturalHeight, cleanup: () => URL.revokeObjectURL(url) };
}

async function canvasToBlob(canvas: HTMLCanvasElement, quality: number) {
  const webp = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
  if (webp) return webp;
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

async function prepareOptionImage(file: File) {
  if (!new Set(["image/jpeg", "image/png", "image/webp"]).has(file.type)) {
    throw new Error("请选择 JPG、PNG 或 WebP 图片");
  }
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("图片不能超过 6MB");

  const decoded = await decodeUpload(file);
  try {
    const cropSize = Math.min(decoded.width, decoded.height);
    const sourceX = (decoded.width - cropSize) / 2;
    const sourceY = (decoded.height - cropSize) / 2;
    for (const [size, quality] of [[192, .82], [160, .74], [128, .66]] as const) {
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

function optionKey(option: Option) {
  const type = option.kind ?? "食物";
  const group = option.brand ?? option.tags[0] ?? "其他";
  return `${type}::${group}::${option.name}`;
}

function optionIdentity(option: Option) {
  return option.customId ? `custom:${option.customId}` : `builtin:${option.builtinKey ?? optionKey(option)}`;
}

function persistOptionSettings(custom: Option[], removed: string[], edits: BuiltinEdit[]): AddOptionResult {
  try {
    localStorage.setItem(OPTION_SETTINGS_KEY, JSON.stringify({ custom, removed, edits }));
    return { ok: true, message: "" };
  } catch {
    return { ok: false, message: "当前设备无法继续保存，请删除一些自定义内容后再试" };
  }
}

function normalizeBuiltinEdit(item: Partial<BuiltinEdit>): BuiltinEdit | null {
  if (typeof item.builtinKey !== "string" || !item.builtinKey || typeof item.name !== "string" || !item.name.trim() || typeof item.group !== "string" || !item.group.trim()) return null;
  return {
    builtinKey: item.builtinKey,
    name: item.name.trim().slice(0, 36),
    group: item.group.trim().slice(0, 28),
    emoji: typeof item.emoji === "string" && item.emoji ? item.emoji : "🍽️",
    imageId: typeof item.imageId === "string" && /^image-[a-zA-Z0-9-]+$/.test(item.imageId) ? item.imageId : undefined,
  };
}

function normalizeCustomOption(item: Partial<Option>, index: number): Option | null {
  if (typeof item.name !== "string" || !item.name.trim() || !Array.isArray(item.tags) || !item.tags.length) return null;
  const kind = item.kind === "奶茶" || item.kind === "咖啡" ? item.kind : undefined;
  const brand = kind && typeof item.brand === "string" && item.brand.trim() ? item.brand.trim().slice(0, 28) : undefined;
  return {
    name: item.name.trim().slice(0, 36),
    emoji: typeof item.emoji === "string" && item.emoji ? item.emoji : kind ? drinkEmoji(item.name, kind) : "🍽️",
    imageId: typeof item.imageId === "string" && /^image-[a-zA-Z0-9-]+$/.test(item.imageId) ? item.imageId : undefined,
    tags: item.tags.filter((tag): tag is string => typeof tag === "string" && Boolean(tag.trim())).map((tag) => tag.trim().slice(0, 28)).slice(0, 3),
    note: typeof item.note === "string" ? item.note : kind && brand ? `去${brand}点一杯${item.name}，今天就喝这个` : `今天就吃${item.name}，选中了就别再纠结`,
    color: typeof item.color === "string" ? item.color : "#cf8585",
    brand,
    kind,
    customId: typeof item.customId === "string" ? item.customId : `saved-${index}-${optionKey({ name: item.name, emoji: "", tags: item.tags, note: "", color: "", brand, kind })}`,
    createdAt: typeof item.createdAt === "number" && Number.isFinite(item.createdAt)
      ? item.createdAt
      : Number(/^custom-(\d+)-/.exec(item.customId ?? "")?.[1] ?? index),
  };
}

function newestCustomOptions(options: Option[]) {
  return [...options].sort((first, second) => (second.createdAt ?? 0) - (first.createdAt ?? 0));
}

function applyBuiltinEdit(option: Option, edit?: BuiltinEdit): Option {
  if (!edit) return option;
  if (option.kind) {
    return {
      ...option,
      name: edit.name,
      emoji: edit.emoji,
      imageId: edit.imageId,
      brand: edit.group,
      tags: [option.kind, edit.group],
      note: `去${edit.group}点一杯${edit.name}，今天就喝这个`,
      isEdited: true,
    };
  }
  return {
    ...option,
    name: edit.name,
    emoji: edit.emoji,
    imageId: edit.imageId,
    tags: [edit.group, ...option.tags.slice(1)],
    note: `今天就吃${edit.name}，选中了就别再纠结`,
    isEdited: true,
  };
}

function referencedImageIds(custom: Option[], edits: BuiltinEdit[]) {
  return new Set([
    ...custom.flatMap((option) => option.imageId ? [option.imageId] : []),
    ...edits.flatMap((edit) => edit.imageId ? [edit.imageId] : []),
  ]);
}

function OptionVisual({ option, className }: { option: Pick<Option, "name" | "emoji" | "imageId">; className: string }) {
  const [loadedImage, setLoadedImage] = useState<{ id: string; url: string } | null>(null);
  const [failedImageId, setFailedImageId] = useState("");
  const imageId = option.imageId;

  useEffect(() => {
    if (!imageId || optionImageUrlCache.has(imageId)) return;
    let active = true;
    loadOptionImage(imageId)
      .then((url) => {
        if (active && url) setLoadedImage({ id: imageId, url });
      })
      .catch(() => {
        if (active) setFailedImageId(imageId);
      });
    return () => { active = false; };
  }, [imageId]);

  const imageUrl = imageId ? optionImageUrlCache.get(imageId) ?? (loadedImage?.id === imageId ? loadedImage.url : undefined) : undefined;
  const showImage = Boolean(imageId && imageUrl && failedImageId !== imageId);

  return (
    <span className={`${className}${showImage ? " has-image" : ""}`} aria-hidden="true">
      <span>{option.emoji}</span>
      {showImage && <img src={imageUrl} alt="" onError={() => setFailedImageId(imageId!)} />}
    </span>
  );
}

type HistoryItem = {
  name: string;
  emoji: string;
  timestamp: number;
  kind: string;
  brand?: string;
};

function foods(category: string, emoji: string, color: string, names: string[]): Option[] {
  return names.map((name) => ({
    name,
    emoji,
    builtinKey: `食物::${category}::${name}`,
    tags: [category, "好吃"],
    note: `今天就吃${name}，选中了就别再纠结`,
    color,
  }));
}

const foodOptions: Option[] = [
  ...foods("家常菜", "🍲", "#df7d59", [
    "番茄炒蛋", "鱼香肉丝", "宫保鸡丁", "麻婆豆腐", "青椒肉丝", "回锅肉", "红烧肉", "糖醋排骨", "土豆烧牛肉", "小炒黄牛肉", "农家小炒肉", "木须肉", "地三鲜", "干煸四季豆", "蒜薹炒肉", "香干炒肉", "酸辣土豆丝", "肉末茄子", "梅菜扣肉", "水煮肉片",
  ]),
  ...foods("米饭套餐", "🍛", "#d99a4e", [
    "番茄牛腩饭", "黄焖鸡米饭", "脆皮烤肉饭", "隆江猪脚饭", "卤肉饭", "咖喱鸡肉饭", "黑椒牛柳饭", "照烧鸡排饭", "叉烧饭", "烧鸭饭", "海南鸡饭", "煲仔饭", "石锅拌饭", "盖浇饭", "木桶饭", "蛋炒饭", "扬州炒饭", "新疆抓饭", "台式鸡肉饭", "腊味双拼饭",
  ]),
  ...foods("面食", "🍜", "#e4a24b", [
    "兰州牛肉面", "重庆小面", "武汉热干面", "陕西油泼面", "岐山臊子面", "山西刀削面", "河南烩面", "北京炸酱面", "宜宾燃面", "担担面", "葱油拌面", "阳春面", "番茄鸡蛋面", "红烧牛肉面", "豚骨拉面", "乌冬面", "冷面", "炒面", "焖面", "剪刀面",
  ]),
  ...foods("粉类", "🥢", "#d28a55", [
    "柳州螺蛳粉", "桂林米粉", "云南过桥米线", "南昌拌粉", "湖南牛肉米粉", "常德米粉", "绵阳米粉", "重庆酸辣粉", "鸭血粉丝汤", "花甲粉", "肥肠粉", "老友粉", "肠旺粉", "砂锅米线", "麻辣米线", "炒河粉", "干炒牛河", "新疆炒米粉", "贵州羊肉粉", "土豆粉",
  ]),
  ...foods("火锅冒菜", "🍲", "#e55f52", [
    "重庆牛油火锅", "潮汕牛肉火锅", "椰子鸡火锅", "番茄火锅", "酸汤火锅", "菌菇火锅", "羊蝎子火锅", "铜锅涮肉", "鱼火锅", "肥肠鸡火锅", "串串香", "钵钵鸡", "麻辣烫", "冒菜", "麻辣香锅", "关东煮", "砂锅菜", "东北铁锅炖", "部队火锅", "寿喜锅",
  ]),
  ...foods("烧烤", "🍢", "#cb704a", [
    "烤羊肉串", "烤牛肉串", "烤五花肉", "烤鸡翅", "烤鸡腿", "烤鸭腿", "烤猪蹄", "烤排骨", "烤鱿鱼", "烤生蚝", "烤扇贝", "烤鱼", "烤茄子", "烤韭菜", "烤土豆片", "烤豆皮", "烤面筋", "烤冷面", "铁板豆腐", "东北大油边",
  ]),
  ...foods("炸物小吃", "🍟", "#e5a63d", [
    "狼牙土豆", "锅巴土豆", "炸洋芋", "炸鸡排", "炸鸡柳", "炸鸡腿", "盐酥鸡", "韩式炸鸡", "美式炸鸡", "炸串", "炸蘑菇", "炸藕盒", "炸茄盒", "炸酥肉", "炸鲜奶", "炸年糕", "薯条", "鸡米花", "章鱼小丸子", "可乐饼", "天妇罗", "炸春卷", "炸臭豆腐", "糖醋麻辣拌",
  ]),
  ...foods("饼类早餐", "🥞", "#d99b54", [
    "鸡蛋灌饼", "煎饼果子", "手抓饼", "葱油饼", "酱香饼", "肉夹馍", "腊汁肉夹馍", "驴肉火烧", "锅盔", "烧饼夹肉", "韭菜盒子", "馅饼", "鸡蛋汉堡", "菜煎饼", "杂粮煎饼", "糯米鸡", "饭团", "豆浆油条", "包子", "生煎包", "小笼包", "锅贴", "水煎包", "胡辣汤",
  ]),
  ...foods("包子饺子", "🥟", "#d18a65", [
    "猪肉白菜水饺", "韭菜鸡蛋水饺", "鲅鱼水饺", "虾仁水饺", "蒸饺", "煎饺", "红油抄手", "鲜肉馄饨", "鲜虾云吞", "灌汤包", "叉烧包", "奶黄包", "烧卖", "粢饭糕", "青团", "汤圆", "馒头夹菜", "花卷", "菜包", "糖三角",
  ]),
  ...foods("鸡鸭鹅", "🍗", "#c77c4e", [
    "北京烤鸭", "脆皮烧鸭", "南京盐水鸭", "啤酒鸭", "姜母鸭", "血鸭", "柠檬鸭", "三杯鸡", "白切鸡", "口水鸡", "辣子鸡", "大盘鸡", "黄焖鸡", "叫花鸡", "手撕鸡", "椒麻鸡", "盐焗鸡", "烤全鸡", "卤鸡腿", "烤鸭腿",
  ]),
  ...foods("牛羊肉", "🥩", "#b96f55", [
    "番茄炖牛腩", "土豆烧牛肉", "萝卜牛腩", "红烧牛肉", "水煮牛肉", "孜然牛肉", "小炒黄牛肉", "黑椒牛排", "烤牛排", "牛肉丸", "牛杂煲", "牛肉煲", "羊肉泡馍", "羊肉汤", "手抓羊肉", "葱爆羊肉", "孜然羊肉", "烤羊排", "羊蝎子", "炖羊肉",
  ]),
  ...foods("鱼虾海鲜", "🐟", "#5e9fb4", [
    "酸菜鱼", "水煮鱼", "烤鱼", "清蒸鲈鱼", "剁椒鱼头", "番茄鱼", "松鼠桂鱼", "糖醋鲤鱼", "红烧带鱼", "香煎鳕鱼", "小龙虾", "油焖大虾", "白灼虾", "椒盐虾", "香辣蟹", "清蒸螃蟹", "花甲", "蒜蓉生蚝", "海鲜大咖", "鲍鱼鸡煲",
  ]),
  ...foods("粥汤炖品", "🥣", "#b58d62", [
    "皮蛋瘦肉粥", "香菇鸡肉粥", "海鲜粥", "小米粥", "八宝粥", "艇仔粥", "砂锅粥", "银耳莲子羹", "排骨汤", "玉米鸡汤", "冬瓜丸子汤", "番茄蛋花汤", "酸辣汤", "罗宋汤", "瓦罐汤", "老鸭汤", "猪肚鸡汤", "佛跳墙", "炖罐", "虫草花鸡汤",
  ]),
  ...foods("地方小吃", "🥡", "#d66f56", [
    "长沙臭豆腐", "成都红糖糍粑", "乐山甜皮鸭", "钵钵鸡", "重庆小酥肉", "西安凉皮", "凉粉", "东北烤冷面", "天津嘎巴菜", "北京卤煮", "福建肉燕", "福州鱼丸", "潮汕蚝烙", "潮汕粿条", "广东肠粉", "萝卜牛杂", "武汉豆皮", "孝感米酒", "云南饵块", "建水烧豆腐", "贵州丝娃娃", "广西卷筒粉", "海南清补凉", "台湾大肠包小肠",
  ]),
  ...foods("快餐西餐", "🍔", "#d98746", [
    "牛肉汉堡", "芝士汉堡", "鸡腿堡", "热狗", "披萨", "意大利肉酱面", "奶油培根意面", "西班牙海鲜饭", "焗饭", "咖喱饭", "炸鱼薯条", "三明治", "帕尼尼", "墨西哥卷饼", "塔可", "烤鸡套餐", "牛排套餐", "猪排套餐", "芝士焗土豆", "通心粉沙拉",
  ]),
  ...foods("日韩料理", "🍣", "#d97773", [
    "寿司拼盘", "三文鱼刺身", "鳗鱼饭", "天丼", "亲子丼", "日式咖喱饭", "日式豚骨拉面", "乌冬面", "荞麦面", "大阪烧", "日式烤肉", "韩式拌饭", "韩式烤肉", "部队锅", "泡菜汤", "参鸡汤", "芝士年糕", "紫菜包饭", "冷面", "韩式炸鸡",
  ]),
  ...foods("轻食素食", "🥗", "#67aa79", [
    "鸡胸肉轻食碗", "牛肉能量碗", "三文鱼沙拉", "凯撒沙拉", "藜麦沙拉", "全麦三明治", "蔬菜卷", "低脂麻辣烫", "水煮菜套餐", "杂粮饭", "蒸南瓜", "玉米红薯套餐", "菌菇煲", "罗汉斋", "素什锦", "荷塘小炒", "凉拌豆腐", "凉拌鸡丝", "越南春卷", "波奇饭",
  ]),
  ...foods("甜品糖水", "🍧", "#cc7b91", [
    "双皮奶", "姜撞奶", "杨枝甘露", "芋圆烧仙草", "红豆沙", "绿豆沙", "芝麻糊", "冰粉", "凉虾", "豆花", "红糖糍粑", "桂花酒酿圆子", "椰汁西米露", "芒果班戟", "榴莲千层", "蛋挞", "泡芙", "提拉米苏", "绵绵冰", "糖水铺拼盘",
  ]),
];

function drinkEmoji(name: string, kind: "奶茶" | "咖啡") {
  if (kind === "咖啡") return "☕";
  const emojiRules: Array<[string[], string]> = [
    [["草莓", "莓莓", "蔓越莓"], "🍓"],
    [["葡萄柚", "金桔"], "🍊"],
    [["苹果"], "🍎"],
    [["葡萄", "青提"], "🍇"],
    [["芒果", "芒芒", "杨枝甘露", "芒椰"], "🥭"],
    [["柠檬", "柠季", "柠檬霸"], "🍋"],
    [["橙", "橘"], "🍊"],
    [["桃", "桃李"], "🍑"],
    [["西瓜"], "🍉"],
    [["椰", "生椰"], "🥥"],
    [["凤梨", "菠萝"], "🍍"],
    [["鲜芋", "芋泥", "香芋"], "🍠"],
    [["抹茶"], "🍵"],
    [["冰淇淋", "圣代", "雪顶", "摩天脆脆"], "🍦"],
    [["酸奶", "牛乳", "牛奶"], "🥛"],
    [["绿豆", "红豆", "烧仙草", "青稞", "米麻薯", "酒酿"], "🫘"],
    [["茉莉", "乌龙", "龙井", "普洱", "观音", "清茶", "绿茶", "红茶"], "🍵"],
  ];
  return emojiRules.find(([keywords]) => keywords.some((keyword) => name.includes(keyword)))?.[1] ?? "🧋";
}

function brandedDrinks(brand: string, kind: "奶茶" | "咖啡", _emoji: string, color: string, names: string[]): Option[] {
  return names.map((name) => ({
    name,
    brand,
    kind,
    builtinKey: `${kind}::${brand}::${name}`,
    emoji: drinkEmoji(name, kind),
    tags: [kind, brand],
    note: `去${brand}点一杯${name}，今天就喝这个`,
    color,
  }));
}

const drinkOptions: Option[] = [
  ...brandedDrinks("蜜雪冰城", "奶茶", "🍋", "#e74444", ["冰鲜柠檬水", "珍珠奶茶", "满杯百香果", "棒打鲜橙", "雪王圣代", "黑糖珍珠奶茶", "椰果奶茶", "燕麦奶茶", "三拼霸霸奶茶", "草莓啵啵", "蜜桃四季春", "青提果茶", "糯香柠檬茶", "柠檬红茶", "茉莉绿茶", "冰淇淋红茶", "摩天脆脆", "草莓摇摇奶昔"]),
  ...brandedDrinks("古茗", "奶茶", "🧋", "#b33a2f", ["云岭茉莉白", "超A芝士葡萄", "杨枝甘露椰奶", "大叔奶茶", "生椰抹茶麻薯", "古茗奶茶", "芝士莓莓", "芝士桃桃", "一桶水果茶", "百香果双响炮", "杨梅冰茶", "青提轻乳茶", "桂花酒酿小丸子", "芋泥牛乳", "黑糖珍珠", "布蕾脆脆奶芙", "西瓜椰椰", "茉香云朵"]),
  ...brandedDrinks("茶百道", "奶茶", "🐼", "#f0a52f", ["杨枝甘露", "豆乳玉麒麟", "西瓜啵啵", "招牌芋圆奶茶", "茉莉奶绿", "乌漆嘛黑", "豆乳米麻薯", "紫米酸奶", "葡萄冻冻", "生椰大满贯", "超级杯水果茶", "百香脆啵啵", "青提茉莉", "芋泥啵啵", "黑糖珍珠奶茶", "凤梨春晓", "抹茶奶布丁", "桂花酒酿"]),
  ...brandedDrinks("沪上阿姨", "奶茶", "🥛", "#b7333b", ["血糯米奶茶", "杨枝甘露", "仙仙玫瑰青提", "茉莉奶绿", "多肉葡萄", "经典波波奶茶", "厚芋泥波波牛乳", "草莓啵啵", "一桶水果茶", "青提酸奶", "葡萄肉多多", "桃桃乌龙", "绿豆牛乳冰", "芋圆奶茶", "仙草奶茶", "椰椰芒芒", "红豆血糯米", "栀子花茶"]),
  ...brandedDrinks("霸王茶姬", "奶茶", "🌿", "#a22d32", ["伯牙绝弦", "桂馥兰香", "万里木兰", "青沫观音", "花田乌龙", "云中绿", "寻香山茶", "去云南玫瑰普洱", "春日桃桃", "醒时春山", "山野栀子", "栀香轻乳", "兰香轻乳", "茉莉清茶", "桂花乌龙"]),
  ...brandedDrinks("喜茶", "奶茶", "🍇", "#555555", ["多肉葡萄", "芝芝莓莓", "烤黑糖波波牛乳", "轻芝多肉桃李", "纯绿妍茶后", "波波真乳茶", "芋泥波波牛乳", "多肉芒芒甘露", "满杯红柚", "多肉桃李", "青提打柠茶", "鸭喜香打柠茶", "羽衣纤体瓶", "抹茶波波冰", "椰椰芒芒", "杨枝甘露", "绿妍轻乳茶", "四季春"]),
  ...brandedDrinks("奈雪的茶", "奶茶", "🍓", "#2c8f72", ["霸气芝士葡萄", "霸气橙子", "杨枝甘露宝藏茶", "茉莉初雪", "芋泥奶茶", "霸气杨梅", "霸气草莓", "霸气西柚", "霸气蜜桃", "葡萄撞撞宝藏茶", "芋泥波波宝藏茶", "金色山脉宝藏茶", "鸭屎香柠檬茶", "栀子花轻乳茶", "抹茶芝士", "杨枝甘露", "草莓酸奶"]),
  ...brandedDrinks("CoCo都可", "奶茶", "🥥", "#e77e22", ["珍珠奶茶", "百香双响炮", "奶茶三兄弟", "鲜芋青稞牛奶", "芒果绿茶", "鲜芋奶茶", "鲜芋青稞奶茶", "珍珠红茶拿铁", "双拼奶茶", "青稞奶茶", "生椰杨枝甘露", "闪光爆爆葡萄", "莓莓果茶", "柠檬霸", "绿豆沙牛乳", "红果小姐姐", "香芋牛奶西米露"]),
  ...brandedDrinks("1点点", "奶茶", "🍵", "#7b9f35", ["四季奶青", "波霸奶茶", "冰淇淋红茶", "阿华田", "香柠养乐多", "奶茶", "奶绿", "乌龙奶茶", "红茶玛奇朵", "四季玛奇朵", "乌龙玛奇朵", "四季春茶", "波霸奶绿", "珍珠奶茶", "椰果奶茶", "焦糖奶茶", "可可芭蕾", "养乐多绿", "百香绿茶", "葡萄柚绿", "苹果茉莉绿", "锦鲤红茶", "六窨茉莉绿茶", "六窨茉莉奶绿", "薄荷奶绿", "藏青盐咸奶绿", "A2牛乳红茶", "A2牛乳绿茶", "A2牛乳乌龙茶", "草莓A2牛乳绿茶", "苹果奶绿", "QQ美莓奶茶", "蔓越莓奶绿", "奶绿装芒", "QQ美眉", "小珍珠奶茶", "四季春珍波椰", "布丁奶茶", "金桔柠檬", "柠檬汁", "乌龙茶", "冻顶乌龙茶", "红茶拿铁", "乌龙茶拿铁", "四季春拿铁", "冰淇淋绿茶", "阿华田拿铁", "焦糖红茶玛奇朵"]),
  ...brandedDrinks("益禾堂", "奶茶", "🔥", "#d43b30", ["益禾烤奶", "益杯烧仙草", "蜜桃乌龙", "泷珠奶茶", "杨枝甘露", "翠峰茉莉", "禾风奶绿", "芋泥啵啵奶茶", "多肉葡萄", "一桶水果茶", "西瓜啵啵", "冰鲜柠檬水", "百香果双响炮", "红豆烤奶", "抹茶奶盖", "烧仙草奶茶", "草莓酸奶"]),
  ...brandedDrinks("书亦烧仙草", "奶茶", "🌱", "#399a56", ["书亦烧仙草", "杨枝甘露", "葡萄芋圆冻冻", "橙漫山茶花", "黑糖小芋圆奶茶", "伯爵奶茶", "芋泥全家福", "小芋圆奶茶", "一桶水果茶", "多肉葡萄", "草莓啵啵", "生椰杨枝甘露", "茉莉奶绿", "桂花乌龙", "百香果双响炮", "青提柠檬茶", "芒果酸奶"]),
  ...brandedDrinks("甜啦啦", "奶茶", "🍊", "#ef6c35", ["一桶水果茶", "黑糖珍珠奶茶", "芋泥波波奶茶", "冰鲜柠檬水", "蜜桃乌龙", "霸气杨枝甘露", "百香果双响炮", "葡萄啵啵", "草莓摇摇奶昔", "青提果茶", "柠檬红茶", "大满贯奶茶", "红豆奶茶", "烧仙草奶茶", "椰果奶茶", "茉莉奶绿", "抹茶奶盖"]),
  ...brandedDrinks("茶颜悦色", "奶茶", "🌸", "#b94e45", ["幽兰拿铁", "声声乌龙", "蔓越阑珊", "筝筝纸鸢", "人间烟火", "兰亭序", "桂花弄", "烟火易冷", "风栖绿桂", "少年时", "抹茶菩提", "素颜锡兰", "岭南佳荔", "栀晓", "三季虫", "浮生半日", "凤栖绿桂", "奶沫乌龙"]),
  ...brandedDrinks("乐乐茶", "奶茶", "🍓", "#df4777", ["脏脏茶", "杨枝甘露", "草莓酪酪", "葡萄酪酪", "茉莉奶绿", "草莓脏脏茶", "芋泥脏脏茶", "生打椰椰", "桃桃酪酪", "芒果酪酪", "青提酪酪", "杨梅冰茶", "鸭屎香柠檬茶", "栀子轻乳茶", "抹茶波波", "芋泥波波", "一桶水果茶"]),
  ...brandedDrinks("快乐柠檬", "奶茶", "🍋", "#e5b72d", ["蛋糕珍珠奶茶", "柠檬菠萝茶", "岩盐芝士绿茶", "柠檬红茶", "可可芭蕾", "蛋糕奶茶", "岩盐芝士红茶", "岩盐芝士四季春", "芋圆奶茶", "珍珠奶茶", "柠檬养乐多", "手摇柠檬茶", "百香果QQ", "葡萄柚绿茶", "芒果绿茶", "草莓酸奶", "抹茶拿铁"]),
  ...brandedDrinks("茉莉奶白", "奶茶", "🌼", "#8da565", ["茉莉奶白", "桂花米麻薯", "白兰清雅", "栀子奶白", "青提茉莉", "针王茉莉", "茉莉米麻薯", "白兰奶白", "桂花奶白", "栀子青提", "龙井奶白", "抹茶奶白", "茉莉轻乳茶", "山茶花奶白", "荔枝茉莉", "青提米麻薯", "玫瑰奶白"]),
  ...brandedDrinks("茶话弄", "奶茶", "🏮", "#9f543e", ["梅占摇红", "桂花引", "观音拿铁", "茯茶奶茶", "南山烟雨", "长安轻乳茶", "桃李春风", "秦岭云雾", "龙井拿铁", "桂花轻乳", "茉莉奶绿", "抹茶奶盖", "红豆奶茶", "芋泥啵啵", "杨枝甘露", "青提果茶", "柠檬红茶"]),
  ...brandedDrinks("阿水大杯茶", "奶茶", "🥤", "#d57832", ["招牌大杯奶茶", "芋泥波波", "杨枝甘露", "葡萄果茶", "柠檬红茶", "黑糖珍珠奶茶", "红豆奶茶", "烧仙草奶茶", "大杯水果茶", "百香双响炮", "草莓啵啵", "青提果茶", "蜜桃乌龙", "茉莉奶绿", "芋圆奶茶", "绿豆沙牛乳", "抹茶奶盖"]),
  ...brandedDrinks("悸动烧仙草", "奶茶", "🫘", "#6f8b58", ["悸动烧仙草", "芋泥波波", "杨枝甘露", "黑糖珍珠奶茶", "草莓酸奶", "芋泥烧仙草", "小芋圆烧仙草", "红豆烧仙草", "全家福烧仙草", "葡萄冻冻", "草莓啵啵", "多肉芒果", "生椰杨枝甘露", "茉莉奶绿", "芋泥牛乳", "一桶水果茶", "黑糖小芋圆"]),
  ...brandedDrinks("七分甜", "奶茶", "🥭", "#f5a623", ["杨枝甘露", "芒椰小丸子", "葡萄啵啵", "茉莉奶绿", "西瓜啵啵", "杨枝甘露酸奶", "芒果西米露", "多肉葡萄", "青提啵啵", "草莓啵啵", "西瓜椰椰", "百香果双响炮", "茉莉轻乳茶", "芋泥波波", "桂花酒酿", "一桶水果茶", "抹茶奶盖"]),
  ...brandedDrinks("LINLEE林里", "奶茶", "🍋", "#efce3a", ["手打柠檬茶", "泰绿柠檬茶", "鸭屎香柠檬茶", "黄皮柠檬茶", "斑斓椰子柠檬茶", "青提鸭屎香柠檬茶", "香水柠檬茶", "黄皮鸭屎香", "山茶花柠檬茶", "杨梅柠檬茶", "葡萄柠檬茶", "百香柠檬茶", "椰子柠檬茶", "柠檬奶茶", "柠檬绿茶", "柠檬红茶", "冰萃柠檬茶"]),
  ...brandedDrinks("柠季", "奶茶", "🍋", "#d9c72e", ["手打柠檬茶", "鸭屎香柠檬茶", "泰绿柠檬茶", "山茶花柠檬茶", "黄皮柠檬茶", "招牌鸭屎香柠檬茶", "青提柠檬茶", "黄皮手打柠檬茶", "紫苏柠檬茶", "杨梅柠檬茶", "桂花柠檬茶", "百香果柠檬茶", "茉莉柠檬茶", "椰椰柠檬茶", "柠檬奶茶", "柠檬冰茶", "山楂柠檬茶"]),
  ...brandedDrinks("爷爷不泡茶", "奶茶", "🍶", "#7d9b7c", ["荔枝冰酿", "空山栀子", "桂子飘香", "杨枝甘露", "茉莉奶绿", "白兰玉露", "栀子生椰", "青提茉莉", "桃桃乌龙", "葡萄冰酿", "桂花酒酿", "龙井轻乳", "红豆奶茶", "芋泥啵啵", "杨梅冰茶", "柠檬红茶"]),
  ...brandedDrinks("贡茶", "奶茶", "👑", "#8f6047", ["熊猫奶盖茶", "珍珠奶茶", "乌龙奶盖", "芋泥波波", "百香果茶", "格雷奶茶", "皇家奶茶", "珍珠奶绿", "寒天爱玉", "百香QQ", "芋泥奶茶", "抹茶奶盖", "巧克力奶盖", "芒果绿茶", "柠檬冬瓜", "葡萄柚绿茶", "草莓奶盖"]),

  ...brandedDrinks("瑞幸咖啡", "咖啡", "☕", "#2359a6", ["生椰拿铁", "冰吸生椰拿铁", "厚乳拿铁", "丝绒拿铁", "陨石拿铁", "小黄油拿铁", "轻椰茉莉拿铁", "茉莉花香拿铁", "燕麦拿铁", "埃塞金烘拿铁", "经典拿铁", "精萃澳瑞白", "标准美式", "加浓美式", "橙C美式", "柠C美式", "埃塞金烘美式", "冰萃咖啡", "焦糖玛奇朵", "摩卡"]),
  ...brandedDrinks("库迪咖啡", "咖啡", "☕", "#c51f2b", ["生椰拿铁", "生椰拿铁轻盈版", "五常米乳拿铁", "厚乳拿铁", "燕麦拿铁", "茉莉拿铁", "经典拿铁", "香草拿铁", "榛果拿铁", "金奖美式", "经典美式", "加浓美式", "橙C美式", "青提美式", "柚见美式", "冷萃咖啡", "澳白", "摩卡"]),
  ...brandedDrinks("幸运咖", "咖啡", "☕", "#e33b32", ["椰椰拿铁", "生椰拿铁", "经典拿铁", "厚乳拿铁", "燕麦拿铁", "黑糖拿铁", "香草拿铁", "榛果拿铁", "冰美式", "经典美式", "加浓美式", "橙香美式", "手捣冰柠咖", "雪顶咖啡", "摩卡", "卡布奇诺"]),
  ...brandedDrinks("星巴克", "咖啡", "☕", "#167a5a", ["拿铁", "美式咖啡", "馥芮白", "焦糖玛奇朵", "香草拿铁", "榛果拿铁", "燕麦拿铁", "卡布奇诺", "摩卡", "白巧克力摩卡", "冷萃", "香草甜奶油冷萃", "浓缩咖啡", "双份浓缩咖啡", "咖啡星冰乐", "焦糖咖啡星冰乐"]),
  ...brandedDrinks("Manner Coffee", "咖啡", "☕", "#333333", ["经典拿铁", "燕麦拿铁", "澳白", "冰美式", "热美式", "冷萃咖啡", "浓缩咖啡", "Dirty", "香草拿铁", "桂花拿铁", "榛果拿铁", "卡布奇诺", "摩卡", "橙香美式", "椰青美式"]),
  ...brandedDrinks("NOWWA挪瓦咖啡", "咖啡", "☕", "#6b48b8", ["生椰拿铁", "陨石厚乳拿铁", "经典拿铁", "燕麦拿铁", "茉莉拿铁", "抹茶咖啡", "香草拿铁", "榛果拿铁", "经典美式", "加浓美式", "橙C美式", "柠檬美式", "椰青美式", "澳白", "摩卡"]),
  ...brandedDrinks("Tims天好咖啡", "咖啡", "☕", "#b3282d", ["枫糖拿铁", "经典拿铁", "榛果拿铁", "香草拿铁", "燕麦拿铁", "美式咖啡", "加浓美式", "冷萃", "香草冷萃", "卡布奇诺", "摩卡", "澳白", "双份浓缩", "冰咖啡", "枫糖冰咖啡"]),
  ...brandedDrinks("Costa咖啡", "咖啡", "☕", "#6e1d2b", ["醇艺白", "拿铁", "美式咖啡", "卡布奇诺", "摩卡", "香草拿铁", "榛果拿铁", "焦糖拿铁", "燕麦拿铁", "冷萃", "浓缩咖啡", "双份浓缩", "焦糖玛奇朵", "冰拿铁", "冰美式"]),
  ...brandedDrinks("Peet's皮爷咖啡", "咖啡", "☕", "#712d2a", ["拿铁", "馥芮白", "美式咖啡", "冷萃", "摩卡", "燕麦拿铁", "香草拿铁", "榛果拿铁", "焦糖拿铁", "卡布奇诺", "浓缩咖啡", "双份浓缩", "冰拿铁", "冰美式", "香草甜奶油冷萃"]),
  ...brandedDrinks("Seesaw Coffee", "咖啡", "☕", "#d46041", ["橙香美式", "椰青冰萃", "经典拿铁", "燕麦拿铁", "澳白", "冰美式", "热美式", "冷萃咖啡", "Dirty", "香草拿铁", "桂花拿铁", "卡布奇诺", "摩卡", "浓缩咖啡", "柠檬气泡美式"]),
  ...brandedDrinks("M Stand", "咖啡", "☕", "#292929", ["椰子冰咖", "燕麦拿铁", "黄油啤酒咖啡", "经典拿铁", "澳白", "冰美式", "热美式", "冷萃", "Dirty", "香草拿铁", "榛果拿铁", "卡布奇诺", "摩卡", "浓缩咖啡", "橙香美式"]),
  ...brandedDrinks("代数学家咖啡", "咖啡", "☕", "#56655f", ["桂花拿铁", "黑糖拿铁", "经典拿铁", "燕麦拿铁", "香草拿铁", "榛果拿铁", "经典美式", "加浓美式", "冰美式", "澳白", "冷萃", "Dirty", "卡布奇诺", "摩卡", "浓缩咖啡"]),
  ...brandedDrinks("麦咖啡", "咖啡", "☕", "#c7352a", ["鲜煮咖啡", "经典拿铁", "燕麦拿铁", "香草拿铁", "榛果拿铁", "美式咖啡", "冰美式", "冰咖啡", "卡布奇诺", "摩卡", "焦糖玛奇朵", "浓缩咖啡", "双份浓缩", "澳白", "椰香拿铁"]),
  ...brandedDrinks("KCOFFEE", "咖啡", "☕", "#a92c28", ["经典拿铁", "生椰拿铁", "燕麦拿铁", "厚乳拿铁", "香草拿铁", "榛果拿铁", "美式咖啡", "冰美式", "加浓美式", "橙香美式", "冰咖啡", "澳白", "卡布奇诺", "摩卡", "焦糖玛奇朵"]),
  ...brandedDrinks("茶百道咖啡", "咖啡", "🐼", "#d79222", ["鲜萃拿铁", "生椰拿铁", "茉莉咖啡", "茉莉拿铁", "厚乳拿铁", "燕麦拿铁", "经典拿铁", "橙香美式", "经典美式", "加浓美式", "柠檬美式", "椰青美式", "澳白", "摩卡", "冷萃咖啡"]),
  ...brandedDrinks("古茗咖啡", "咖啡", "🧋", "#95372f", ["生椰拿铁", "云朵拿铁", "茉莉拿铁", "抹茶咖啡", "经典拿铁", "厚乳拿铁", "燕麦拿铁", "香草拿铁", "经典美式", "加浓美式", "橙C美式", "柠檬美式", "澳白", "摩卡", "冷萃咖啡"]),
];

const foodFilters = ["随便", "家常菜", "米饭套餐", "面食", "粉类", "火锅冒菜", "烧烤", "炸物小吃", "饼类早餐", "包子饺子", "鸡鸭鹅", "牛羊肉", "鱼虾海鲜", "粥汤炖品", "地方小吃", "快餐西餐", "日韩料理", "轻食素食", "甜品糖水"];
const foodCategories = foodFilters.slice(1);

const reminders = [
  "做选择不必每次都很完美。\n有时候，选了就会变成好答案。",
  "第一眼想吃的那个，\n往往就是肚子偷偷给出的答案。",
  "今天不用追求最优解，\n吃得开心就是满分答案。",
  "纠结太久会饿，\n先吃一口，世界就清楚了。",
  "随机不是草率，\n是给生活留一点小惊喜。",
  "别把一顿饭想得太难，\n好好吃饭本身就是一件好事。",
  "如果抽到时你有一点失望，\n那你心里其实已经有答案了。",
  "允许今天随便一点，\n也允许快乐来得简单一点。",
  "选定之后就向前走，\n好味道常常藏在决定之后。",
  "这一杯不一定最完美，\n但可能刚好最适合现在的你。",
  "生活已经有很多大决定，\n吃什么就交给小小的运气吧。",
  "认真工作，也要认真吃饭。\n你的胃值得一份明确的偏爱。",
];

type OptionManagerProps = {
  open: boolean;
  initialTab: ManagerTab;
  foods: Option[];
  drinks: Option[];
  foodCategories: string[];
  onClose: () => void;
  onAdd: (input: AddOptionInput) => Promise<AddOptionResult>;
  onUpdate: (option: Option, input: AddOptionInput) => Promise<AddOptionResult>;
  onRemove: (option: Option) => AddOptionResult;
  onBulkRemove: (options: Option[]) => AddOptionResult;
  onReset: () => AddOptionResult;
};

type ManagerChoiceProps = {
  value: string;
  options: string[];
  onChange: (value: string) => void;
  ariaLabel: string;
  className?: string;
  disabled?: boolean;
};

function ManagerChoice({ value, options, onChange, ariaLabel, className = "", disabled = false }: ManagerChoiceProps) {
  const [open, setOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<{ left: number; top?: number; bottom?: number; width: number; maxHeight: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const initialFocusIndex = useRef(0);
  const menuId = useId();
  const triggerId = `${menuId}-trigger`;

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const margin = 14;
    const gap = 8;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const width = Math.min(360, viewportWidth - margin * 2);
    const alignedLeft = className.includes("option-add-choice") ? rect.left : rect.right - width;
    const left = Math.min(Math.max(margin, alignedLeft), viewportWidth - width - margin);
    const roomBelow = viewportHeight - rect.bottom - gap - margin;
    const roomAbove = rect.top - gap - margin;
    const openAbove = roomBelow < 190 && roomAbove > roomBelow;
    const availableHeight = openAbove ? roomAbove : roomBelow;
    const maxHeight = Math.min(280, Math.max(104, availableHeight), viewportHeight * 0.44);

    setMenuPosition(openAbove
      ? { left, bottom: viewportHeight - rect.top + gap, width, maxHeight }
      : { left, top: rect.bottom + gap, width, maxHeight });
  }, [className]);

  const focusOption = useCallback((index: number) => {
    if (!options.length) return;
    const normalizedIndex = (index + options.length) % options.length;
    const option = optionRefs.current[normalizedIndex];
    option?.focus();
    option?.scrollIntoView({ block: "nearest" });
  }, [options]);

  function openMenu(index = Math.max(0, options.indexOf(value))) {
    initialFocusIndex.current = index;
    updateMenuPosition();
    setOpen(true);
  }

  function closeAndFocusTrigger() {
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  }

  function moveFocusFromTrigger(backward: boolean) {
    const dialog = rootRef.current?.closest<HTMLElement>('[role="dialog"]');
    if (!dialog || !triggerRef.current) return;
    const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    )).filter((element) => element.offsetParent !== null);
    const currentIndex = focusable.indexOf(triggerRef.current);
    const next = focusable[currentIndex + (backward ? -1 : 1)];
    setOpen(false);
    requestAnimationFrame(() => next?.focus());
  }

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const reposition = () => updateMenuPosition();
    document.addEventListener("pointerdown", closeOutside);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    const frame = requestAnimationFrame(() => focusOption(initialFocusIndex.current));
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", closeOutside);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open, focusOption, updateMenuPosition]);

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!open) {
      if ((event.key === "ArrowDown" || event.key === "ArrowUp") && event.target === triggerRef.current) {
        event.preventDefault();
        event.stopPropagation();
        openMenu(Math.max(0, options.indexOf(value)));
      }
      return;
    }

    const activeIndex = optionRefs.current.findIndex((option) => option === document.activeElement);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAndFocusTrigger();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      focusOption(activeIndex + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusOption(activeIndex - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusOption(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusOption(options.length - 1);
    } else if (event.key === "Tab") {
      event.preventDefault();
      moveFocusFromTrigger(event.shiftKey);
    } else if (event.key.length === 1 && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const searchFrom = activeIndex < 0 ? 0 : activeIndex + 1;
      const key = event.key.toLocaleLowerCase("zh-CN");
      const matchOffset = [...options.slice(searchFrom), ...options.slice(0, searchFrom)]
        .findIndex((option) => option.toLocaleLowerCase("zh-CN").startsWith(key));
      if (matchOffset >= 0) {
        event.preventDefault();
        focusOption((searchFrom + matchOffset) % options.length);
      }
    }
  }

  return (
    <div className={`manager-choice ${className}`} ref={rootRef} onKeyDown={handleKeyDown}>
      <button
        ref={triggerRef}
        id={triggerId}
        className="manager-choice-trigger"
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-controls={open ? menuId : undefined}
        aria-expanded={open}
        aria-label={`${ariaLabel}，当前为${value}`}
        onClick={() => open ? closeAndFocusTrigger() : openMenu()}
      >
        <span>{value}</span>
        <i aria-hidden="true">⌄</i>
      </button>
      {open && menuPosition && createPortal(
        <div
          ref={menuRef}
          id={menuId}
          className={`manager-choice-menu ${className}`}
          role="menu"
          aria-labelledby={triggerId}
          style={menuPosition}
        >
          {options.map((option, index) => (
            <button
              key={option}
              ref={(element) => { optionRefs.current[index] = element; }}
              type="button"
              role="menuitemradio"
              aria-checked={value === option}
              tabIndex={-1}
              className={value === option ? "selected" : ""}
              onClick={() => {
                onChange(option);
                closeAndFocusTrigger();
              }}
            >
              <span>{option}</span>
              {value === option && <i aria-hidden="true">✓</i>}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}

function OptionRowAction({ label, tone, disabled, ariaLabel, onClick }: {
  label: "编辑" | "删除";
  tone: "edit" | "delete";
  disabled: boolean;
  ariaLabel: string;
  onClick: () => void;
}) {
  return (
    <button className={`option-row-action ${tone}`} type="button" disabled={disabled} onClick={onClick} aria-label={ariaLabel}>
      <span data-label={label}>{label}</span>
      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={4} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
      </svg>
    </button>
  );
}

function OptionManager({ open, initialTab, foods, drinks, foodCategories, onClose, onAdd, onUpdate, onRemove, onBulkRemove, onReset }: OptionManagerProps) {
  const [tab, setTab] = useState<ManagerTab>("food");
  const [query, setQuery] = useState("");
  const [groupFilter, setGroupFilter] = useState("全部");
  const [newName, setNewName] = useState("");
  const [newGroup, setNewGroup] = useState(foodCategories[0] ?? "家常菜");
  const [newEmoji, setNewEmoji] = useState("");
  const [newImageBlob, setNewImageBlob] = useState<Blob | undefined>();
  const [existingImageId, setExistingImageId] = useState<string | undefined>();
  const [newImagePreview, setNewImagePreview] = useState("");
  const [newImageName, setNewImageName] = useState("");
  const [editingOption, setEditingOption] = useState<Option | null>(null);
  const [batchMode, setBatchMode] = useState(false);
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([]);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [imageProcessing, setImageProcessing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState("");
  const imagePreviewRef = useRef("");
  const imagePreviewOwnedRef = useRef(false);
  const uploadRequestRef = useRef(0);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const moreIconsButtonRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const imageInputId = useId();

  const clearDraftImage = useCallback(() => {
    if (imagePreviewRef.current && imagePreviewOwnedRef.current) URL.revokeObjectURL(imagePreviewRef.current);
    imagePreviewRef.current = "";
    imagePreviewOwnedRef.current = false;
    setNewImageBlob(undefined);
    setExistingImageId(undefined);
    setNewImagePreview("");
    setNewImageName("");
    if (imageInputRef.current) imageInputRef.current.value = "";
  }, []);

  const resetDraftVisual = useCallback(() => {
    uploadRequestRef.current += 1;
    clearDraftImage();
    setNewEmoji("");
    setIconPickerOpen(false);
    setImageProcessing(false);
  }, [clearDraftImage]);

  const cancelEditing = useCallback((announce = true) => {
    const previousName = editingOption?.name;
    setEditingOption(null);
    setNewName("");
    setNewGroup(tab === "food" ? foodCategories[0] ?? "家常菜" : "");
    resetDraftVisual();
    if (announce && previousName) setNotice(`已取消编辑“${previousName}”`);
  }, [editingOption, foodCategories, resetDraftVisual, tab]);

  const handleClose = useCallback(() => {
    if (adding) return;
    resetDraftVisual();
    setEditingOption(null);
    setBatchMode(false);
    setSelectedOptionIds([]);
    onClose();
  }, [adding, onClose, resetDraftVisual]);

  useEffect(() => () => {
    if (imagePreviewRef.current && imagePreviewOwnedRef.current) URL.revokeObjectURL(imagePreviewRef.current);
  }, []);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (iconPickerOpen) {
        event.preventDefault();
        event.stopPropagation();
        setIconPickerOpen(false);
        requestAnimationFrame(() => moreIconsButtonRef.current?.focus());
        return;
      }
      if (editingOption) {
        event.preventDefault();
        event.stopPropagation();
        cancelEditing();
        return;
      }
      if (batchMode) {
        event.preventDefault();
        event.stopPropagation();
        setBatchMode(false);
        setSelectedOptionIds([]);
        setNotice("已退出批量管理");
        return;
      }
      handleClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [open, handleClose, iconPickerOpen, editingOption, batchMode, cancelEditing]);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setQuery("");
    setGroupFilter("全部");
    setNewName("");
    setNewGroup(initialTab === "food" ? foodCategories[0] ?? "家常菜" : "");
    setEditingOption(null);
    setBatchMode(false);
    setSelectedOptionIds([]);
    resetDraftVisual();
    setNotice("");
  }, [open, initialTab, foodCategories, resetDraftVisual]);

  const tabOptions = useMemo(() => {
    if (tab === "food") return foods;
    return drinks.filter((option) => option.kind === tab);
  }, [tab, foods, drinks]);

  const groups = useMemo(() => Array.from(new Set(tabOptions.map((option) => (
    tab === "food" ? option.tags[0] : option.brand
  )).filter(Boolean) as string[])), [tab, tabOptions]);

  const suggestedEmoji = useMemo(() => {
    if (tab === "food") return foods.find((option) => option.tags.includes(newGroup))?.emoji ?? "🍽️";
    return drinkEmoji(newName, tab);
  }, [tab, foods, newGroup, newName]);
  const activeEmoji = newEmoji || suggestedEmoji;
  const iconOptions = ICON_LIBRARY[tab];

  useEffect(() => {
    if (groupFilter !== "全部" && !groups.includes(groupFilter)) setGroupFilter("全部");
  }, [groupFilter, groups]);

  const visibleOptions = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase("zh-CN");
    return tabOptions.filter((option) => {
      const group = tab === "food" ? option.tags[0] : option.brand;
      const matchesGroup = groupFilter === "全部" || group === groupFilter;
      const matchesQuery = !keyword || `${option.name} ${group ?? ""}`.toLocaleLowerCase("zh-CN").includes(keyword);
      return matchesGroup && matchesQuery;
    });
  }, [tab, tabOptions, groupFilter, query]);
  const selectedOptionSet = useMemo(() => new Set(selectedOptionIds), [selectedOptionIds]);
  const allVisibleSelected = visibleOptions.length > 0 && visibleOptions.every((option) => selectedOptionSet.has(optionIdentity(option)));

  function switchTab(next: ManagerTab) {
    if (adding || imageProcessing) return;
    setTab(next);
    setQuery("");
    setGroupFilter("全部");
    setNewName("");
    setNewGroup(next === "food" ? foodCategories[0] ?? "家常菜" : "");
    setEditingOption(null);
    setBatchMode(false);
    setSelectedOptionIds([]);
    resetDraftVisual();
    setNotice("");
  }

  function beginEdit(option: Option) {
    if (adding || imageProcessing) return;
    resetDraftVisual();
    setEditingOption(option);
    setNewName(option.name);
    setNewGroup(tab === "food" ? option.tags[0] ?? foodCategories[0] ?? "家常菜" : option.brand ?? "");
    setNewEmoji(option.emoji);
    setNotice(`正在编辑“${option.name}”`);

    if (option.imageId) {
      const requestId = uploadRequestRef.current + 1;
      uploadRequestRef.current = requestId;
      setExistingImageId(option.imageId);
      setImageProcessing(true);
      loadOptionImage(option.imageId)
        .then((url) => {
          if (uploadRequestRef.current !== requestId || !url) return;
          imagePreviewRef.current = url;
          imagePreviewOwnedRef.current = false;
          setNewImagePreview(url);
          setNewImageName("当前配图");
        })
        .catch(() => {
          if (uploadRequestRef.current === requestId) setNotice(`正在编辑“${option.name}”，原配图暂时无法预览`);
        })
        .finally(() => {
          if (uploadRequestRef.current === requestId) setImageProcessing(false);
        });
    }

    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    });
  }

  function selectEmoji(emoji: string) {
    clearDraftImage();
    setNewEmoji(emoji);
    setNotice(emoji ? `已选择 ${emoji} 图标` : "已切换为智能匹配图标");
  }

  async function handleImageUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const requestId = uploadRequestRef.current + 1;
    uploadRequestRef.current = requestId;
    setImageProcessing(true);
    setNotice("正在裁剪并压缩图片…");
    try {
      const blob = await prepareOptionImage(file);
      if (uploadRequestRef.current !== requestId) return;
      const previewUrl = URL.createObjectURL(blob);
      clearDraftImage();
      imagePreviewRef.current = previewUrl;
      imagePreviewOwnedRef.current = true;
      setNewImageBlob(blob);
      setNewImagePreview(previewUrl);
      setNewImageName(file.name);
      setIconPickerOpen(false);
      setNotice("图片已准备好，添加后会保存在当前设备");
    } catch (error) {
      if (uploadRequestRef.current === requestId) setNotice(error instanceof Error ? error.message : "图片处理失败，请换一张再试");
    } finally {
      if (uploadRequestRef.current === requestId) setImageProcessing(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (adding || imageProcessing) return;
    setAdding(true);
    try {
      const input = { tab, name: newName, group: newGroup, emoji: activeEmoji, imageBlob: newImageBlob, existingImageId, visualCustomized: Boolean(newEmoji || newImageBlob || existingImageId) };
      const result = editingOption ? await onUpdate(editingOption, input) : await onAdd(input);
      setNotice(result.message);
      if (result.ok) {
        setEditingOption(null);
        setNewName("");
        setNewGroup(tab === "food" ? foodCategories[0] ?? "家常菜" : "");
        resetDraftVisual();
      }
    } finally {
      setAdding(false);
    }
  }

  function handleReset() {
    if (adding) return;
    if (!window.confirm("恢复所有内置选项的删除和修改？你自行添加的内容会继续保留。")) return;
    const result = onReset();
    setNotice(result.message);
    if (result.ok) {
      setGroupFilter("全部");
      setQuery("");
      setEditingOption(null);
      setBatchMode(false);
      setSelectedOptionIds([]);
      setNewName("");
      setNewGroup(tab === "food" ? foodCategories[0] ?? "家常菜" : "");
      resetDraftVisual();
    }
  }

  function handleRemove(option: Option) {
    if (adding || imageProcessing) return;
    const result = onRemove(option);
    setNotice(result.message);
    if (result.ok && editingOption && optionIdentity(editingOption) === optionIdentity(option)) {
      setEditingOption(null);
      setNewName("");
      setNewGroup(tab === "food" ? foodCategories[0] ?? "家常菜" : "");
      resetDraftVisual();
    }
  }

  function toggleBatchMode() {
    if (adding || imageProcessing) return;
    if (batchMode) {
      setBatchMode(false);
      setSelectedOptionIds([]);
      setNotice("已退出批量管理");
      return;
    }
    cancelEditing(false);
    setBatchMode(true);
    setSelectedOptionIds([]);
    setNotice("请选择要删除的选项，可先搜索或筛选后全选当前结果");
  }

  function toggleOptionSelection(option: Option) {
    const identity = optionIdentity(option);
    setSelectedOptionIds((current) => current.includes(identity)
      ? current.filter((item) => item !== identity)
      : [...current, identity]);
  }

  function toggleAllVisible() {
    const visibleIds = visibleOptions.map(optionIdentity);
    setSelectedOptionIds((current) => {
      if (visibleIds.every((identity) => current.includes(identity))) {
        return current.filter((identity) => !visibleIds.includes(identity));
      }
      return Array.from(new Set([...current, ...visibleIds]));
    });
  }

  function handleBulkRemove() {
    if (!selectedOptionIds.length || adding || imageProcessing) return;
    const selected = tabOptions.filter((option) => selectedOptionSet.has(optionIdentity(option)));
    if (!selected.length) {
      setSelectedOptionIds([]);
      setNotice("没有可删除的选项，请重新选择");
      return;
    }
    if (!window.confirm(`确定删除选中的 ${selected.length} 个选项吗？内置选项之后可以通过“恢复默认”找回。`)) return;
    const result = onBulkRemove(selected);
    setNotice(result.message);
    if (result.ok) {
      setSelectedOptionIds([]);
      setBatchMode(false);
    }
  }

  if (!open) return null;

  const teaCount = drinks.filter((option) => option.kind === "奶茶").length;
  const coffeeCount = drinks.filter((option) => option.kind === "咖啡").length;

  return (
    <div className="option-manager-backdrop" onMouseDown={handleClose}>
      <section className="option-manager-panel" role="dialog" aria-modal="true" aria-labelledby="option-manager-title" onMouseDown={(event) => event.stopPropagation()}>
        <header className="option-manager-head">
          <div>
            <span className="option-manager-kicker">我的随机池</span>
            <h2 id="option-manager-title">全部选项管理</h2>
            <p>已有内容都列在这里，增删编辑后会立即参与下一次随机。</p>
          </div>
          <button className="option-manager-close" type="button" onClick={handleClose} aria-label="关闭全部选项管理" disabled={adding}>×</button>
        </header>

        <div className="option-manager-tabs" role="tablist" aria-label="选项类型">
          <button type="button" role="tab" aria-selected={tab === "food"} className={tab === "food" ? "active" : ""} onClick={() => switchTab("food")} disabled={adding || imageProcessing}>菜品 <b>{foods.length}</b></button>
          <button type="button" role="tab" aria-selected={tab === "奶茶"} className={tab === "奶茶" ? "active" : ""} onClick={() => switchTab("奶茶")} disabled={adding || imageProcessing}>奶茶 <b>{teaCount}</b></button>
          <button type="button" role="tab" aria-selected={tab === "咖啡"} className={tab === "咖啡" ? "active" : ""} onClick={() => switchTab("咖啡")} disabled={adding || imageProcessing}>咖啡 <b>{coffeeCount}</b></button>
        </div>

        <div className="option-manager-scroll">
          <form ref={formRef} className={`option-add-form${editingOption ? " is-editing" : ""}`} onSubmit={handleSubmit}>
            <div className="option-add-copy">
              <div className="option-add-copy-title">
                <b>{editingOption ? `正在编辑 · ${editingOption.name}` : "添加一个新选项"}</b>
                {editingOption && <em>{editingOption.customId ? "自定义" : "内置"}</em>}
              </div>
              <span>{editingOption ? "修改名称、分类/品牌或图标后保存" : tab === "food" ? "选择大类后填写菜名" : `填写${tab}名称和品牌`}</span>
            </div>
            <label>
              <span>{tab === "food" ? "菜品名称" : `${tab}名称`}</span>
              <input ref={nameInputRef} value={newName} onChange={(event) => setNewName(event.target.value)} maxLength={36} disabled={adding || imageProcessing} placeholder={tab === "food" ? "例如：妈妈牌红烧肉" : "例如：桂花拿铁"} />
            </label>
            {tab === "food" ? (
              <div className="option-add-field">
                <span>所属大类</span>
                <ManagerChoice
                  value={newGroup}
                  options={foodCategories}
                  onChange={setNewGroup}
                  ariaLabel="选择所属大类"
                  className="option-add-choice"
                  disabled={adding || imageProcessing}
                />
              </div>
            ) : (
              <label>
                <span>品牌名称</span>
                <input value={newGroup} onChange={(event) => setNewGroup(event.target.value)} maxLength={28} disabled={adding || imageProcessing} placeholder="例如：瑞幸咖啡" list={`manager-${tab}-brands`} />
              </label>
            )}
            {tab !== "food" && (
              <datalist id={`manager-${tab}-brands`}>
                {groups.map((group) => <option key={group} value={group} />)}
              </datalist>
            )}
            <fieldset className="option-visual-field" disabled={imageProcessing || adding}>
              <legend>图标或配图</legend>
              <div className="option-visual-picker-row">
                <div className={`option-visual-preview${newImagePreview ? " has-image" : ""}`}>
                  {imageProcessing ? (
                    <span className="option-image-loading" aria-hidden="true">···</span>
                  ) : newImagePreview ? (
                    <img src={newImagePreview} alt={`${newName || "新选项"}的图片预览`} />
                  ) : (
                    <span aria-hidden="true">{activeEmoji}</span>
                  )}
                </div>
                <div className="option-visual-summary">
                  <b>{newImagePreview ? "自定义配图" : newEmoji ? "已选图标" : "智能匹配"}</b>
                  <small>{newImageName || (newEmoji ? "也可以换成自己的图片" : "会根据类型自动推荐")}</small>
                </div>
                <div className="option-quick-icons" role="group" aria-label="常用图标">
                  <button type="button" className={!newImagePreview && !newEmoji ? "selected automatic" : "automatic"} aria-pressed={!newImagePreview && !newEmoji} onClick={() => selectEmoji("")} aria-label="使用智能匹配图标">✦</button>
                  <button ref={moreIconsButtonRef} className="option-more-icons" type="button" aria-expanded={iconPickerOpen} aria-controls={`${imageInputId}-icon-library`} onClick={() => setIconPickerOpen((current) => !current)}>{iconPickerOpen ? "收起" : "更多"}</button>
                  {iconOptions.slice(0, 7).map((emoji) => (
                    <button key={emoji} type="button" className={!newImagePreview && newEmoji === emoji ? "selected" : ""} aria-pressed={!newImagePreview && newEmoji === emoji} onClick={() => selectEmoji(emoji)} aria-label={`使用${emoji}图标`}>{emoji}</button>
                  ))}
                </div>
                <div className="option-image-actions">
                  <input ref={imageInputRef} className="visually-hidden" id={imageInputId} type="file" accept="image/png,image/jpeg,image/webp" aria-describedby={`${imageInputId}-hint`} onChange={handleImageUpload} />
                  <label className="option-upload-label" htmlFor={imageInputId}>{imageProcessing ? "处理中…" : newImagePreview ? "更换配图" : "自行配图"}</label>
                  {newImagePreview && <button type="button" onClick={() => { clearDraftImage(); setNotice("已移除配图，恢复使用图标"); requestAnimationFrame(() => imageInputRef.current?.focus()); }}>移除</button>}
                  <small id={`${imageInputId}-hint`}>JPG / PNG / WebP · 6MB 内</small>
                </div>
              </div>
              {iconPickerOpen && (
                <div className="option-icon-library" id={`${imageInputId}-icon-library`}>
                  <div><b>选择一个喜欢的图标</b><span>共 {iconOptions.length} 个</span></div>
                  <div className="option-icon-grid" role="group" aria-label={`${tab === "food" ? "菜品" : tab}图标库`}>
                    <button type="button" className={!newImagePreview && !newEmoji ? "selected automatic" : "automatic"} aria-pressed={!newImagePreview && !newEmoji} onClick={() => selectEmoji("")}><span>✦</span><small>智能</small></button>
                    {iconOptions.map((emoji) => (
                      <button key={emoji} type="button" className={!newImagePreview && newEmoji === emoji ? "selected" : ""} aria-pressed={!newImagePreview && newEmoji === emoji} onClick={() => selectEmoji(emoji)} aria-label={`使用${emoji}图标`}><span aria-hidden="true">{emoji}</span></button>
                    ))}
                  </div>
                </div>
              )}
            </fieldset>
            <div className="option-submit-row">
              <button className="option-add-button" type="submit" disabled={imageProcessing || adding}>{adding ? editingOption ? "正在保存…" : "正在添加…" : editingOption ? "保存修改" : "＋ 添加"}</button>
              {editingOption && <button className="option-cancel-button" type="button" disabled={imageProcessing || adding} onClick={() => cancelEditing()}>取消编辑</button>}
            </div>
          </form>
          <div className="option-manager-notice" aria-live="polite">{notice}</div>

          <div className="option-list-tools">
            <label className="option-search">
              <span aria-hidden="true">⌕</span>
              <input autoFocus type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索名称或品牌" aria-label="搜索已有选项" />
            </label>
            <ManagerChoice
              key={`filter-${tab}`}
              value={groupFilter}
              options={["全部", ...groups]}
              onChange={setGroupFilter}
              ariaLabel={tab === "food" ? "按大类筛选" : "按品牌筛选"}
              className="option-filter-choice"
            />
            <span className="option-visible-count">显示 {visibleOptions.length} 项</span>
            <button className={`option-batch-toggle${batchMode ? " active" : ""}`} type="button" aria-pressed={batchMode} onClick={toggleBatchMode} disabled={adding || imageProcessing}>
              <span aria-hidden="true">{batchMode ? "×" : "✓"}</span>{batchMode ? "退出批量" : "批量删除"}
            </button>
          </div>

          {batchMode && (
            <div className="option-batch-bar" role="group" aria-label="批量删除工具">
              <button type="button" className="option-batch-select-all" onClick={toggleAllVisible} disabled={!visibleOptions.length}>{allVisibleSelected ? "取消全选当前" : "全选当前结果"}</button>
              <span>已选 <b>{selectedOptionIds.length}</b> 项</span>
              <button type="button" className="option-batch-delete" onClick={handleBulkRemove} disabled={!selectedOptionIds.length}>删除选中</button>
            </div>
          )}

          {visibleOptions.length ? (
            <div className="option-item-grid" role="list">
              {visibleOptions.map((option) => {
                const group = tab === "food" ? option.tags[0] : option.brand;
                const identity = optionIdentity(option);
                const selected = selectedOptionSet.has(identity);
                return (
                  <article className={`option-item${editingOption && optionIdentity(editingOption) === identity ? " is-editing" : ""}${batchMode ? " batch-mode" : ""}${selected ? " is-selected" : ""}`} key={identity} role="listitem">
                    {batchMode && (
                      <button className="option-select-toggle" type="button" aria-pressed={selected} aria-label={`${selected ? "取消选择" : "选择"}${option.name}`} onClick={() => toggleOptionSelection(option)}>
                        <span aria-hidden="true">✓</span>
                      </button>
                    )}
                    <OptionVisual option={option} className="option-item-visual" />
                    <div><b>{option.name}</b><small>{group}{option.customId ? " · 自定义" : option.isEdited ? " · 内置 · 已修改" : " · 内置"}{editingOption && optionIdentity(editingOption) === optionIdentity(option) ? " · 编辑中" : ""}</small></div>
                    {!batchMode && (
                      <div className="option-item-actions">
                        <OptionRowAction label="编辑" tone="edit" disabled={adding || imageProcessing} ariaLabel={`编辑${option.name}`} onClick={() => beginEdit(option)} />
                        <OptionRowAction label="删除" tone="delete" disabled={adding || imageProcessing} ariaLabel={`删除${option.name}`} onClick={() => handleRemove(option)} />
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="option-list-empty"><span>⌕</span><b>没有找到匹配选项</b><p>换个关键词，或在上方添加一个新的。</p></div>
          )}
        </div>

        <footer className="option-manager-footer">
          <span>修改仅保存在当前设备</span>
          <button type="button" onClick={handleReset} disabled={adding}>恢复默认</button>
        </footer>
      </section>
    </div>
  );
}

export default function Home() {
  const [mode, setMode] = useState<Mode>("food");
  const [filter, setFilter] = useState("随便");
  const [drinkZone, setDrinkZone] = useState<"奶茶" | "咖啡">("奶茶");
  const [result, setResult] = useState<Option | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [reminderIndex, setReminderIndex] = useState(0);
  const [celebration, setCelebration] = useState(0);
  const [foodCategoryOpen, setFoodCategoryOpen] = useState(false);
  const [drinkBrandOpen, setDrinkBrandOpen] = useState(false);
  const [optionManagerOpen, setOptionManagerOpen] = useState(false);
  const [customOptions, setCustomOptions] = useState<Option[]>([]);
  const [removedOptionKeys, setRemovedOptionKeys] = useState<string[]>([]);
  const [builtinEdits, setBuiltinEdits] = useState<BuiltinEdit[]>([]);
  const [optionStoreReady, setOptionStoreReady] = useState(false);

  useEffect(() => () => clearOptionImageCache(), []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("pick-one-history");
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<HistoryItem>[];
        setHistory(parsed.filter((item) => item.name && item.emoji).map((item) => ({
          name: item.name!,
          emoji: item.emoji!,
          timestamp: item.timestamp ?? 0,
          kind: item.kind ?? "较早选择",
          brand: item.brand,
        })));
      }
    } catch {}
    try {
      const savedSettings = localStorage.getItem(OPTION_SETTINGS_KEY);
      if (savedSettings) {
        const parsed = JSON.parse(savedSettings) as { custom?: Partial<Option>[]; removed?: unknown[]; edits?: Partial<BuiltinEdit>[] };
        if (Array.isArray(parsed.custom)) {
          setCustomOptions(parsed.custom.map(normalizeCustomOption).filter((option): option is Option => Boolean(option)));
        }
        if (Array.isArray(parsed.removed)) {
          setRemovedOptionKeys(parsed.removed.filter((key): key is string => typeof key === "string"));
        }
        if (Array.isArray(parsed.edits)) {
          setBuiltinEdits(parsed.edits.map(normalizeBuiltinEdit).filter((edit): edit is BuiltinEdit => Boolean(edit)));
        }
      }
    } catch {}
    setOptionStoreReady(true);
  }, []);

  useEffect(() => {
    if (!optionStoreReady) return;
    try {
      localStorage.setItem(OPTION_SETTINGS_KEY, JSON.stringify({ custom: customOptions, removed: removedOptionKeys, edits: builtinEdits }));
    } catch {}
  }, [customOptions, removedOptionKeys, builtinEdits, optionStoreReady]);

  const removedSet = useMemo(() => new Set(removedOptionKeys), [removedOptionKeys]);
  const builtinEditMap = useMemo(() => new Map(builtinEdits.map((edit) => [edit.builtinKey, edit])), [builtinEdits]);

  const availableFoodOptions = useMemo(() => [
    ...newestCustomOptions(customOptions.filter((option) => !option.kind)),
    ...foodOptions
      .filter((option) => !removedSet.has(option.builtinKey ?? optionKey(option)))
      .map((option) => applyBuiltinEdit(option, builtinEditMap.get(option.builtinKey ?? optionKey(option)))),
  ], [customOptions, removedSet, builtinEditMap]);

  const availableDrinkOptions = useMemo(() => [
    ...newestCustomOptions(customOptions.filter((option) => Boolean(option.kind))),
    ...drinkOptions
      .filter((option) => !removedSet.has(option.builtinKey ?? optionKey(option)))
      .map((option) => applyBuiltinEdit(option, builtinEditMap.get(option.builtinKey ?? optionKey(option)))),
  ], [customOptions, removedSet, builtinEditMap]);

  const activeFoodFilters = useMemo(() => [
    "随便",
    ...foodCategories.filter((category) => availableFoodOptions.some((option) => option.tags.includes(category))),
  ], [availableFoodOptions]);

  const activeFilters = useMemo(() => {
    if (mode === "food") return activeFoodFilters;
    const brands = availableDrinkOptions.filter((item) => item.kind === drinkZone).map((item) => item.brand).filter(Boolean) as string[];
    return ["随便", ...Array.from(new Set(brands))];
  }, [mode, drinkZone, activeFoodFilters, availableDrinkOptions]);

  const pool = useMemo(() => {
    if (mode === "food") return filter === "随便" ? availableFoodOptions : availableFoodOptions.filter((item) => item.tags.includes(filter));
    const zoneOptions = availableDrinkOptions.filter((item) => item.kind === drinkZone);
    return filter === "随便" ? zoneOptions : zoneOptions.filter((item) => item.brand === filter);
  }, [mode, filter, drinkZone, availableFoodOptions, availableDrinkOptions]);

  useEffect(() => {
    if (filter !== "随便" && !activeFilters.includes(filter)) {
      setFilter("随便");
      setResult(null);
    }
  }, [filter, activeFilters]);

  function changeMode(next: Mode) {
    setMode(next);
    setFilter("随便");
    setResult(null);
    setFoodCategoryOpen(false);
    setDrinkBrandOpen(false);
  }

  function changeDrinkZone(next: "奶茶" | "咖啡") {
    setDrinkZone(next);
    setFilter("随便");
    setResult(null);
    setDrinkBrandOpen(false);
  }

  async function addManagedOption({ tab, name, group, emoji, imageBlob, visualCustomized }: AddOptionInput): Promise<AddOptionResult> {
    const cleanName = name.trim();
    const cleanGroup = group.trim();
    if (!cleanName) return { ok: false, message: "先填写一个名称" };
    if (!cleanGroup) return { ok: false, message: tab === "food" ? "请选择所属大类" : "请填写品牌名称" };

    let next: Option;
    if (tab === "food") {
      const reference = foodOptions.find((option) => option.tags.includes(cleanGroup));
      next = {
        name: cleanName,
        emoji: emoji || reference?.emoji || "🍽️",
        tags: [cleanGroup, "自定义"],
        note: `今天就吃${cleanName}，这是你亲手加进随机池的答案`,
        color: reference?.color ?? "#cf8585",
        customId: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        createdAt: Date.now(),
      };
    } else {
      const reference = drinkOptions.find((option) => option.kind === tab && option.brand === cleanGroup);
      next = {
        name: cleanName,
        emoji: emoji || drinkEmoji(cleanName, tab),
        tags: [tab, cleanGroup, "自定义"],
        note: `去${cleanGroup}点一杯${cleanName}，这是你加进随机池的答案`,
        color: reference?.color ?? "#c98783",
        brand: cleanGroup,
        kind: tab,
        customId: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        createdAt: Date.now(),
      };
    }

    const key = optionKey(next);
    const activeOptions = tab === "food" ? availableFoodOptions : availableDrinkOptions;
    if (activeOptions.some((option) => optionKey(option) === key)) {
      return { ok: false, message: `“${cleanName}”已经在这个分类里了` };
    }
    if (removedSet.has(key)) {
      const nextRemovedKeys = removedOptionKeys.filter((item) => item !== key);
      const persisted = persistOptionSettings(customOptions, nextRemovedKeys, builtinEdits);
      if (!persisted.ok) return persisted;
      setRemovedOptionKeys(nextRemovedKeys);
      return { ok: true, message: visualCustomized ? `已恢复内置“${cleanName}”，会继续使用原有图标` : `已重新启用“${cleanName}”` };
    }

    if (imageBlob) {
      try {
        next.imageId = await saveOptionImage(imageBlob);
      } catch {
        return { ok: false, message: "图片没能保存到当前设备，请重试或改用图标" };
      }
    }

    const nextCustomOptions = [next, ...customOptions];
    const persisted = persistOptionSettings(nextCustomOptions, removedOptionKeys, builtinEdits);
    if (!persisted.ok) {
      if (next.imageId) void deleteOptionImage(next.imageId).catch(() => {});
      return persisted;
    }
    setCustomOptions(nextCustomOptions);
    return { ok: true, message: `已添加“${cleanName}”，会参与下一次随机` };
  }

  async function updateManagedOption(original: Option, { tab, name, group, emoji, imageBlob, existingImageId }: AddOptionInput): Promise<AddOptionResult> {
    const cleanName = name.trim();
    const cleanGroup = group.trim();
    if (!cleanName) return { ok: false, message: "先填写一个名称" };
    if (!cleanGroup) return { ok: false, message: tab === "food" ? "请选择所属大类" : "请填写品牌名称" };

    const candidate: Option = tab === "food" ? {
      ...original,
      name: cleanName,
      emoji,
      tags: [cleanGroup, ...original.tags.slice(1)],
      brand: undefined,
      kind: undefined,
    } : {
      ...original,
      name: cleanName,
      emoji,
      tags: [tab, cleanGroup, ...original.tags.slice(2)],
      brand: cleanGroup,
      kind: tab,
    };
    const activeOptions = tab === "food" ? availableFoodOptions : availableDrinkOptions.filter((option) => option.kind === tab);
    const staticOptions = tab === "food" ? foodOptions : drinkOptions.filter((option) => option.kind === tab);
    const collidesWithActive = activeOptions.some((option) => optionIdentity(option) !== optionIdentity(original) && optionKey(option) === optionKey(candidate));
    const collidesWithBuiltin = staticOptions.some((option) => option.builtinKey !== original.builtinKey && optionKey(option) === optionKey(candidate));
    if (collidesWithActive || collidesWithBuiltin) {
      return { ok: false, message: `“${cleanName}”已经在这个分类里了` };
    }

    let nextImageId = existingImageId;
    let savedImageId: string | undefined;
    if (imageBlob) {
      try {
        savedImageId = await saveOptionImage(imageBlob);
        nextImageId = savedImageId;
      } catch {
        return { ok: false, message: "图片没能保存到当前设备，请重试或改用图标" };
      }
    }

    let nextCustomOptions = customOptions;
    let nextBuiltinEdits = builtinEdits;
    if (original.customId) {
      const updated: Option = tab === "food" ? {
        ...original,
        name: cleanName,
        emoji,
        imageId: nextImageId,
        tags: [cleanGroup, "自定义"],
        note: `今天就吃${cleanName}，这是你亲手加进随机池的答案`,
      } : {
        ...original,
        name: cleanName,
        emoji,
        imageId: nextImageId,
        tags: [tab, cleanGroup, "自定义"],
        note: `去${cleanGroup}点一杯${cleanName}，这是你加进随机池的答案`,
        brand: cleanGroup,
        kind: tab,
      };
      nextCustomOptions = customOptions.map((option) => option.customId === original.customId ? updated : option);
    } else {
      const builtinKey = original.builtinKey ?? optionKey(original);
      const base = [...foodOptions, ...drinkOptions].find((option) => option.builtinKey === builtinKey);
      const isDefault = Boolean(base)
        && cleanName === base!.name
        && cleanGroup === (base!.brand ?? base!.tags[0])
        && emoji === base!.emoji
        && !nextImageId;
      nextBuiltinEdits = isDefault
        ? builtinEdits.filter((edit) => edit.builtinKey !== builtinKey)
        : [...builtinEdits.filter((edit) => edit.builtinKey !== builtinKey), { builtinKey, name: cleanName, group: cleanGroup, emoji, imageId: nextImageId }];
    }

    const persisted = persistOptionSettings(nextCustomOptions, removedOptionKeys, nextBuiltinEdits);
    if (!persisted.ok) {
      if (savedImageId) void deleteOptionImage(savedImageId).catch(() => {});
      return persisted;
    }

    if (original.customId) setCustomOptions(nextCustomOptions);
    else setBuiltinEdits(nextBuiltinEdits);
    if (result && optionIdentity(result) === optionIdentity(original)) setResult(null);

    const oldImageId = original.imageId;
    if (oldImageId && oldImageId !== nextImageId && !referencedImageIds(nextCustomOptions, nextBuiltinEdits).has(oldImageId)) {
      void deleteOptionImage(oldImageId).catch(() => {});
    }
    return { ok: true, message: `已保存“${cleanName}”的修改` };
  }

  function removeManagedOption(option: Option): AddOptionResult {
    const identity = optionIdentity(option);
    if (option.customId) {
      const nextCustomOptions = customOptions.filter((item) => item.customId !== option.customId);
      const persisted = persistOptionSettings(nextCustomOptions, removedOptionKeys, builtinEdits);
      if (!persisted.ok) return persisted;
      setCustomOptions(nextCustomOptions);
      if (option.imageId && !referencedImageIds(nextCustomOptions, builtinEdits).has(option.imageId)) void deleteOptionImage(option.imageId).catch(() => {});
    } else {
      const key = option.builtinKey ?? optionKey(option);
      const nextRemovedKeys = removedOptionKeys.includes(key) ? removedOptionKeys : [...removedOptionKeys, key];
      const nextBuiltinEdits = builtinEdits.filter((edit) => edit.builtinKey !== key);
      const persisted = persistOptionSettings(customOptions, nextRemovedKeys, nextBuiltinEdits);
      if (!persisted.ok) return persisted;
      setRemovedOptionKeys(nextRemovedKeys);
      setBuiltinEdits(nextBuiltinEdits);
      if (option.imageId && !referencedImageIds(customOptions, nextBuiltinEdits).has(option.imageId)) void deleteOptionImage(option.imageId).catch(() => {});
    }
    if (result && optionIdentity(result) === identity) setResult(null);
    return { ok: true, message: `已删除“${option.name}”` };
  }

  function bulkRemoveManagedOptions(options: Option[]): AddOptionResult {
    const uniqueOptions = Array.from(new Map(options.map((option) => [optionIdentity(option), option])).values());
    if (!uniqueOptions.length) return { ok: false, message: "请先选择要删除的选项" };

    const customIds = new Set(uniqueOptions.flatMap((option) => option.customId ? [option.customId] : []));
    const builtinKeys = new Set(uniqueOptions.flatMap((option) => option.customId ? [] : [option.builtinKey ?? optionKey(option)]));
    const nextCustomOptions = customOptions.filter((option) => !option.customId || !customIds.has(option.customId));
    const nextRemovedKeys = Array.from(new Set([...removedOptionKeys, ...builtinKeys]));
    const nextBuiltinEdits = builtinEdits.filter((edit) => !builtinKeys.has(edit.builtinKey));
    const persisted = persistOptionSettings(nextCustomOptions, nextRemovedKeys, nextBuiltinEdits);
    if (!persisted.ok) return persisted;

    setCustomOptions(nextCustomOptions);
    setRemovedOptionKeys(nextRemovedKeys);
    setBuiltinEdits(nextBuiltinEdits);
    const retainedImages = referencedImageIds(nextCustomOptions, nextBuiltinEdits);
    new Set(uniqueOptions.flatMap((option) => option.imageId ? [option.imageId] : [])).forEach((imageId) => {
      if (!retainedImages.has(imageId)) void deleteOptionImage(imageId).catch(() => {});
    });
    if (result && uniqueOptions.some((option) => optionIdentity(option) === optionIdentity(result))) setResult(null);
    return { ok: true, message: `已批量删除 ${uniqueOptions.length} 个选项` };
  }

  function resetManagedOptions(): AddOptionResult {
    const persisted = persistOptionSettings(customOptions, [], []);
    if (!persisted.ok) return persisted;
    const retainedImages = referencedImageIds(customOptions, []);
    builtinEdits.forEach((edit) => {
      if (edit.imageId && !retainedImages.has(edit.imageId)) void deleteOptionImage(edit.imageId).catch(() => {});
    });
    setRemovedOptionKeys([]);
    setBuiltinEdits([]);
    setFilter("随便");
    setResult(null);
    return { ok: true, message: "已恢复所有内置选项和原始内容，自定义选项已保留" };
  }

  function pickOne() {
    if (spinning || pool.length === 0) return;
    setSpinning(true);
    let steps = 0;
    const timer = window.setInterval(() => {
      setResult(pool[Math.floor(Math.random() * pool.length)]);
      steps += 1;
      if (steps >= 12) {
        window.clearInterval(timer);
        const previous = result?.name;
        const candidates = pool.length > 1 ? pool.filter((item) => item.name !== previous) : pool;
        const winner = candidates[Math.floor(Math.random() * candidates.length)];
        setResult(winner);
        setSpinning(false);
        setCelebration((value) => value + 1);
        setReminderIndex((current) => (current + 1 + Math.floor(Math.random() * (reminders.length - 1))) % reminders.length);
        setHistory((current) => {
          const next: HistoryItem[] = [{
            name: winner.name,
            emoji: winner.emoji,
            timestamp: Date.now(),
            kind: mode === "food" ? filter === "随便" ? "随机美食" : filter : winner.kind ?? drinkZone,
            brand: winner.brand,
          }, ...current].slice(0, 100);
          localStorage.setItem("pick-one-history", JSON.stringify(next));
          return next;
        });
      }
    }, 70);
  }

  return (
    <main>
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />
      <div className="floaty floaty-one">✦</div>
      <div className="floaty floaty-two">●</div>
      <div className="floaty floaty-three">✦</div>
      <header className="topbar">
        <a className="brand" href="#top" aria-label="就这个首页">
          <span className="brand-mark">✦</span>
          <span>就这个</span>
        </a>
        <span className="tiny-note">把纠结交给运气</span>
      </header>

      <section className="hero" id="top">
        <div className="eyebrow"><span>今日份</span> 选择困难救星</div>
        <h1>别想了，<br /><em>就选这个。</em></h1>
        <p className="intro">吃什么、喝什么——世界上已经有太多选择，<br className="desktop-break" />这一题让我替你答。</p>

        <div className="picker-shell">
          <div className="mode-tabs" role="tablist" aria-label="选择类型">
            <button className={mode === "food" ? "active" : ""} onClick={() => changeMode("food")} role="tab" aria-selected={mode === "food"}>
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="1.5" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12h15m0 0l-6.75-6.75M19.5 12l-6.75 6.75" />
              </svg>
              <span className="tab-text">吃什么</span>
            </button>
            <button className={mode === "drink" ? "active" : ""} onClick={() => changeMode("drink")} role="tab" aria-selected={mode === "drink"}>
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="1.5" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12h15m0 0l-6.75-6.75M19.5 12l-6.75 6.75" />
              </svg>
              <span className="tab-text">喝什么</span>
            </button>
          </div>

          {mode === "drink" && (
            <div className="drink-switch-wrapper">
              <label className="drink-switch">
                <input
                  type="checkbox"
                  checked={drinkZone === "咖啡"}
                  onChange={(event) => changeDrinkZone(event.target.checked ? "咖啡" : "奶茶")}
                  aria-label="切换奶茶和咖啡"
                />
                <span className="drink-switch-label tea-label">奶茶</span>
                <span className="drink-switch-label coffee-label">咖啡</span>
              </label>
            </div>
          )}

          <div className="filter-area">
            <span className="filter-label">{mode === "food" ? "筛选范围" : "选择品牌"}</span>
            {mode === "food" ? (
              <div className="food-filter-controls">
                <button className={`filter-shortcut ${filter === "随便" ? "selected" : ""}`} onClick={() => { setFilter("随便"); setFoodCategoryOpen(false); }}>
                  <span>✦</span> 随便
                </button>
                <div className="category-dropdown">
                  <button className={`filter-shortcut category-trigger ${filter !== "随便" ? "selected" : ""}`} onClick={() => setFoodCategoryOpen((open) => !open)} aria-expanded={foodCategoryOpen} aria-haspopup="menu">
                    <span>▦</span> 大类{filter !== "随便" && <small>{filter}</small>}<i>{foodCategoryOpen ? "⌃" : "⌄"}</i>
                  </button>
                  {foodCategoryOpen && (
                    <div className="category-menu" role="menu" aria-label="美食大类">
                      <div className="category-menu-head"><b>想吃哪一类？</b><small>{activeFoodFilters.length - 1} 个大类</small></div>
                      <div className="category-grid">
                        {activeFoodFilters.slice(1).map((item) => (
                          <button key={item} className={filter === item ? "selected" : ""} onClick={() => { setFilter(item); setFoodCategoryOpen(false); }} role="menuitem">
                            {item}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="food-filter-controls drink-filter-controls">
                <button className={`filter-shortcut ${filter === "随便" ? "selected" : ""}`} onClick={() => { setFilter("随便"); setDrinkBrandOpen(false); }}>
                  <span>✦</span> 随机
                </button>
                <div className="category-dropdown">
                  <button className={`filter-shortcut category-trigger ${filter !== "随便" ? "selected" : ""}`} onClick={() => setDrinkBrandOpen((open) => !open)} aria-expanded={drinkBrandOpen} aria-haspopup="menu">
                    <span>◇</span> 品牌{filter !== "随便" && <small>{filter}</small>}<i>{drinkBrandOpen ? "⌃" : "⌄"}</i>
                  </button>
                  {drinkBrandOpen && (
                    <div className="category-menu brand-menu" role="menu" aria-label={`${drinkZone}品牌`}>
                      <div className="category-menu-head"><b>选择{drinkZone}品牌</b><small>{activeFilters.length - 1} 个品牌</small></div>
                      <div className="category-grid brand-grid">
                        {activeFilters.slice(1).map((item) => (
                          <button key={item} className={filter === item ? "selected" : ""} onClick={() => { setFilter(item); setDrinkBrandOpen(false); }} role="menuitem">
                            {item}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
          <div className="pool-toolbar">
            <div className="pool-count" aria-live="polite">
              <span>{mode === "food" ? "🍽️" : "🧋"}</span>
              {mode === "drink" && filter !== "随便" ? "当前品牌有 " : "当前有 "}<b>{pool.length}</b>{mode === "drink" ? " 款饮品参与随机" : " 个选项参与随机"}
            </div>
            <button className="option-manager-trigger" type="button" onClick={() => setOptionManagerOpen(true)} aria-haspopup="dialog" disabled={spinning}>
              <span>☷</span> 全部选项 <b>{availableFoodOptions.length + availableDrinkOptions.length}</b>
            </button>
          </div>

          <div key={celebration} className={`result-card ${result ? "has-result" : ""} ${spinning ? "is-spinning" : ""}`} style={result ? ({ "--accent": result.color } as React.CSSProperties) : undefined}>
            {result && !spinning && (
              <div className="confetti-burst" key={celebration} aria-hidden="true">
                {Array.from({ length: 8 }, (_, index) => <i key={index} />)}
              </div>
            )}
            {result ? (
              <>
                <span className="result-kicker">{spinning ? "命运正在思考…" : result.brand ? `今天去 ${result.brand}` : "今天就决定是"}</span>
                <OptionVisual option={result} className="result-visual" />
                <div className="result-title-row">
                  <h2>{result.name}</h2>
                </div>
                <p>{result.note}</p>
                <div className="result-tags">{result.tags.slice(0, 3).map((tag) => <span key={tag}>#{tag}</span>)}</div>
              </>
            ) : (
              <div className="empty-state">
                <div className="empty-plate"><span>{mode === "food" ? "🍽️" : "🥤"}</span></div>
                <h2>答案就在下一秒</h2>
                <p>选一个偏好，或者完全交给运气</p>
              </div>
            )}
          </div>

          <button className="pick-button" onClick={pickOne} disabled={spinning || pool.length === 0}>
            <span className="button_top">
              <span className="spark">✦</span>
              <span className="button-label">{spinning ? "正在抽选…" : pool.length === 0 ? "请先添加选项" : result ? "算了，再来一次" : "帮我决定"}</span>
              <span className="arrow">→</span>
            </span>
          </button>
          <p className="button-hint">别反悔，第一眼喜欢的就是答案</p>
        </div>
      </section>

      <section className="lower-section">
        <div className="recent-choice">
          <div className="recent-heading">
            <span className="section-label">最近一次选择</span>
            <a className="history-link" href="/history">历史选择 <span>→</span></a>
          </div>
          {history.length ? (
            <div className="history-item latest-item">
              <span>{history[0].emoji}</span>
              <div><b>{history[0].name}</b><em>{history[0].brand ? `${history[0].brand} · ` : ""}{history[0].kind}</em></div>
              <small>{history[0].timestamp ? new Date(history[0].timestamp).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "较早记录"}</small>
            </div>
          ) : <p className="no-history">你的选择记录，会悄悄出现在这里。</p>}
        </div>
        <aside className="promise-card" key={reminderIndex} aria-live="polite">
          <span className="quote">“</span>
          <p>{reminders[reminderIndex].split("\n").map((line, index) => <span key={line}>{index > 0 && <br />}{line}</span>)}</p>
          <span className="mini-sign">就这个 · 本次提醒</span>
        </aside>
      </section>

      <OptionManager
        open={optionManagerOpen}
        initialTab={mode === "food" ? "food" : drinkZone}
        foods={availableFoodOptions}
        drinks={availableDrinkOptions}
        foodCategories={foodCategories}
        onClose={() => setOptionManagerOpen(false)}
        onAdd={addManagedOption}
        onUpdate={updateManagedOption}
        onRemove={removeManagedOption}
        onBulkRemove={bulkRemoveManagedOptions}
        onReset={resetManagedOptions}
      />

      <footer><span>✦</span> 希望你今天吃得开心，喝得满足 <span>✦</span></footer>
    </main>
  );
}
