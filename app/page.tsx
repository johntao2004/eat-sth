"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { AiPreferenceBar } from "../components/AiPreferenceBar";
import { FilterDropdown } from "../components/FilterDropdown";
import { OptionManager } from "../components/OptionManager";
import { OptionVisual } from "../components/OptionVisual";
import { PageShell } from "../components/PageShell";
import { requestAiRecommend } from "../lib/ai-client";
import type { AiPickState } from "../lib/ai-types";
import { estimateSelectionCalories } from "../lib/calorie-estimate";
import { drinkEmoji, drinkOptions, foodCategories, foodOptions } from "../lib/catalog";
import { deleteOptionImage, saveOptionImage } from "../lib/image-store";
import { getHistoryPhotoPath } from "../lib/option-images";
import {
  applyBuiltinEdit,
  newestCustomOptions,
  normalizeOptionGroup,
  normalizeOptionName,
  optionIdentity,
  optionKey,
  referencedImageIds,
} from "../lib/option-helpers";
import {
  EMPTY_HISTORY,
  EMPTY_OPTION_SETTINGS,
  loadHistory,
  loadOptionSettings,
  persistOptionSettings,
  saveHistory,
  subscribeHistory,
  subscribeOptionSettings,
} from "../lib/storage";
import type { AddOptionInput, AddOptionResult, DrinkKind, HistoryItem, Mode, Option } from "../lib/types";

export default function Home() {
  const [mode, setMode] = useState<Mode>("food");
  const [filter, setFilter] = useState("随便");
  const [drinkZone, setDrinkZone] = useState<DrinkKind>("奶茶");
  const [result, setResult] = useState<Option | null>(null);
  const [pendingRecord, setPendingRecord] = useState<HistoryItem | null>(null);
  const [recordedCurrent, setRecordedCurrent] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [celebration, setCelebration] = useState(0);
  const [foodCategoryOpen, setFoodCategoryOpen] = useState(false);
  const [drinkBrandOpen, setDrinkBrandOpen] = useState(false);
  const [aiMenuOpen, setAiMenuOpen] = useState(false);
  const [optionManagerOpen, setOptionManagerOpen] = useState(false);
  const [aiPick, setAiPick] = useState<AiPickState | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");

  const filterAreaRef = useRef<HTMLDivElement>(null);
  const spinTimerRef = useRef<number | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);

  const history = useSyncExternalStore(subscribeHistory, loadHistory, () => EMPTY_HISTORY);
  const optionSettings = useSyncExternalStore(subscribeOptionSettings, loadOptionSettings, () => EMPTY_OPTION_SETTINGS);
  const { custom: customOptions, removed: removedOptionKeys, edits: builtinEdits } = optionSettings;

  useEffect(() => () => {
    if (spinTimerRef.current !== null) {
      window.clearInterval(spinTimerRef.current);
      spinTimerRef.current = null;
    }
    aiAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (!foodCategoryOpen && !drinkBrandOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!filterAreaRef.current?.contains(event.target as Node)) {
        setFoodCategoryOpen(false);
        setDrinkBrandOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setFoodCategoryOpen(false);
        setDrinkBrandOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [foodCategoryOpen, drinkBrandOpen]);

  const removedSet = useMemo(() => new Set(removedOptionKeys), [removedOptionKeys]);
  const builtinEditMap = useMemo(() => new Map(builtinEdits.map((edit) => [edit.builtinKey, edit])), [builtinEdits]);

  const availableFoodOptions = useMemo(() => [
    ...newestCustomOptions(customOptions.filter((option) => !option.kind)),
    ...foodOptions
      .filter((option) => !removedSet.has(option.builtinKey ?? optionKey(option)))
      .map((option) => applyBuiltinEdit(option, builtinEditMap.get(option.builtinKey ?? optionKey(option)))),
  ], [customOptions, removedSet, builtinEditMap]);

  const availableDrinkOptions = useMemo(() => [
    ...newestCustomOptions(customOptions.filter((option) => Boolean(option.kind))),
    ...drinkOptions
      .filter((option) => !removedSet.has(option.builtinKey ?? optionKey(option)))
      .map((option) => applyBuiltinEdit(option, builtinEditMap.get(option.builtinKey ?? optionKey(option)))),
  ], [customOptions, removedSet, builtinEditMap]);

  const activeFoodFilters = useMemo(() => [
    "随便",
    ...foodCategories.filter((category) => availableFoodOptions.some((option) => option.tags.includes(category))),
  ], [availableFoodOptions]);

  const activeFilters = useMemo(() => {
    if (mode === "food") return activeFoodFilters;
    const brands = availableDrinkOptions
      .filter((item) => item.kind === drinkZone)
      .map((item) => item.brand)
      .filter((brand): brand is string => Boolean(brand));
    return ["随便", ...Array.from(new Set(brands))];
  }, [mode, drinkZone, activeFoodFilters, availableDrinkOptions]);

  const effectiveFilter = filter !== "随便" && activeFilters.includes(filter) ? filter : "随便";

  const dropdownOptions = useMemo(
    () => (mode === "food" ? activeFoodFilters.slice(1) : activeFilters.slice(1)),
    [mode, activeFoodFilters, activeFilters],
  );

  const pool = useMemo(() => {
    if (mode === "food") {
      return effectiveFilter === "随便"
        ? availableFoodOptions
        : availableFoodOptions.filter((item) => item.tags.includes(effectiveFilter));
    }
    const zoneOptions = availableDrinkOptions.filter((item) => item.kind === drinkZone);
    return effectiveFilter === "随便" ? zoneOptions : zoneOptions.filter((item) => item.brand === effectiveFilter);
  }, [mode, effectiveFilter, drinkZone, availableFoodOptions, availableDrinkOptions]);

  const poolKey = `${mode}:${mode === "drink" ? drinkZone : "food"}:${effectiveFilter}`;

  const candidateAiPick = aiPick && aiPick.poolKey === poolKey ? aiPick : null;

  const { drawPool, activeAiPick } = useMemo(() => {
    if (!candidateAiPick) return { drawPool: pool, activeAiPick: null };
    const idSet = new Set(candidateAiPick.ids);
    const filtered = pool.filter((item) => idSet.has(optionIdentity(item)));
    if (filtered.length === 0) return { drawPool: pool, activeAiPick: null };
    return { drawPool: filtered, activeAiPick: candidateAiPick };
  }, [pool, candidateAiPick]);

  const activeAiNote = result && activeAiPick ? activeAiPick.notes[optionIdentity(result)] : undefined;

  function clearAiState() {
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    setAiLoading(false);
    setAiPick(null);
    setAiError("");
  }

  function stopSpinning() {
    if (spinTimerRef.current !== null) {
      window.clearInterval(spinTimerRef.current);
      spinTimerRef.current = null;
    }
    setSpinning(false);
  }

  function changeMode(next: Mode) {
    stopSpinning();
    clearAiState();
    setMode(next);
    setFilter("随便");
    setResult(null);
    setFoodCategoryOpen(false);
    setDrinkBrandOpen(false);
    setAiMenuOpen(false);
  }

  function changeDrinkZone(next: DrinkKind) {
    stopSpinning();
    clearAiState();
    setDrinkZone(next);
    setFilter("随便");
    setResult(null);
    setDrinkBrandOpen(false);
    setAiMenuOpen(false);
  }

  function changeFilter(next: string) {
    clearAiState();
    setFilter(next);
  }

  async function addManagedOption({ tab, name, group, emoji, imageBlob, visualCustomized }: AddOptionInput): Promise<AddOptionResult> {
    const cleanName = normalizeOptionName(name);
    const cleanGroup = normalizeOptionGroup(group);
    if (!cleanName) return { ok: false, message: "先填写一个名称" };
    if (!cleanGroup) return { ok: false, message: tab === "food" ? "请选择所属大类" : "请填写品牌名称" };

    let next: Option;
    if (tab === "food") {
      const reference = foodOptions.find((option) => option.tags.includes(cleanGroup));
      next = {
        name: cleanName,
        emoji: emoji || reference?.emoji || "🍽️",
        tags: [cleanGroup, "自定义"],
        note: `今天就吃${cleanName}，这是你亲手加进随机池的答案`,
        color: reference?.color ?? "#cf8585",
        customId: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        createdAt: Date.now(),
      };
    } else {
      const reference = drinkOptions.find((option) => option.kind === tab && option.brand === cleanGroup);
      next = {
        name: cleanName,
        emoji: emoji || drinkEmoji(cleanName, tab),
        tags: [tab, cleanGroup, "自定义"],
        note: `去${cleanGroup}点一杯${cleanName}，这是你加进随机池的答案`,
        color: reference?.color ?? "#c98783",
        brand: cleanGroup,
        kind: tab,
        customId: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        createdAt: Date.now(),
      };
    }

    const key = optionKey(next);
    const activeOptions = tab === "food"
      ? availableFoodOptions
      : availableDrinkOptions.filter((option) => option.kind === tab);
    if (activeOptions.some((option) => optionKey(option) === key)) {
      return { ok: false, message: `“${cleanName}”已经在这个分类里了` };
    }
    if (removedSet.has(key)) {
      const nextRemovedKeys = removedOptionKeys.filter((item) => item !== key);
      const persisted = persistOptionSettings(customOptions, nextRemovedKeys, builtinEdits);
      if (!persisted.ok) return persisted;
      return {
        ok: true,
        message: visualCustomized ? `已恢复内置“${cleanName}”，会继续使用原有图标` : `已重新启用“${cleanName}”`,
      };
    }

    if (imageBlob) {
      try {
        next.imageId = await saveOptionImage(imageBlob);
      } catch {
        return { ok: false, message: "图片没能保存到当前设备，请重试或改用图标" };
      }
    }

    const nextCustomOptions = [next, ...customOptions];
    const persisted = persistOptionSettings(nextCustomOptions, removedOptionKeys, builtinEdits);
    if (!persisted.ok) {
      if (next.imageId) void deleteOptionImage(next.imageId).catch(() => undefined);
      return persisted;
    }
    return { ok: true, message: `已添加“${cleanName}”，会参与下一次随机` };
  }

  async function updateManagedOption(
    original: Option,
    { tab, name, group, emoji, imageBlob, existingImageId }: AddOptionInput,
  ): Promise<AddOptionResult> {
    const cleanName = normalizeOptionName(name);
    const cleanGroup = normalizeOptionGroup(group);
    if (!cleanName) return { ok: false, message: "先填写一个名称" };
    if (!cleanGroup) return { ok: false, message: tab === "food" ? "请选择所属大类" : "请填写品牌名称" };

    const candidate: Option = tab === "food"
      ? { ...original, name: cleanName, emoji, tags: [cleanGroup, ...original.tags.slice(1)], brand: undefined, kind: undefined }
      : { ...original, name: cleanName, emoji, tags: [tab, cleanGroup, ...original.tags.slice(2)], brand: cleanGroup, kind: tab };

    const activeOptions = tab === "food"
      ? availableFoodOptions
      : availableDrinkOptions.filter((option) => option.kind === tab);
    const staticOptions = tab === "food"
      ? foodOptions
      : drinkOptions.filter((option) => option.kind === tab);
    const originalId = optionIdentity(original);
    const candidateKey = optionKey(candidate);
    const collidesWithActive = activeOptions.some((option) => optionIdentity(option) !== originalId && optionKey(option) === candidateKey);
    const collidesWithBuiltin = staticOptions.some((option) => option.builtinKey !== original.builtinKey && optionKey(option) === candidateKey);
    if (collidesWithActive || collidesWithBuiltin) {
      return { ok: false, message: `“${cleanName}”已经在这个分类里了` };
    }

    let nextImageId = existingImageId;
    let savedImageId: string | undefined;
    if (imageBlob) {
      try {
        savedImageId = await saveOptionImage(imageBlob);
        nextImageId = savedImageId;
      } catch {
        return { ok: false, message: "图片没能保存到当前设备，请重试或改用图标" };
      }
    }

    let nextCustomOptions = customOptions;
    let nextBuiltinEdits = builtinEdits;
    if (original.customId) {
      const updated: Option = tab === "food"
        ? {
            ...original,
            name: cleanName,
            emoji,
            imageId: nextImageId,
            tags: [cleanGroup, "自定义"],
            note: `今天就吃${cleanName}，这是你亲手加进随机池的答案`,
          }
        : {
            ...original,
            name: cleanName,
            emoji,
            imageId: nextImageId,
            tags: [tab, cleanGroup, "自定义"],
            note: `去${cleanGroup}点一杯${cleanName}，这是你加进随机池的答案`,
            brand: cleanGroup,
            kind: tab,
          };
      nextCustomOptions = customOptions.map((option) => (option.customId === original.customId ? updated : option));
    } else {
      const builtinKey = original.builtinKey ?? optionKey(original);
      const base = [...foodOptions, ...drinkOptions].find((option) => option.builtinKey === builtinKey);
      const isDefault = Boolean(
        base
        && cleanName === base.name
        && cleanGroup === (base.brand ?? base.tags[0])
        && emoji === base.emoji
        && !nextImageId,
      );
      nextBuiltinEdits = isDefault
        ? builtinEdits.filter((edit) => edit.builtinKey !== builtinKey)
        : [...builtinEdits.filter((edit) => edit.builtinKey !== builtinKey), { builtinKey, name: cleanName, group: cleanGroup, emoji, imageId: nextImageId }];
    }

    const persisted = persistOptionSettings(nextCustomOptions, removedOptionKeys, nextBuiltinEdits);
    if (!persisted.ok) {
      if (savedImageId) void deleteOptionImage(savedImageId).catch(() => undefined);
      return persisted;
    }

    if (result && optionIdentity(result) === originalId) setResult(null);

    const oldImageId = original.imageId;
    if (oldImageId && oldImageId !== nextImageId && !referencedImageIds(nextCustomOptions, nextBuiltinEdits).has(oldImageId)) {
      void deleteOptionImage(oldImageId).catch(() => undefined);
    }
    return { ok: true, message: `已保存“${cleanName}”的修改` };
  }

  function removeManagedOption(option: Option): AddOptionResult {
    const identity = optionIdentity(option);
    if (option.customId) {
      const nextCustomOptions = customOptions.filter((item) => item.customId !== option.customId);
      const persisted = persistOptionSettings(nextCustomOptions, removedOptionKeys, builtinEdits);
      if (!persisted.ok) return persisted;
      if (option.imageId && !referencedImageIds(nextCustomOptions, builtinEdits).has(option.imageId)) {
        void deleteOptionImage(option.imageId).catch(() => undefined);
      }
    } else {
      const key = option.builtinKey ?? optionKey(option);
      const nextRemovedKeys = removedOptionKeys.includes(key) ? removedOptionKeys : [...removedOptionKeys, key];
      const nextBuiltinEdits = builtinEdits.filter((edit) => edit.builtinKey !== key);
      const persisted = persistOptionSettings(customOptions, nextRemovedKeys, nextBuiltinEdits);
      if (!persisted.ok) return persisted;
      if (option.imageId && !referencedImageIds(customOptions, nextBuiltinEdits).has(option.imageId)) {
        void deleteOptionImage(option.imageId).catch(() => undefined);
      }
    }
    if (result && optionIdentity(result) === identity) setResult(null);
    return { ok: true, message: `已删除“${option.name}”` };
  }

  function bulkRemoveManagedOptions(options: Option[]): AddOptionResult {
    const uniqueOptions = Array.from(new Map(options.map((option) => [optionIdentity(option), option])).values());
    if (!uniqueOptions.length) return { ok: false, message: "请先选择要删除的选项" };

    const customIds = new Set(uniqueOptions.flatMap((option) => (option.customId ? [option.customId] : [])));
    const builtinKeys = new Set(uniqueOptions.flatMap((option) => (option.customId ? [] : [option.builtinKey ?? optionKey(option)])));
    const nextCustomOptions = customOptions.filter((option) => !option.customId || !customIds.has(option.customId));
    const nextRemovedKeys = Array.from(new Set([...removedOptionKeys, ...builtinKeys]));
    const nextBuiltinEdits = builtinEdits.filter((edit) => !builtinKeys.has(edit.builtinKey));
    const persisted = persistOptionSettings(nextCustomOptions, nextRemovedKeys, nextBuiltinEdits);
    if (!persisted.ok) return persisted;

    const retainedImages = referencedImageIds(nextCustomOptions, nextBuiltinEdits);
    new Set(uniqueOptions.flatMap((option) => (option.imageId ? [option.imageId] : []))).forEach((imageId) => {
      if (!retainedImages.has(imageId)) void deleteOptionImage(imageId).catch(() => undefined);
    });
    if (result && uniqueOptions.some((option) => optionIdentity(option) === optionIdentity(result))) setResult(null);
    return { ok: true, message: `已批量删除 ${uniqueOptions.length} 个选项` };
  }

  function resetManagedOptions(): AddOptionResult {
    const persisted = persistOptionSettings(customOptions, [], []);
    if (!persisted.ok) return persisted;
    const retainedImages = referencedImageIds(customOptions, []);
    builtinEdits.forEach((edit) => {
      if (edit.imageId && !retainedImages.has(edit.imageId)) {
        void deleteOptionImage(edit.imageId).catch(() => undefined);
      }
    });
    setFilter("随便");
    setResult(null);
    return { ok: true, message: "已恢复所有内置选项和原始内容，自定义选项已保留" };
  }

  function pickFrom(sourcePool: Option[], labelOverride?: string) {
    if (spinning || sourcePool.length === 0) return;
    if (spinTimerRef.current !== null) {
      window.clearInterval(spinTimerRef.current);
      spinTimerRef.current = null;
    }

    const previousName = result?.name;
    const currentPool = sourcePool;
    const currentMode = mode;
    const currentFilter = effectiveFilter;
    const currentDrinkZone = drinkZone;

    setSpinning(true);
    setPendingRecord(null);
    setRecordedCurrent(false);
    let steps = 0;
    spinTimerRef.current = window.setInterval(() => {
      setResult(currentPool[Math.floor(Math.random() * currentPool.length)]);
      steps += 1;
      if (steps >= 12) {
        if (spinTimerRef.current !== null) {
          window.clearInterval(spinTimerRef.current);
          spinTimerRef.current = null;
        }
        const candidates = currentPool.length > 1 ? currentPool.filter((item) => item.name !== previousName) : currentPool;
        const winner = candidates[Math.floor(Math.random() * candidates.length)];
        setResult(winner);
        setSpinning(false);
        setCelebration((value) => value + 1);

        const kindLabel = labelOverride
          ?? (currentMode === "food" ? (currentFilter === "随便" ? "随机美食" : currentFilter) : winner.kind ?? currentDrinkZone);
        setPendingRecord({
          name: winner.name,
          emoji: winner.emoji,
          timestamp: Date.now(),
          kind: kindLabel,
          brand: winner.brand,
          estimatedCalories: estimateSelectionCalories({
            name: winner.name,
            kind: kindLabel,
            brand: winner.brand,
          }),
        });
      }
    }, 70);
  }

  function confirmPick() {
    if (!pendingRecord || recordedCurrent) return;
    const nextHistory: HistoryItem[] = [
      { ...pendingRecord, timestamp: Date.now() },
      ...loadHistory(),
    ];
    saveHistory(nextHistory);
    setRecordedCurrent(true);
  }

  function pickOne() {
    pickFrom(drawPool);
  }

  async function runAiRecommend(preference: string) {
    if (spinning || pool.length === 0) return;
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    const requestPoolKey = poolKey;
    const requestPool = pool;

    setAiLoading(true);
    setAiError("");
    try {
      const response = await requestAiRecommend({
        mode,
        drinkZone,
        preference,
        pool: requestPool,
        history,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;

      if (!response.ok) {
        setAiError(response.message);
        return;
      }

      const idSet = new Set(response.matchedIds);
      const matchedOptions = requestPool.filter((item) => idSet.has(optionIdentity(item)));
      if (matchedOptions.length === 0) {
        setAiError("没有匹配到现有池子里的选项，换个说法试试吧");
        return;
      }

      setAiPick({
        poolKey: requestPoolKey,
        preference,
        reason: response.reason,
        ids: matchedOptions.map((item) => optionIdentity(item)),
        notes: response.notes,
      });
      setAiMenuOpen(false);
      pickFrom(matchedOptions);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof Error && error.name === "AbortError") return;
      setAiError("AI 服务暂时连接不上，已为你保留本地随机");
    } finally {
      if (aiAbortRef.current === controller) {
        aiAbortRef.current = null;
        setAiLoading(false);
      }
    }
  }

  const latestHistory = history[0];
  const latestTimeLabel = latestHistory?.timestamp
    ? new Date(latestHistory.timestamp).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })
    : "较早记录";

  return (
    <PageShell
      brandHref="/"
      brandLabel="就这个首页"
      topbarAction={(
        <div className="topbar-actions">
          <button
            className={`topbar-link topbar-action-button${activeAiPick ? " is-active" : ""}`}
            type="button"
            onClick={() => {
              setFoodCategoryOpen(false);
              setDrinkBrandOpen(false);
              setAiMenuOpen(true);
            }}
            aria-haspopup="dialog"
            disabled={spinning || pool.length === 0}
          >
            <span className="topbar-ai-spark" aria-hidden="true">✦</span>
            <span>{activeAiPick ? `AI · ${activeAiPick.preference}` : "AI 精选"}</span>
          </button>
          <button
            className="topbar-link topbar-action-button"
            type="button"
            onClick={() => setOptionManagerOpen(true)}
            aria-haspopup="dialog"
            disabled={spinning}
          >
            <svg className="ctrl-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
            </svg>
            <span>管理选项</span>
          </button>
        </div>
      )}
      showThirdFloaty
    >
      <section className="hero" id="top">
        <div className="eyebrow"><span>今日份</span> 选择困难救星</div>
        <h1>别想了，<em>就选这个。</em></h1>

        <div className="picker-shell">
          <div className="picker-header" ref={filterAreaRef}>
            <div className="picker-switch-group">
              <div className="mode-tabs" role="group" aria-label="选择类型">
                <button
                  type="button"
                  className={mode === "food" ? "active" : ""}
                  onClick={() => changeMode("food")}
                  aria-pressed={mode === "food"}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 11h16a8 8 0 0 1-16 0Z" />
                    <path d="M7 19h10" />
                    <path d="M9 7V5m3 2V4m3 3V5" />
                  </svg>
                  <span className="tab-text">吃什么</span>
                </button>
                <button
                  type="button"
                  className={mode === "drink" ? "active" : ""}
                  onClick={() => changeMode("drink")}
                  aria-pressed={mode === "drink"}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M6 8h12l-1.2 11a2 2 0 0 1-2 1.8H9.2a2 2 0 0 1-2-1.8Z" />
                    <path d="M5 8h14" />
                    <path d="M12 8l2-4.5" />
                  </svg>
                  <span className="tab-text">喝什么</span>
                </button>
              </div>

              {mode === "drink" && (
                <div className="drink-switch-wrapper">
                  <label className="drink-switch">
                    <input
                      type="checkbox"
                      checked={drinkZone === "咖啡"}
                      onChange={(event) => changeDrinkZone(event.target.checked ? "咖啡" : "奶茶")}
                      aria-label="切换奶茶和咖啡"
                    />
                    <span className="drink-switch-label tea-label">奶茶</span>
                    <span className="drink-switch-label coffee-label">咖啡</span>
                  </label>
                </div>
              )}
            </div>

            <div className="filter-area">
              <FilterDropdown
                mode={mode}
                drinkZone={drinkZone}
                value={effectiveFilter}
                options={dropdownOptions}
                open={mode === "food" ? foodCategoryOpen : drinkBrandOpen}
                onToggle={() => (mode === "food" ? setFoodCategoryOpen((open) => !open) : setDrinkBrandOpen((open) => !open))}
                onClose={() => {
                  setFoodCategoryOpen(false);
                  setDrinkBrandOpen(false);
                }}
                onSelect={changeFilter}
              />
              <span className="pool-meta" aria-live="polite">
                <b>{drawPool.length}</b>{mode === "drink" ? " 款可选" : " 个可选"}
              </span>
            </div>
          </div>

          <div
            className={`result-card ${result ? "has-result" : ""} ${spinning ? "is-spinning" : ""}`}
            style={result ? ({ "--accent": result.color } as CSSProperties) : undefined}
          >
            {result && !spinning && (
              <div className="confetti-burst" key={`confetti-${celebration}`} aria-hidden="true">
                {Array.from({ length: 8 }, (_, index) => <i key={index} />)}
              </div>
            )}
            {result ? (
              <div className="result-content" key={`result-${celebration}`}>
                <span className="result-kicker">
                  {spinning ? "命运正在思考…" : result.brand ? `今天去 ${result.brand}` : "今天就决定是"}
                </span>
                <OptionVisual option={result} className="result-visual" />
                <div className="result-title-row">
                  <h2>{result.name}</h2>
                </div>
                <p>{!spinning && activeAiNote ? activeAiNote : result.note}</p>
                <div className="result-tags">
                  {!spinning && activeAiNote && <span className="result-ai-badge">✦ AI 精选</span>}
                  {result.tags
                    .filter((tag) => tag !== result.brand)
                    .slice(0, 2)
                    .map((tag) => <span key={tag}>#{tag}</span>)}
                </div>
              </div>
            ) : (
              <div className="empty-state">
                <div className="empty-plate"><span aria-hidden="true">{mode === "food" ? "🍽️" : "🥤"}</span></div>
                <h2>答案就在下一秒</h2>
                <p>点下方按钮，直接交给我决定</p>
              </div>
            )}
          </div>

          <div className={`picker-action-row${result && !spinning ? " has-confirm" : ""}`}>
            {result && !spinning ? (
              <>
                <button
                  className="pick-button"
                  type="button"
                  onClick={confirmPick}
                  disabled={!pendingRecord || recordedCurrent}
                >
                  <span className="button_top">
                    <span className="spark" aria-hidden="true">{recordedCurrent ? "✓" : "✦"}</span>
                    <span className="button-label">
                      {recordedCurrent ? "已记入历史" : "就这个"}
                    </span>
                  </span>
                </button>
                <button
                  className="reroll-button"
                  type="button"
                  onClick={pickOne}
                  disabled={spinning || aiLoading || drawPool.length === 0}
                >
                  {activeAiPick ? "在精选池重抽" : "算了，再来一次"}
                </button>
              </>
            ) : (
              <button className="pick-button" type="button" onClick={pickOne} disabled={spinning || aiLoading || drawPool.length === 0}>
                <span className="button_top">
                  <span className="spark" aria-hidden="true">✦</span>
                  <span className="button-label">
                    {spinning
                      ? "正在抽选…"
                      : drawPool.length === 0
                        ? "请先添加选项"
                        : activeAiPick ? "从精选池抽一个" : "帮我决定"}
                  </span>
                </span>
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="lower-section">
        <div className="recent-choice">
          <div className="recent-heading">
            <span className="section-label">最近一次选择</span>
            <Link className="history-link" href="/history">历史选择 <span aria-hidden="true">→</span></Link>
          </div>
          {latestHistory ? (
            <div className="history-item latest-item">
              <span className="history-thumb" aria-hidden="true">
                {/* Local static category thumbnail. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={getHistoryPhotoPath(latestHistory) ?? "/images/home-cooking.jpg"} alt="" loading="lazy" />
              </span>
              <div>
                <b>{latestHistory.name}</b>
                <em>{latestHistory.brand ? `${latestHistory.brand} · ` : ""}{latestHistory.kind}</em>
              </div>
              <small>{latestTimeLabel}</small>
            </div>
          ) : <p className="no-history">你的选择记录，会悄悄出现在这里。</p>}
        </div>
      </section>

      {aiMenuOpen && (
        <AiPreferenceBar
          key={`${mode}:${drinkZone}`}
          mode={mode}
          drinkZone={drinkZone}
          loading={aiLoading}
          disabled={spinning || pool.length === 0}
          activePick={activeAiPick}
          activeCount={drawPool.length}
          totalCount={pool.length}
          errorMessage={aiError}
          onClose={() => setAiMenuOpen(false)}
          onSubmit={runAiRecommend}
          onClear={clearAiState}
          onDismissError={() => setAiError("")}
        />
      )}

      {optionManagerOpen && (
        <OptionManager
          initialTab={mode === "food" ? "food" : drinkZone}
          foods={availableFoodOptions}
          drinks={availableDrinkOptions}
          foodCategories={foodCategories}
          onClose={() => setOptionManagerOpen(false)}
          onAdd={addManagedOption}
          onUpdate={updateManagedOption}
          onRemove={removeManagedOption}
          onBulkRemove={bulkRemoveManagedOptions}
          onReset={resetManagedOptions}
        />
      )}
    </PageShell>
  );
}
