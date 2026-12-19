import type { Option } from "./types";

const FOOD_CATEGORY_IMAGES: Record<string, string> = {
  "家常菜": "/images/home-cooking.jpg",
  "米饭套餐": "/images/rice-set.jpg",
  "面食": "/images/noodles.jpg",
  "粉类": "/images/rice-noodles.jpg",
  "火锅冒菜": "/images/hotpot.jpg",
  "烧烤": "/images/bbq.jpg",
  "炸物小吃": "/images/fried-snacks.jpg",
  "饼类早餐": "/images/breakfast-pancake.jpg",
  "包子饺子": "/images/dumplings.jpg",
  "鸡鸭鹅": "/images/poultry.jpg",
  "牛羊肉": "/images/beef-lamb.jpg",
  "鱼虾海鲜": "/images/seafood.jpg",
  "粥汤炖品": "/images/soup-porridge.jpg",
  "地方小吃": "/images/street-food.jpg",
  "快餐西餐": "/images/fast-western.jpg",
  "日韩料理": "/images/japanese-korean.jpg",
  "轻食素食": "/images/light-salad.jpg",
  "甜品糖水": "/images/dessert.jpg",
};

const LEMON_KEYWORDS = ["柠檬", "柠季", "金桔", "西柚", "葡萄柚", "橙", "橘"];
const FRUIT_KEYWORDS = [
  "草莓", "莓莓", "蔓越莓", "葡萄", "青提", "芒果", "芒芒", "杨枝甘露", "芒椰",
  "桃", "西瓜", "凤梨", "菠萝", "杨梅", "荔枝", "苹果", "百香果", "水果茶", "果茶",
];

function getDrinkPhoto(name: string, kind?: string): string {
  if (kind === "咖啡") return "/images/coffee.jpg";
  if (LEMON_KEYWORDS.some((keyword) => name.includes(keyword))) return "/images/lemon-tea.jpg";
  if (FRUIT_KEYWORDS.some((keyword) => name.includes(keyword))) return "/images/fruit-tea.jpg";
  return "/images/milk-tea.jpg";
}

export function getOptionPhotoPath(
  option: Pick<Option, "name" | "tags" | "kind" | "brand">,
): string | undefined {
  if (option.kind === "咖啡" || option.kind === "奶茶") {
    return getDrinkPhoto(option.name, option.kind);
  }
  const category = option.tags?.[0];
  if (category && FOOD_CATEGORY_IMAGES[category]) {
    return FOOD_CATEGORY_IMAGES[category];
  }
  if (option.brand) {
    return getDrinkPhoto(option.name, option.tags?.includes("咖啡") ? "咖啡" : "奶茶");
  }
  return undefined;
}

export function getHistoryPhotoPath(
  item: { name: string; kind: string; brand?: string },
): string | undefined {
  if (item.kind === "咖啡" || item.kind === "奶茶") {
    return getDrinkPhoto(item.name, item.kind);
  }
  if (FOOD_CATEGORY_IMAGES[item.kind]) {
    return FOOD_CATEGORY_IMAGES[item.kind];
  }
  if (item.brand) {
    return getDrinkPhoto(item.name, "奶茶");
  }
  return "/images/home-cooking.jpg";
}
