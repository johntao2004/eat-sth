"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { CalorieHeatmap } from "../../components/CalorieHeatmap";
import { PageShell } from "../../components/PageShell";
import { getSelectionCalories } from "../../lib/calorie-estimate";
import {
  EMPTY_CALORIE_HISTORY,
  loadCalorieHistory,
  subscribeCalorieHistory,
} from "../../lib/calorie-storage";
import { getHistoryPhotoPath } from "../../lib/option-images";
import { EMPTY_HISTORY, loadHistory, subscribeHistory } from "../../lib/storage";

const noopSubscribe = () => () => {};

function formatTime(timestamp: number): string {
  if (!timestamp) return "较早记录";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "较早记录";
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function HistoryPage() {
  const ready = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const history = useSyncExternalStore(subscribeHistory, loadHistory, () => EMPTY_HISTORY);
  const calorieHistory = useSyncExternalStore(
    subscribeCalorieHistory,
    loadCalorieHistory,
    () => EMPTY_CALORIE_HISTORY,
  );

  return (
    <PageShell
      className="history-page"
      brandHref="/"
      brandLabel="返回就这个首页"
    >
      <section className="history-hero">
        <div className="eyebrow"><span>每一次</span> 都是当时最好的答案</div>
        <h1>历史选择</h1>
      </section>

      <CalorieHeatmap
        selectionHistory={history}
        calorieHistory={calorieHistory}
        ready={ready}
      />

      <section className="history-panel">
        <div className="history-panel-head">
          <span>选择记录</span>
          <div className="history-panel-actions">
            <b>{ready ? `${history.length} 条` : "正在整理…"}</b>
          </div>
        </div>

        {ready && history.length > 0 ? (
          <div className="history-timeline">
            {history.map((item, index) => {
              const date = item.timestamp ? new Date(item.timestamp) : null;
              const iso = date && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined;
              return (
                <article className="timeline-item" key={`${item.timestamp}-${item.name}-${index}`}>
                  <div className="timeline-dot" aria-hidden="true">
                    {/* Local static category thumbnail. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={getHistoryPhotoPath(item) ?? "/images/home-cooking.jpg"} alt="" loading="lazy" />
                  </div>
                  <div className="timeline-copy">
                    <h2>{item.name}</h2>
                    <p>
                      {item.brand ? `${item.brand} · ` : ""}{item.kind}
                      <span className="timeline-kcal-chip">约 {getSelectionCalories(item)} kcal</span>
                    </p>
                  </div>
                  <time dateTime={iso}>{formatTime(item.timestamp)}</time>
                </article>
              );
            })}
          </div>
        ) : ready ? (
          <div className="history-empty">
            <span aria-hidden="true">🍽️</span>
            <h2>还没有选择记录</h2>
            <p>回首页抽一次，答案和时间就会被记在这里。</p>
            <Link href="/">去帮我决定</Link>
          </div>
        ) : null}
      </section>
    </PageShell>
  );
}
