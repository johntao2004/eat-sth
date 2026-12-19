"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { AI_QUICK_CHIPS, MAX_AI_PREFERENCE_LENGTH } from "../lib/ai-client";
import type { AiPickState } from "../lib/ai-types";
import type { DrinkKind, Mode } from "../lib/types";

type AiPreferenceModalProps = {
  mode: Mode;
  drinkZone: DrinkKind;
  loading: boolean;
  disabled: boolean;
  activePick: AiPickState | null;
  activeCount: number;
  totalCount: number;
  errorMessage: string;
  onClose: () => void;
  onSubmit: (preference: string) => void;
  onClear: () => void;
  onDismissError: () => void;
};

export function AiPreferenceBar({
  mode,
  drinkZone,
  loading,
  disabled,
  activePick,
  activeCount,
  totalCount,
  errorMessage,
  onClose,
  onSubmit,
  onClear,
  onDismissError,
}: AiPreferenceModalProps) {
  const [draft, setDraft] = useState(activePick?.preference ?? "");
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();

  const chips = mode === "food" ? AI_QUICK_CHIPS.food : AI_QUICK_CHIPS[drinkZone];
  const domainLabel = mode === "food" ? "美食" : drinkZone;
  const placeholder = mode === "food" ? "例如：清淡热乎、不想吃辣" : "例如：清爽解腻、少甜不腻";

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !loading) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [loading, onClose]);

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned || loading || disabled) return;
    onSubmit(cleaned);
  }

  function handleChipClick(chip: string) {
    if (loading || disabled) return;
    setDraft(chip);
    onSubmit(chip);
  }

  return (
    <div className="option-manager-backdrop" onMouseDown={() => !loading && onClose()}>
      <section
        className="option-manager-panel ai-modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={loading}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="option-manager-head">
          <h2 id={titleId}>AI 按偏好精选</h2>
          <button
            className="option-manager-close"
            type="button"
            onClick={onClose}
            aria-label="关闭 AI 筛选"
            disabled={loading}
          >
            ×
          </button>
        </header>

        <div className="ai-modal-body">
          <p className="ai-modal-desc">
            从当前 {totalCount} 个{domainLabel}里，结合时段和近期选择先帮你筛一轮。
          </p>

          <form className="ai-modal-form" onSubmit={handleFormSubmit}>
            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                if (errorMessage) onDismissError();
              }}
              maxLength={MAX_AI_PREFERENCE_LENGTH}
              placeholder={placeholder}
              aria-label="输入你的偏好"
              disabled={loading || disabled}
            />
            <button
              className="ai-modal-submit"
              type="submit"
              disabled={loading || disabled || !draft.trim()}
            >
              {loading ? "挑选中…" : "开始精选"}
            </button>
          </form>

          <div className="ai-modal-section">
            <span className="ai-modal-label">快捷偏好</span>
            <div className="category-grid ai-modal-chips" role="group" aria-label="快捷偏好">
              {chips.map((chip) => {
                const isSelected = activePick?.preference === chip;
                return (
                  <button
                    key={chip}
                    type="button"
                    className={isSelected ? "selected" : ""}
                    aria-pressed={isSelected}
                    disabled={loading || disabled}
                    onClick={() => handleChipClick(chip)}
                  >
                    {chip}
                  </button>
                );
              })}
            </div>
          </div>

          {errorMessage && (
            <p className="ai-modal-error" role="status" aria-live="polite">
              {errorMessage}
            </p>
          )}
        </div>

        <footer className="option-manager-footer ai-modal-footer">
          <span>
            {activePick
              ? `已精选 ${activeCount} 项 · ${activePick.reason}`
              : "未配置 Key 时仍可随时使用本地随机"}
          </span>
          {activePick && (
            <button
              type="button"
              onClick={() => {
                onClear();
                onClose();
              }}
              disabled={loading}
            >
              恢复全部
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}
