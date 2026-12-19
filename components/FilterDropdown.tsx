"use client";

import { useCallback, useEffect, useId, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";

type FilterDropdownProps = {
  mode: "food" | "drink";
  drinkZone: "奶茶" | "咖啡";
  value: string;
  options: string[];
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onSelect: (value: string) => void;
};

export function FilterDropdown({
  mode,
  drinkZone,
  value,
  options,
  open,
  onToggle,
  onClose,
  onSelect,
}: FilterDropdownProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const wasOpenRef = useRef(false);
  const menuId = useId();
  const isFood = mode === "food";
  const allOptionLabel = isFood ? "全部美食" : `全部${drinkZone}`;
  const isFiltered = value !== "随便";
  const triggerText = isFiltered ? value : allOptionLabel;
  const triggerPrefix = isFood ? "分类" : "品牌";
  const menuTitle = isFood ? "按大类筛选" : `按${drinkZone}品牌筛选`;
  const countLabel = isFood ? `${options.length} 类` : `${options.length} 个`;
  const menuAriaLabel = isFood ? "美食大类" : `${drinkZone}品牌`;
  const allItems = useMemo(() => ["随便", ...options], [options]);

  const focusOption = useCallback((index: number) => {
    if (!allItems.length) return;
    const normalized = (index + allItems.length) % allItems.length;
    const target = optionRefs.current[normalized];
    target?.focus();
    target?.scrollIntoView({ block: "nearest" });
  }, [allItems.length]);

  const closeAndReturnFocus = useCallback(() => {
    onClose();
    requestAnimationFrame(() => triggerRef.current?.focus());
  }, [onClose]);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;
    const selectedIndex = Math.max(0, allItems.indexOf(value));
    const frame = requestAnimationFrame(() => focusOption(selectedIndex));
    return () => cancelAnimationFrame(frame);
  }, [open, allItems, value, focusOption]);

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!open) return;
    const activeIndex = optionRefs.current.findIndex((element) => element === document.activeElement);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAndReturnFocus();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      focusOption(activeIndex + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusOption(activeIndex - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusOption(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusOption(allItems.length - 1);
    } else if (event.key === "Tab") {
      onClose();
    }
  }

  return (
    <div className="filter-group">
      <div className="category-dropdown" onKeyDown={handleMenuKeyDown}>
        <button
          ref={triggerRef}
          type="button"
          className={`filter-shortcut category-trigger${isFiltered ? " selected" : ""}`}
          onClick={onToggle}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={open ? menuId : undefined}
        >
          <svg
            className="ctrl-icon"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            {isFood ? (
              <>
                <rect x="2.2" y="2.2" width="4.5" height="4.5" rx="1" />
                <rect x="9.3" y="2.2" width="4.5" height="4.5" rx="1" />
                <rect x="2.2" y="9.3" width="4.5" height="4.5" rx="1" />
                <rect x="9.3" y="9.3" width="4.5" height="4.5" rx="1" />
              </>
            ) : (
              <path d="M8 2.1L13.9 8 8 13.9 2.1 8Z" />
            )}
          </svg>
          <span className="trigger-prefix">{triggerPrefix}</span>
          <strong className="trigger-value">{triggerText}</strong>
          <svg
            className="chevron"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m4 6 4 4 4-4" />
          </svg>
        </button>

        {open && (
          <div className={`category-menu${isFood ? "" : " brand-menu"}`} id={menuId}>
            <div className="category-menu-head">
              <b>{menuTitle}</b>
              <small>{countLabel}</small>
            </div>
            <div
              className={`category-grid${isFood ? "" : " brand-grid"}`}
              role="listbox"
              aria-label={menuAriaLabel}
            >
              {allItems.map((item, index) => {
                const isAll = item === "随便";
                const selected = value === item;
                return (
                  <button
                    key={item}
                    ref={(element) => {
                      optionRefs.current[index] = element;
                    }}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    tabIndex={-1}
                    className={`${selected ? "selected" : ""}${isAll ? " filter-all-option" : ""}`}
                    onClick={() => {
                      onSelect(item);
                      closeAndReturnFocus();
                    }}
                  >
                    {isAll ? `${allOptionLabel}（不限）` : item}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
      {isFiltered && (
        <button
          type="button"
          className="filter-clear"
          onClick={() => {
            onSelect("随便");
            onClose();
          }}
          aria-label="清除筛选"
        >
          清除
        </button>
      )}
    </div>
  );
}
