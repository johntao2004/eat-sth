export type Mode = "food" | "drink";
export type DrinkKind = "奶茶" | "咖啡";
export type ManagerTab = "food" | DrinkKind;

export type Option = {
  name: string;
  emoji: string;
  imageId?: string;
  tags: string[];
  note: string;
  color: string;
  brand?: string;
  kind?: DrinkKind;
  customId?: string;
  createdAt?: number;
  builtinKey?: string;
  isEdited?: boolean;
};

export type BuiltinEdit = {
  builtinKey: string;
  name: string;
  group: string;
  emoji: string;
  imageId?: string;
};

export type OptionSettings = {
  custom: Option[];
  removed: string[];
  edits: BuiltinEdit[];
};

export type AddOptionInput = {
  tab: ManagerTab;
  name: string;
  group: string;
  emoji: string;
  imageBlob?: Blob;
  existingImageId?: string;
  visualCustomized: boolean;
};

export type AddOptionResult = {
  ok: boolean;
  message: string;
};

export type HistoryItem = {
  name: string;
  emoji: string;
  timestamp: number;
  kind: string;
  brand?: string;
  estimatedCalories?: number;
};
