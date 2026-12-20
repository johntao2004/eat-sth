import { drinkEmoji } from "./catalog";
import type { BuiltinEdit, HistoryItem, Option } from "./types";

export const MAX_OPTION_NAME_LENGTH = 36;
export const MAX_OPTION_GROUP_LENGTH = 28;
export const MAX_OPTION_TAGS = 3;
export const IMAGE_ID_PATTERN = /^image-[a-zA-Z0-9-]+$/;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function optionKey(option: Pick<Option, "name" | "kind" | "brand" | "tags">): string {
  const type = option.kind ?? "食物";
  const group = option.brand ?? option.tags[0] ?? "其他";
  return `${type}::${group}::${option.name}`;
}

export function optionIdentity(option: Option): string {
  return option.customId ? `custom:${option.customId}` : `builtin:${option.builtinKey ?? optionKey(option)}`;
}

export function normalizeOptionName(name: string): string {
  return name.trim().slice(0, MAX_OPTION_NAME_LENGTH);
}

export function normalizeOptionGroup(group: string): string {
  return group.trim().slice(0, MAX_OPTION_GROUP_LENGTH);
}

function sanitizeImageId(value: unknown): string | undefined {
  return typeof value === "string" && IMAGE_ID_PATTERN.test(value) ? value : undefined;
}

export function normalizeBuiltinEdit(item: unknown): BuiltinEdit | null {
  if (!isRecord(item)) return null;
  if (typeof item.builtinKey !== "string" || !item.builtinKey) return null;
  if (typeof item.name !== "string" || typeof item.group !== "string") return null;

  const name = normalizeOptionName(item.name);
  const group = normalizeOptionGroup(item.group);
  if (!name || !group) return null;

  return {
    builtinKey: item.builtinKey,
    name,
    group,
    emoji: typeof item.emoji === "string" && item.emoji ? item.emoji : "🍽️",
    imageId: sanitizeImageId(item.imageId),
  };
}

export function normalizeCustomOption(item: unknown, index: number): Option | null {
  if (!isRecord(item)) return null;
  if (typeof item.name !== "string" || !Array.isArray(item.tags)) return null;

  const name = normalizeOptionName(item.name);
  if (!name) return null;

  const tags = item.tags
    .filter((tag): tag is string => typeof tag === "string" && Boolean(tag.trim()))
    .map((tag) => normalizeOptionGroup(tag))
    .slice(0, MAX_OPTION_TAGS);
  if (!tags.length) return null;

  const kind = item.kind === "奶茶" || item.kind === "咖啡" ? item.kind : undefined;
  const brand = kind && typeof item.brand === "string" ? normalizeOptionGroup(item.brand) || undefined : undefined;
  const rawCustomId = typeof item.customId === "string" && item.customId ? item.customId : undefined;
  const fallbackTimestamp = Number(/^custom-(\d+)-/.exec(rawCustomId ?? "")?.[1] ?? index);
  const createdAt = typeof item.createdAt === "number" && Number.isFinite(item.createdAt)
    ? item.createdAt
    : Number.isFinite(fallbackTimestamp) ? fallbackTimestamp : index;

  return {
    name,
    emoji: typeof item.emoji === "string" && item.emoji ? item.emoji : kind ? drinkEmoji(name, kind) : "🍽️",
    imageId: sanitizeImageId(item.imageId),
    tags,
    note: typeof item.note === "string"
      ? item.note
      : kind && brand ? `去${brand}点一杯${name}，今天就喝这个` : `今天就吃${name}，选中了就别再纠结`,
    color: typeof item.color === "string" ? item.color : "#cf8585",
    brand,
    kind,
    customId: rawCustomId ?? `saved-${index}-${optionKey({ name, tags, brand, kind })}`,
    createdAt,
  };
}

export function normalizeHistoryItem(item: unknown): HistoryItem | null {
  if (!isRecord(item)) return null;
  if (typeof item.name !== "string" || !item.name.trim()) return null;
  if (typeof item.emoji !== "string" || !item.emoji) return null;

  const timestamp = typeof item.timestamp === "number" && Number.isFinite(item.timestamp) && item.timestamp >= 0
    ? item.timestamp
    : 0;

  const estimatedCalories = typeof item.estimatedCalories === "number"
    && Number.isFinite(item.estimatedCalories)
    && item.estimatedCalories > 0
    ? Math.round(item.estimatedCalories)
    : undefined;

  return {
    name: item.name,
    emoji: item.emoji,
    timestamp,
    kind: typeof item.kind === "string" && item.kind ? item.kind : "较早选择",
    brand: typeof item.brand === "string" && item.brand ? item.brand : undefined,
    ...(estimatedCalories !== undefined ? { estimatedCalories } : {}),
  };
}

export function newestCustomOptions(options: Option[]): Option[] {
  return [...options].sort((first, second) => (second.createdAt ?? 0) - (first.createdAt ?? 0));
}

export function applyBuiltinEdit(option: Option, edit?: BuiltinEdit): Option {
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

export function referencedImageIds(custom: Option[], edits: BuiltinEdit[]): Set<string> {
  return new Set([
    ...custom.flatMap((option) => option.imageId ? [option.imageId] : []),
    ...edits.flatMap((edit) => edit.imageId ? [edit.imageId] : []),
  ]);
}
