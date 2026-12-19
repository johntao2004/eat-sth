export type CalorieFoodItem = {
  name: string;
  portion: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
};

export type CalorieAnalysis = {
  title: string;
  totalCalories: number;
  protein: number;
  carbs: number;
  fat: number;
  healthLevel: "light" | "balanced" | "indulgent";
  summary: string;
  tip: string;
  items: CalorieFoodItem[];
};

export type CalorieAnalyzeRequest = {
  imageDataUrl: string;
  note?: string;
};

export type CalorieAnalyzeSuccess = {
  ok: true;
  analysis: CalorieAnalysis;
  model: string;
};

export type CalorieAnalyzeError = {
  ok: false;
  code: "missing_key" | "bad_request" | "rate_limited" | "upstream_error" | "unsupported_vision";
  message: string;
};

export type CalorieAnalyzeResponse = CalorieAnalyzeSuccess | CalorieAnalyzeError;
