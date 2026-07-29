"use client";

import { useEffect, useState } from "react";

type HistoryItem = {
  name: string;
  emoji: string;
  timestamp: number;
  kind: string;
  brand?: string;
};

function formatTime(timestamp: number) {
  if (!timestamp) return "较早记录";
  return new Date(timestamp).toLocaleString("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function HistoryPage() {
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [ready, setReady] = useState(false);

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
    setReady(true);
  }, []);

  return (
    <main className="history-page">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />
      <div className="floaty floaty-one">✦</div>
      <div className="floaty floaty-two">●</div>

      <header className="topbar">
        <a className="brand" href="/" aria-label="返回就这个首页">
          <span className="brand-mark">✦</span>
          <span>就这个</span>
        </a>
      </header>

      <section className="history-hero">
        <div className="eyebrow"><span>每一次</span> 都是当时最好的答案</div>
        <h1>历史选择</h1>
        <p>这里收好你之前交给运气的每一个决定。</p>
      </section>

      <section className="history-panel">
        <div className="history-panel-head">
          <span>选择记录</span>
          <div className="history-panel-actions">
            <a className="back-home" href="/">← 返回抽选</a>
            <b>{ready ? `${history.length} 条` : "正在整理…"}</b>
          </div>
        </div>

        {ready && history.length > 0 ? (
          <div className="history-timeline">
            {history.map((item, index) => (
              <article className="timeline-item" key={`${item.timestamp}-${item.name}-${index}`}>
                <div className="timeline-dot"><span>{item.emoji}</span></div>
                <div className="timeline-copy">
                  <h2>{item.name}</h2>
                  <p>{item.brand ? `${item.brand} · ` : ""}{item.kind}</p>
                </div>
                <time dateTime={item.timestamp ? new Date(item.timestamp).toISOString() : undefined}>{formatTime(item.timestamp)}</time>
              </article>
            ))}
          </div>
        ) : ready ? (
          <div className="history-empty">
            <span>🍽️</span>
            <h2>还没有选择记录</h2>
            <p>回首页抽一次，答案和时间就会被记在这里。</p>
            <a href="/">去帮我决定</a>
          </div>
        ) : null}
      </section>

      <footer><span>✦</span> 每一次选择，都算数 <span>✦</span></footer>
    </main>
  );
}
