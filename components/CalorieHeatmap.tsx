"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  buildHeatmapDays,
  formatCompactKcal,
  formatHeatmapDateLabel,
  getHeatmapLevel,
  getMetricCalories,
  type HeatmapDay,
  type HeatmapMetric,
} from "../lib/calorie-estimate";
import { removeCalorieRecord, type CalorieHistoryRecord } from "../lib/calorie-storage";
import { getHistoryPhotoPath } from "../lib/option-images";
import type { HistoryItem } from "../lib/types";

type HeatmapRange = 4 | 12;

type CalorieHeatmapProps = {
  selectionHistory: HistoryItem[];
  calorieHistory: CalorieHistoryRecord[];
  ready: boolean;
};

const WEEKDAY_SHORT = ["一", "二", "三", "四", "五", "六", "日"];

function formatItemTime(timestamp: number): string {
  if (!timestamp) return "较早";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "较早";
  return date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function healthLevelLabel(level: CalorieHistoryRecord["analysis"]["healthLevel"]): string {
  if (level === "light") return "轻盈";
  if (level === "indulgent") return "放纵";
  return "均衡";
}

function buildDayTitle(day: HeatmapDay): string {
  if (day.isFuture) return `${day.monthNumber}月${day.dayNumber}日`;
  return `${day.monthNumber}月${day.dayNumber}日 · 合计 ${day.totalCalories} kcal（识别 ${day.scanCalories} / 选择 ${day.pickCalories}）`;
}

export function CalorieHeatmap({ selectionHistory, calorieHistory, ready }: CalorieHeatmapProps) {
  const [range, setRange] = useState<HeatmapRange>(4);
  const [metric, setMetric] = useState<HeatmapMetric>("all");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const { days, todayKey, summary } = useMemo(
    () => buildHeatmapDays(selectionHistory, calorieHistory, range),
    [selectionHistory, calorieHistory, range],
  );

  const activeKey = useMemo(() => {
    if (selectedKey && days.some((day) => day.dateKey === selectedKey && !day.isFuture)) {
      return selectedKey;
    }
    return todayKey;
  }, [selectedKey, days, todayKey]);

  const activeDay = useMemo(
    () => days.find((day) => day.dateKey === activeKey) ?? days.find((day) => day.dateKey === todayKey) ?? null,
    [days, activeKey, todayKey],
  );

  const monthLabels = useMemo(() => {
    if (range !== 12) return [];
    const labels: Array<{ colIndex: number; text: string }> = [];
    let lastMonth = -1;
    for (let col = 0; col < 12; col += 1) {
      const firstDay = days[col * 7];
      if (!firstDay) continue;
      if (firstDay.monthNumber !== lastMonth) {
        labels.push({ colIndex: col, text: `${firstDay.monthNumber}月` });
        lastMonth = firstDay.monthNumber;
      }
    }
    return labels;
  }, [days, range]);

  const metricLabel = metric === "all" ? "合计" : metric === "scan" ? "识别" : "选择";
  const periodDisplayCalories =
    metric === "all"
      ? summary.periodCalories
      : metric === "scan"
        ? summary.periodScanCalories
        : summary.periodPickCalories;

  const todayDisplayCalories =
    metric === "all"
      ? summary.todayCalories
      : metric === "scan"
        ? summary.todayScanCalories
        : summary.todayPickCalories;

  const activeDaysForMetric = useMemo(
    () => days.filter((day) => !day.isFuture && getMetricCalories(day, metric) > 0).length,
    [days, metric],
  );

  const avgForMetric = activeDaysForMetric > 0 ? Math.round(periodDisplayCalories / activeDaysForMetric) : 0;

  return (
    <section className="heatmap-panel" aria-label="每日热量热力图">
      <div className="heatmap-head">
        <div className="heatmap-title-group">
          <div className="heatmap-title-row">
            <h2>热量热力图</h2>
            <span className="heatmap-local-badge">仅存本机</span>
          </div>
          <p>每天一个方块，汇总识别与选择的热量记录。</p>
        </div>

        <div className="heatmap-segmented" role="tablist" aria-label="热力图时间范围">
          <button
            type="button"
            role="tab"
            aria-selected={range === 4}
            className={range === 4 ? "is-active" : undefined}
            onClick={() => setRange(4)}
          >
            4周方块
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={range === 12}
            className={range === 12 ? "is-active" : undefined}
            onClick={() => setRange(12)}
          >
            12周总览
          </button>
        </div>
      </div>

      <div className="heatmap-kpis">
        <article className="heatmap-kpi">
          <span>今日{metricLabel}</span>
          <strong>{ready ? todayDisplayCalories.toLocaleString() : "—"}<small>kcal</small></strong>
          <em>{ready ? `识别 ${summary.todayScanCalories} · 选择 ${summary.todayPickCalories}` : "读取中…"}</em>
        </article>
        <article className="heatmap-kpi">
          <span>近{range}周累计</span>
          <strong>{ready ? periodDisplayCalories.toLocaleString() : "—"}<small>kcal</small></strong>
          <em>{ready ? `${summary.totalScans} 次识别 · ${summary.totalPicks} 次选择` : "读取中…"}</em>
        </article>
        <article className="heatmap-kpi">
          <span>活跃日均</span>
          <strong>{ready ? avgForMetric.toLocaleString() : "—"}<small>kcal</small></strong>
          <em>按有记录天数计算</em>
        </article>
        <article className="heatmap-kpi">
          <span>有记录天</span>
          <strong>{ready ? activeDaysForMetric : "—"}<small>天</small></strong>
          <em>近 {range * 7} 天范围</em>
        </article>
      </div>

      <div className="heatmap-toolbar">
        <div className="heatmap-metrics" role="group" aria-label="筛选热量来源">
          {(["all", "scan", "pick"] as const).map((key) => {
            const label = key === "all" ? "全部" : key === "scan" ? "仅识别" : "仅选择";
            return (
              <button
                key={key}
                type="button"
                className={`heatmap-metric-btn${metric === key ? " is-active" : ""}${key === "scan" ? " is-scan" : key === "pick" ? " is-pick" : ""}`}
                aria-pressed={metric === key}
                onClick={() => setMetric(key)}
              >
                {key === "scan" ? <i className="heatmap-dot is-scan" aria-hidden="true" /> : null}
                {key === "pick" ? <i className="heatmap-dot is-pick" aria-hidden="true" /> : null}
                {label}
              </button>
            );
          })}
        </div>

        <div className="heatmap-legend" aria-hidden="true">
          <span>少</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span key={lvl} className={`heatmap-swatch is-level-${lvl}${metric !== "all" ? ` is-${metric}` : ""}`} />
          ))}
          <span>多</span>
        </div>
      </div>

      {range === 4 ? (
        <div className="heatmap-calendar-wrap">
          <div className="heatmap-weekdays" aria-hidden="true">
            {WEEKDAY_SHORT.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
          <div className="heatmap-calendar-grid" role="grid" aria-label="近四周每日热量方块">
            {days.map((day) => {
              const value = ready ? getMetricCalories(day, metric) : 0;
              const level = getHeatmapLevel(value, metric);
              const isSelected = day.dateKey === activeKey;
              const total = day.totalCalories;
              const scanPct = total > 0 ? Math.round((day.scanCalories / total) * 100) : 0;
              const pickPct = total > 0 ? 100 - scanPct : 0;
              const dateLabel = day.dayNumber === 1 ? `${day.monthNumber}/1` : `${day.dayNumber}`;

              return (
                <button
                  key={day.dateKey}
                  type="button"
                  role="gridcell"
                  disabled={day.isFuture}
                  aria-selected={isSelected}
                  aria-label={buildDayTitle(day)}
                  title={buildDayTitle(day)}
                  className={[
                    "heatmap-cell",
                    `is-level-${level}`,
                    metric !== "all" ? `is-${metric}` : "",
                    day.isToday ? "is-today" : "",
                    day.isFuture ? "is-future" : "",
                    isSelected ? "is-selected" : "",
                  ].filter(Boolean).join(" ")}
                  onClick={() => setSelectedKey(day.dateKey)}
                >
                  <span className="heatmap-cell-day">{dateLabel}</span>
                  <span className="heatmap-cell-kcal">
                    {day.isFuture ? "" : value > 0 ? formatCompactKcal(value) : "·"}
                  </span>
                  {!day.isFuture && total > 0 ? (
                    <span className="heatmap-cell-bar" aria-hidden="true">
                      {metric === "all" ? (
                        <>
                          {scanPct > 0 ? <i className="is-scan" style={{ width: `${scanPct}%` }} /> : null}
                          {pickPct > 0 ? <i className="is-pick" style={{ width: `${pickPct}%` }} /> : null}
                        </>
                      ) : (
                        <i className={`is-${metric}`} style={{ width: "100%" }} />
                      )}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="heatmap-matrix-scroll">
          <div className="heatmap-matrix-inner">
            <div className="heatmap-month-row" aria-hidden="true">
              <span />
              <div className="heatmap-month-grid">
                {Array.from({ length: 12 }, (_, col) => {
                  const found = monthLabels.find((item) => item.colIndex === col);
                  return <span key={col}>{found?.text ?? ""}</span>;
                })}
              </div>
            </div>
            <div className="heatmap-matrix-body">
              <div className="heatmap-matrix-weekdays" aria-hidden="true">
                {WEEKDAY_SHORT.map((label, idx) => (
                  <span key={label}>{idx % 2 === 0 ? label : ""}</span>
                ))}
              </div>
              <div className="heatmap-matrix-grid" role="grid" aria-label="近十二周热量热力图">
                {days.map((day) => {
                  const value = ready ? getMetricCalories(day, metric) : 0;
                  const level = getHeatmapLevel(value, metric);
                  const isSelected = day.dateKey === activeKey;
                  return (
                    <button
                      key={day.dateKey}
                      type="button"
                      role="gridcell"
                      disabled={day.isFuture}
                      aria-selected={isSelected}
                      aria-label={buildDayTitle(day)}
                      title={buildDayTitle(day)}
                      className={[
                        "heatmap-dot-cell",
                        `is-level-${level}`,
                        metric !== "all" ? `is-${metric}` : "",
                        day.isToday ? "is-today" : "",
                        day.isFuture ? "is-future" : "",
                        isSelected ? "is-selected" : "",
                      ].filter(Boolean).join(" ")}
                      onClick={() => setSelectedKey(day.dateKey)}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {ready && activeDay ? (
        <div className="heatmap-detail" aria-live="polite">
          <div className="heatmap-detail-head">
            <div>
              <h3>{formatHeatmapDateLabel(activeDay)}</h3>
              <p>
                当日合计 <b>{activeDay.totalCalories.toLocaleString()}</b> kcal
              </p>
            </div>
            <div className="heatmap-detail-badges">
              <span className="heatmap-pill is-scan">
                <i className="heatmap-dot is-scan" aria-hidden="true" />
                识别 {activeDay.scanCalories} kcal
              </span>
              <span className="heatmap-pill is-pick">
                <i className="heatmap-dot is-pick" aria-hidden="true" />
                选择 {activeDay.pickCalories} kcal
              </span>
            </div>
          </div>

          {activeDay.scanRecords.length > 0 || activeDay.pickItems.length > 0 ? (
            <div className="heatmap-detail-list">
              {activeDay.scanRecords.map((record) => (
                <article className="heatmap-entry is-scan" key={record.id}>
                  <span className="heatmap-entry-tag is-scan">识别</span>
                  <div className="heatmap-entry-copy">
                    <h4>{record.analysis.title}</h4>
                    <p>
                      {healthLevelLabel(record.analysis.healthLevel)}
                      {record.note ? ` · ${record.note}` : ""}
                      {` · ${formatItemTime(record.timestamp)}`}
                    </p>
                  </div>
                  <div className="heatmap-entry-right">
                    <strong>{record.analysis.totalCalories} <small>kcal</small></strong>
                    <button
                      type="button"
                      className="heatmap-entry-del"
                      aria-label={`删除 ${record.analysis.title}`}
                      onClick={() => removeCalorieRecord(record.id)}
                    >
                      删除
                    </button>
                  </div>
                </article>
              ))}

              {activeDay.pickItems.map((item, idx) => (
                <article className="heatmap-entry is-pick" key={`${item.timestamp}-${item.name}-${idx}`}>
                  <div className="heatmap-entry-thumb" aria-hidden="true">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={getHistoryPhotoPath(item) ?? "/images/home-cooking.jpg"} alt="" loading="lazy" />
                  </div>
                  <div className="heatmap-entry-copy">
                    <h4>{item.name}</h4>
                    <p>
                      {item.brand ? `${item.brand} · ` : ""}
                      {item.kind}
                      {` · ${formatItemTime(item.timestamp)}`}
                    </p>
                  </div>
                  <div className="heatmap-entry-right">
                    <strong>约 {item.calories} <small>kcal</small></strong>
                    <span className="heatmap-entry-source">选择</span>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="heatmap-detail-empty">
              <p>这一天还没有识别或选择记录。</p>
              <div className="heatmap-detail-actions">
                <Link href="/calories" className="is-primary">拍卡路里</Link>
                <Link href="/">去抽选</Link>
              </div>
            </div>
          )}

          <p className="heatmap-footnote">
            数据仅保存在当前设备浏览器中；「识别」来自拍卡路里 AI 估算，「选择」按菜品/饮品前端预估。
          </p>
        </div>
      ) : null}
    </section>
  );
}
