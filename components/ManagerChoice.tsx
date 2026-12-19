"use client";

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";

type ManagerChoiceProps = {
  value: string;
  options: string[];
  onChange: (value: string) => void;
  ariaLabel: string;
  className?: string;
  disabled?: boolean;
};

type MenuPosition = {
  left: number;
  top?: number;
  bottom?: number;
  width: number;
  maxHeight: number;
};

export function ManagerChoice({
  value,
  options,
  onChange,
  ariaLabel,
  className = "",
  disabled = false,
}: ManagerChoiceProps) {
  const [open, setOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<MenuPosition | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const initialFocusIndex = useRef(0);
  const menuId = useId();
  const triggerId = `${menuId}-trigger`;

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const margin = 14;
    const gap = 8;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const width = Math.min(360, viewportWidth - margin * 2);
    const alignedLeft = className.includes("option-add-choice") ? rect.left : rect.right - width;
    const left = Math.min(Math.max(margin, alignedLeft), viewportWidth - width - margin);
    const roomBelow = viewportHeight - rect.bottom - gap - margin;
    const roomAbove = rect.top - gap - margin;
    const openAbove = roomBelow < 190 && roomAbove > roomBelow;
    const availableHeight = openAbove ? roomAbove : roomBelow;
    const maxHeight = Math.min(280, Math.max(104, availableHeight), viewportHeight * 0.44);

    setMenuPosition(
      openAbove
        ? { left, bottom: viewportHeight - rect.top + gap, width, maxHeight }
        : { left, top: rect.bottom + gap, width, maxHeight },
    );
  }, [className]);

  const focusOption = useCallback((index: number) => {
    if (!options.length) return;
    const normalizedIndex = (index + options.length) % options.length;
    const option = optionRefs.current[normalizedIndex];
    option?.focus();
    option?.scrollIntoView({ block: "nearest" });
  }, [options]);

  function openMenu(index = Math.max(0, options.indexOf(value))) {
    initialFocusIndex.current = index;
    updateMenuPosition();
    setOpen(true);
  }

  function closeAndFocusTrigger() {
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  }

  function moveFocusFromTrigger(backward: boolean) {
    const dialog = rootRef.current?.closest<HTMLElement>('[role="dialog"]');
    if (!dialog || !triggerRef.current) return;
    const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    )).filter((element) => element.offsetParent !== null);
    const currentIndex = focusable.indexOf(triggerRef.current);
    const next = focusable[currentIndex + (backward ? -1 : 1)];
    setOpen(false);
    requestAnimationFrame(() => next?.focus());
  }

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const reposition = () => updateMenuPosition();
    document.addEventListener("pointerdown", closeOutside);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    const frame = requestAnimationFrame(() => focusOption(initialFocusIndex.current));
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", closeOutside);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open, focusOption, updateMenuPosition]);

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!open) {
      if ((event.key === "ArrowDown" || event.key === "ArrowUp") && event.target === triggerRef.current) {
        event.preventDefault();
        event.stopPropagation();
        openMenu(Math.max(0, options.indexOf(value)));
      }
      return;
    }

    const activeIndex = optionRefs.current.findIndex((option) => option === document.activeElement);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAndFocusTrigger();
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
      focusOption(options.length - 1);
    } else if (event.key === "Tab") {
      event.preventDefault();
      moveFocusFromTrigger(event.shiftKey);
    } else if (event.key.length === 1 && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const searchFrom = activeIndex < 0 ? 0 : activeIndex + 1;
      const key = event.key.toLocaleLowerCase("zh-CN");
      const matchOffset = [...options.slice(searchFrom), ...options.slice(0, searchFrom)]
        .findIndex((option) => option.toLocaleLowerCase("zh-CN").startsWith(key));
      if (matchOffset >= 0) {
        event.preventDefault();
        focusOption((searchFrom + matchOffset) % options.length);
      }
    }
  }

  return (
    <div className={`manager-choice ${className}`} ref={rootRef} onKeyDown={handleKeyDown}>
      <button
        ref={triggerRef}
        id={triggerId}
        className="manager-choice-trigger"
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-controls={open ? menuId : undefined}
        aria-expanded={open}
        aria-label={`${ariaLabel}，当前为${value}`}
        onClick={() => (open ? closeAndFocusTrigger() : openMenu())}
      >
        <span>{value}</span>
        <svg className="manager-choice-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
      {open && menuPosition && createPortal(
        <div
          ref={menuRef}
          id={menuId}
          className={`manager-choice-menu ${className}`}
          role="listbox"
          aria-labelledby={triggerId}
          style={menuPosition}
        >
          {options.map((option, index) => (
            <button
              key={option}
              ref={(element) => {
                optionRefs.current[index] = element;
              }}
              type="button"
              role="option"
              aria-selected={value === option}
              tabIndex={-1}
              className={value === option ? "selected" : ""}
              onClick={() => {
                onChange(option);
                closeAndFocusTrigger();
              }}
            >
              <span>{option}</span>
              {value === option && <i aria-hidden="true">✓</i>}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
