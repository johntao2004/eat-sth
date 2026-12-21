"use client";

import type { CalorieAnalysis } from "../lib/calorie-types";

type CalorieResultCardProps = {
  analysis: CalorieAnalysis;
  note?: string;
  timestamp?: number;
  isFromHistory?: boolean;
  isSaved?: boolean;
  onConfirmSave?: () => void;
  onResetView?: () => void;
};

const HEALTH_META: Record<CalorieAnalysis["healthLevel"], { label: string; badgeClass: string }> = {
  light: { label: "轻盈之选", badgeClass: "is-light" },
  balanced: { label: "均衡搭配", badgeClass: "is-balanced" },
  indulgent: { label: "放纵一下", badgeClass: "is-indulgent" },
};

function formatRecordTime(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function CalorieResultCard({
  analysis,
  note,
  timestamp,
  isFromHistory = false,
  isSaved = false,
  onConfirmSave,
  onResetView,
}: CalorieResultCardProps) {
  const health = HEALTH_META[analysis.healthLevel] ?? HEALTH_META.balanced;

  const proteinEnergy = Math.max(0, analysis.protein) * 4;
  const carbsEnergy = Math.max(0, analysis.carbs) * 4;
  const fatEnergy = Math.max(0, analysis.fat) * 9;
  const energySum = proteinEnergy + carbsEnergy + fatEnergy;

  const proteinPct = energySum > 0 ? Math.round((proteinEnergy / energySum) * 100) : 0;
  const carbsPct = energySum > 0 ? Math.round((carbsEnergy / energySum) * 100) : 0;
  const fatPct = energySum > 0 ? Math.max(0, 100 - proteinPct - carbsPct) : 0;

  return (
    <section className="calorie-result-card" aria-live="polite">
      <div className="calorie-result-top">
        <div className="calorie-result-heading">
          <div className="calorie-result-badges">
            <span className={`calorie-health-pill ${health.badgeClass}`}>{health.label}</span>
            {isFromHistory && timestamp ? (
              <span className="calorie-time-pill">历史记录 · {formatRecordTime(timestamp)}</span>
            ) : null}
          </div>
          <h2>{analysis.title}</h2>
          {note ? <p className="calorie-result-note">补充说明：{note}</p> : null}
        </div>

        <div className="calorie-hero-badge">
          <strong>{Math.round(analysis.totalCalories)}</strong>
          <span>kcal</span>
        </div>
      </div>

      <div className="calorie-macro-block">
        <div className="calorie-macro-head">
          <span>三大营养素占比</span>
          {energySum > 0 ? (
            <small>按热量贡献估算</small>
          ) : (
            <small>暂无营养素数据</small>
          )}
        </div>

        <div className="calorie-macro-bar" role="img" aria-label={`蛋白质 ${proteinPct}%，碳水 ${carbsPct}%，脂肪 ${fatPct}%`}>
          {energySum > 0 ? (
            <>
              {proteinPct > 0 && <span className="macro-seg-protein" style={{ width: `${proteinPct}%` }} />}
              {carbsPct > 0 && <span className="macro-seg-carbs" style={{ width: `${carbsPct}%` }} />}
              {fatPct > 0 && <span className="macro-seg-fat" style={{ width: `${fatPct}%` }} />}
            </>
          ) : (
            <span className="macro-seg-empty" style={{ width: "100%" }} />
          )}
        </div>

        <div className="calorie-macro-grid">
          <div className="calorie-macro-stat">
            <div className="macro-stat-label">
              <i className="macro-dot macro-dot-protein" aria-hidden="true" />
              <span>蛋白质</span>
            </div>
            <strong>{analysis.protein}g</strong>
            <small>{proteinPct}%</small>
          </div>
          <div className="calorie-macro-stat">
            <div className="macro-stat-label">
              <i className="macro-dot macro-dot-carbs" aria-hidden="true" />
              <span>碳水</span>
            </div>
            <strong>{analysis.carbs}g</strong>
            <small>{carbsPct}%</small>
          </div>
          <div className="calorie-macro-stat">
            <div className="macro-stat-label">
              <i className="macro-dot macro-dot-fat" aria-hidden="true" />
              <span>脂肪</span>
            </div>
            <strong>{analysis.fat}g</strong>
            <small>{fatPct}%</small>
          </div>
        </div>
      </div>

      {analysis.items.length > 0 && (
        <div className="calorie-items-block">
          <div className="calorie-section-subhead">
            <span>食物明细</span>
            <small>共 {analysis.items.length} 项</small>
          </div>
          <ul className="calorie-items-list">
            {analysis.items.map((item, index) => (
              <li className="calorie-food-row" key={`${item.name}-${index}`}>
                <div className="calorie-food-main">
                  <b>{item.name}</b>
                  <span className="calorie-food-portion">{item.portion}</span>
                </div>
                <div className="calorie-food-meta">
                  <strong>{item.calories} kcal</strong>
                  <small>蛋白 {item.protein}g · 碳水 {item.carbs}g · 脂肪 {item.fat}g</small>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {(analysis.summary || analysis.tip) && (
        <div className="calorie-notes-grid">
          {analysis.summary && (
            <div className="calorie-callout">
              <span className="calorie-callout-title">✦ 整体点评</span>
              <p>{analysis.summary}</p>
            </div>
          )}
          {analysis.tip && (
            <div className="calorie-callout calorie-callout-tip">
              <span className="calorie-callout-title">◎ 实用建议</span>
              <p>{analysis.tip}</p>
            </div>
          )}
        </div>
      )}

      {isFromHistory && onResetView ? (
        <div className="calorie-result-footer">
          <button type="button" className="filter-shortcut" onClick={onResetView}>
            返回拍新照片
          </button>
        </div>
      ) : onConfirmSave ? (
        <div className="calorie-result-footer">
          <button
            type="button"
            className="pick-button"
            onClick={onConfirmSave}
            disabled={isSaved}
          >
            <span className="button_top">
              <span className="spark" aria-hidden="true">{isSaved ? "✓" : "✦"}</span>
              <span className="button-label">
                {isSaved ? "已记入记录" : "确认记入记录"}
              </span>
            </span>
          </button>
        </div>
      ) : null}
    </section>
  );
}
