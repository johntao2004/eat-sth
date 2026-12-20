import type { CalorieHistoryRecord } from "./calorie-storage";
import type { HistoryItem } from "./types";

const EXACT_OR_KEYWORD_RULES: Array<[string[], number]> = [
  // Drinks - low calorie / coffee
  [["加浓美式", "冰美式", "热美式", "标准美式", "经典美式", "冷萃", "浓缩咖啡", "美式咖啡", "纯绿妍", "茉莉清茶", "清茶", "绿茶", "红茶", "乌龙茶", "冻顶乌龙", "羽衣纤体"], 20],
  [["橙C美式", "柠C美式", "柠檬美式", "橙香美式", "椰青美式", "青提美式", "柚见美式", "手捣冰柠咖"], 115],
  [["澳白", "馥芮白", "醇艺白", "Dirty", "拿铁", "卡布奇诺"], 220],
  [["生椰拿铁", "厚乳拿铁", "丝绒拿铁", "陨石拿铁", "小黄油拿铁", "燕麦拿铁", "桂花拿铁", "香草拿铁", "榛果拿铁", "枫糖拿铁", "黑糖拿铁"], 290],
  [["摩卡", "焦糖玛奇朵", "星冰乐", "雪顶咖啡", "白巧克力摩卡", "黄油啤酒咖啡"], 380],
  // Drinks - milk tea & fruit tea
  [["冰鲜柠檬水", "手打柠檬茶", "鸭屎香柠檬茶", "香水柠檬茶", "黄皮柠檬茶", "泰绿柠檬茶", "青提柠檬茶", "柠檬红茶", "柠檬绿茶", "金桔柠檬", "柠檬汁", "紫苏柠檬茶"], 145],
  [["轻乳茶", "伯牙绝弦", "桂馥兰香", "万里木兰", "青沫观音", "花田乌龙", "茉莉奶白", "幽兰拿铁", "声声乌龙", "观音拿铁", "桂花弄", "山野栀子"], 240],
  [["水果茶", "葡萄", "青提", "百香果", "草莓啵啵", "杨梅", "蜜桃", "橙子", "西柚", "西瓜", "芒果绿茶", "柠檬冬瓜"], 265],
  [["杨枝甘露", "脏脏茶", "芝士", "芝芝", "酪酪", "蛋糕", "烤黑糖", "黑糖珍珠", "芋泥", "波波", "布蕾", "阿华田", "可可芭蕾", "冰淇淋", "圣代", "奶昔", "摇摇奶昔", "双皮奶", "榴莲千层", "提拉米苏"], 420],
  // Light meals & soups
  [["水煮菜", "凉拌豆腐", "凯撒沙拉", "藜麦沙拉", "三文鱼沙拉", "鸡胸肉轻食", "轻食碗", "越南春卷", "荷塘小炒", "素什锦", "凉拌鸡丝", "低脂麻辣烫", "蒸南瓜", "波奇饭"], 360],
  [["小米粥", "皮蛋瘦肉粥", "香菇鸡肉粥", "海鲜粥", "八宝粥", "艇仔粥", "砂锅粥", "银耳莲子羹", "番茄蛋花汤", "酸辣汤", "冬瓜丸子汤", "玉米鸡汤", "罗宋汤", "瓦罐汤", "胡辣汤"], 280],
  // High-calorie / indulgent meals
  [["重庆牛油火锅", "火锅", "串串香", "羊蝎子", "铁锅炖", "烤鱼", "烤全鸡", "海鲜大咖", "佛跳墙", "炸鸡", "炸物", "炸酥肉", "披萨", "汉堡", "奶油培根意面", "炸鱼薯条", "烤肉", "五花肉"], 760],
  [["烧烤", "烤羊肉串", "烤牛肉串", "烤猪蹄", "烤排骨", "烤鱿鱼", "烤鸭", "红烧肉", "梅菜扣肉", "水煮肉片", "水煮鱼", "回锅肉", "糖醋排骨", "小龙虾", "螺蛳粉", "麻辣香锅", "隆江猪脚饭", "脆皮烤肉饭", "煲仔饭", "鳗鱼饭"], 680],
  // Regular rice / noodles / home cooking
  [["牛肉面", "拉面", "小面", "热干面", "油泼面", "炸酱面", "担担面", "刀削面", "烩面", "乌冬面", "炒面", "焖面", "米粉", "米线", "酸辣粉", "干炒牛河", "拌粉", "肠粉", "炒饭", "盖浇饭", "卤肉饭", "黄焖鸡", "石锅拌饭", "咖喱饭", "肉酱面", "拌饭", "寿司", "天丼", "亲子丼"], 580],
  [["番茄炒蛋", "麻婆豆腐", "青椒肉丝", "鱼香肉丝", "宫保鸡丁", "木须肉", "地三鲜", "酸辣土豆丝", "干煸四季豆", "肉末茄子", "小炒黄牛肉", "农家小炒肉", "白切鸡", "清蒸鲈鱼", "白灼虾", "三杯鸡", "蒜蓉生蚝", "蒸饺", "水饺", "馄饨", "云吞", "包子", "小笼包", "饭团", "三明治"], 470],
  [["煎饼果子", "手抓饼", "鸡蛋灌饼", "肉夹馍", "葱油饼", "酱香饼", "驴肉火烧", "锅盔", "馅饼", "韭菜盒子", "油条", "烧麦", "锅贴", "生煎包"], 430],
  [["冰粉", "凉虾", "豆花", "红豆沙", "绿豆沙", "芝麻糊", "糖水", "蛋挞", "泡芙", "青团", "汤圆", "红糖糍粑", "芋圆烧仙草"], 310],
];

const KIND_FALLBACK_CALORIES: Record<string, number> = {
  "家常菜": 480,
  "米饭套餐": 620,
  "面食": 560,
  "粉类": 520,
  "火锅冒菜": 720,
  "烧烤": 660,
  "炸物小吃": 540,
  "饼类早餐": 410,
  "包子饺子": 430,
  "鸡鸭鹅": 560,
  "牛羊肉": 600,
  "鱼虾海鲜": 450,
  "粥汤炖品": 290,
  "地方小吃": 460,
  "快餐西餐": 680,
  "日韩料理": 550,
  "轻食素食": 360,
  "甜品糖水": 330,
  "奶茶": 340,
  "咖啡": 190,
  "随机美食": 520,
};

export function estimateSelectionCalories(item: Pick<HistoryItem, "name" | "kind" | "brand">): number {
  const name = item.name.trim();
  if (name) {
    for (const [keywords, calories] of EXACT_OR_KEYWORD_RULES) {
      if (keywords.some((keyword) => name.includes(keyword))) {
        return calories;
      }
    }
  }
  const byKind = KIND_FALLBACK_CALORIES[item.kind];
  if (byKind) return byKind;
  if (item.kind.includes("咖啡")) return 190;
  if (item.kind.includes("奶茶") || item.kind.includes("茶") || item.brand) return 320;
  return 500;
}

export function getSelectionCalories(item: HistoryItem): number {
  if (typeof item.estimatedCalories === "number" && Number.isFinite(item.estimatedCalories) && item.estimatedCalories > 0) {
    return Math.round(item.estimatedCalories);
  }
  return estimateSelectionCalories(item);
}

export type HeatmapMetric = "all" | "scan" | "pick";
export type HeatmapLevel = 0 | 1 | 2 | 3 | 4;

export type HeatmapDay = {
  dateKey: string;
  date: Date;
  dayNumber: number;
  monthNumber: number;
  weekdayIndex: number; // 0 = Mon, 6 = Sun
  isToday: boolean;
  isFuture: boolean;
  scanCalories: number;
  pickCalories: number;
  totalCalories: number;
  scanRecords: CalorieHistoryRecord[];
  pickItems: Array<HistoryItem & { calories: number }>;
};

export type HeatmapSummary = {
  todayCalories: number;
  todayScanCalories: number;
  todayPickCalories: number;
  periodCalories: number;
  periodScanCalories: number;
  periodPickCalories: number;
  activeDays: number;
  avgActiveCalories: number;
  totalScans: number;
  totalPicks: number;
};

export function toDateKey(input: number | Date): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatCompactKcal(kcal: number): string {
  if (kcal <= 0) return "";
  if (kcal >= 1000) {
    const rounded = (kcal / 1000).toFixed(1);
    return `${rounded.endsWith(".0") ? rounded.slice(0, -2) : rounded}k`;
  }
  return `${Math.round(kcal)}`;
}

const WEEKDAY_LABELS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

export function formatHeatmapDateLabel(day: HeatmapDay): string {
  const base = `${day.monthNumber}月${day.dayNumber}日 ${WEEKDAY_LABELS[day.weekdayIndex]}`;
  return day.isToday ? `${base} · 今天` : base;
}

export function getMetricCalories(day: HeatmapDay, metric: HeatmapMetric): number {
  if (metric === "scan") return day.scanCalories;
  if (metric === "pick") return day.pickCalories;
  return day.totalCalories;
}

export function getHeatmapLevel(calories: number, metric: HeatmapMetric): HeatmapLevel {
  if (calories <= 0) return 0;
  if (metric === "scan" || metric === "pick") {
    if (calories < 350) return 1;
    if (calories < 750) return 2;
    if (calories < 1300) return 3;
    return 4;
  }
  if (calories < 500) return 1;
  if (calories < 1100) return 2;
  if (calories < 1800) return 3;
  return 4;
}

export function getLegendLabels(metric: HeatmapMetric): string[] {
  if (metric === "scan" || metric === "pick") {
    return ["0", "<350", "350+", "750+", "1.3k+"];
  }
  return ["0", "<500", "500+", "1.1k+", "1.8k+"];
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function mondayWeekdayIndex(date: Date): number {
  // JS getDay(): 0 = Sun, 1 = Mon ... 6 = Sat
  return (date.getDay() + 6) % 7;
}

export function buildHeatmapDays(
  selectionHistory: HistoryItem[],
  calorieHistory: CalorieHistoryRecord[],
  weeks: number,
  now: Date = new Date(),
): { days: HeatmapDay[]; todayKey: string; summary: HeatmapSummary } {
  const today = startOfLocalDay(now);
  const todayKey = toDateKey(today);
  const todayWeekday = mondayWeekdayIndex(today);

  // Align grid so the current week ends on Sunday (always full 7-day rows / cols)
  const gridEnd = new Date(today);
  gridEnd.setDate(today.getDate() + (6 - todayWeekday));

  const totalDays = weeks * 7;
  const gridStart = new Date(gridEnd);
  gridStart.setDate(gridEnd.getDate() - (totalDays - 1));

  const scanByDay = new Map<string, CalorieHistoryRecord[]>();
  for (const record of calorieHistory) {
    if (!record.timestamp) continue;
    const key = toDateKey(record.timestamp);
    if (!key) continue;
    const bucket = scanByDay.get(key);
    if (bucket) bucket.push(record);
    else scanByDay.set(key, [record]);
  }

  const pickByDay = new Map<string, Array<HistoryItem & { calories: number }>>();
  for (const item of selectionHistory) {
    if (!item.timestamp) continue;
    const key = toDateKey(item.timestamp);
    if (!key) continue;
    const enriched = { ...item, calories: getSelectionCalories(item) };
    const bucket = pickByDay.get(key);
    if (bucket) bucket.push(enriched);
    else pickByDay.set(key, [enriched]);
  }

  const days: HeatmapDay[] = [];
  let periodCalories = 0;
  let periodScanCalories = 0;
  let periodPickCalories = 0;
  let activeDays = 0;
  let totalScans = 0;
  let totalPicks = 0;

  let todayCalories = 0;
  let todayScanCalories = 0;
  let todayPickCalories = 0;

  for (let i = 0; i < totalDays; i += 1) {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + i);
    const dateKey = toDateKey(date);
    const isToday = dateKey === todayKey;
    const isFuture = date.getTime() > today.getTime();
    const scanRecords = scanByDay.get(dateKey) ?? [];
    const pickItems = pickByDay.get(dateKey) ?? [];

    const scanCalories = scanRecords.reduce((sum, r) => sum + r.analysis.totalCalories, 0);
    const pickCalories = pickItems.reduce((sum, p) => sum + p.calories, 0);
    const totalCalories = scanCalories + pickCalories;

    if (!isFuture) {
      periodCalories += totalCalories;
      periodScanCalories += scanCalories;
      periodPickCalories += pickCalories;
      totalScans += scanRecords.length;
      totalPicks += pickItems.length;
      if (totalCalories > 0) activeDays += 1;
    }

    if (isToday) {
      todayCalories = totalCalories;
      todayScanCalories = scanCalories;
      todayPickCalories = pickCalories;
    }

    days.push({
      dateKey,
      date,
      dayNumber: date.getDate(),
      monthNumber: date.getMonth() + 1,
      weekdayIndex: mondayWeekdayIndex(date),
      isToday,
      isFuture,
      scanCalories,
      pickCalories,
      totalCalories,
      scanRecords,
      pickItems,
    });
  }

  const avgActiveCalories = activeDays > 0 ? Math.round(periodCalories / activeDays) : 0;

  return {
    days,
    todayKey,
    summary: {
      todayCalories,
      todayScanCalories,
      todayPickCalories,
      periodCalories,
      periodScanCalories,
      periodPickCalories,
      activeDays,
      avgActiveCalories,
      totalScans,
      totalPicks,
    },
  };
}
