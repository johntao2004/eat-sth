"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { drinkEmoji, ICON_LIBRARY } from "../lib/catalog";
import { loadOptionImage, prepareOptionImage } from "../lib/image-store";
import { MAX_OPTION_GROUP_LENGTH, MAX_OPTION_NAME_LENGTH, optionIdentity } from "../lib/option-helpers";
import type { AddOptionInput, AddOptionResult, ManagerTab, Option } from "../lib/types";
import { ManagerChoice } from "./ManagerChoice";
import { OptionVisual } from "./OptionVisual";

const TABS: ManagerTab[] = ["food", "奶茶", "咖啡"];

type OptionManagerProps = {
  initialTab: ManagerTab;
  foods: Option[];
  drinks: Option[];
  foodCategories: string[];
  onClose: () => void;
  onAdd: (input: AddOptionInput) => Promise<AddOptionResult>;
  onUpdate: (option: Option, input: AddOptionInput) => Promise<AddOptionResult>;
  onRemove: (option: Option) => AddOptionResult;
  onBulkRemove: (options: Option[]) => AddOptionResult;
  onReset: () => AddOptionResult;
};

type OptionRowActionProps = {
  label: "编辑" | "删除";
  tone: "edit" | "delete";
  disabled: boolean;
  ariaLabel: string;
  onClick: () => void;
};

function OptionRowAction({ label, tone, disabled, ariaLabel, onClick }: OptionRowActionProps) {
  return (
    <button
      className={`option-row-action ${tone}`}
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={ariaLabel}
    >
      {tone === "edit" ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 6h18" />
          <path d="M8 6V4h8v2" />
          <path d="M6 6l1 14h10l1-14" />
        </svg>
      )}
      <span>{label}</span>
    </button>
  );
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => element.offsetParent !== null);
}

export function OptionManager({
  initialTab,
  foods,
  drinks,
  foodCategories,
  onClose,
  onAdd,
  onUpdate,
  onRemove,
  onBulkRemove,
  onReset,
}: OptionManagerProps) {
  const [tab, setTab] = useState<ManagerTab>(initialTab);
  const [query, setQuery] = useState("");
  const [groupFilter, setGroupFilter] = useState("全部");
  const [newName, setNewName] = useState("");
  const [newGroup, setNewGroup] = useState(initialTab === "food" ? foodCategories[0] ?? "家常菜" : "");
  const [newEmoji, setNewEmoji] = useState("");
  const [newImageBlob, setNewImageBlob] = useState<Blob | undefined>();
  const [existingImageId, setExistingImageId] = useState<string | undefined>();
  const [newImagePreview, setNewImagePreview] = useState("");
  const [newImageName, setNewImageName] = useState("");
  const [editingOption, setEditingOption] = useState<Option | null>(null);
  const [batchMode, setBatchMode] = useState(false);
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([]);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [imageProcessing, setImageProcessing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState("");

  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const restoreFocusFrameRef = useRef<number | null>(null);
  const tabRefs = useRef<Partial<Record<ManagerTab, HTMLButtonElement | null>>>({});
  const imagePreviewRef = useRef("");
  const imagePreviewOwnedRef = useRef(false);
  const uploadRequestRef = useRef(0);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const uploadLabelRef = useRef<HTMLLabelElement>(null);
  const moreIconsButtonRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const imageInputId = useId();
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const panelId = `${baseId}-panel`;

  const clearDraftImage = useCallback(() => {
    if (imagePreviewRef.current && imagePreviewOwnedRef.current) {
      URL.revokeObjectURL(imagePreviewRef.current);
    }
    imagePreviewRef.current = "";
    imagePreviewOwnedRef.current = false;
    setNewImageBlob(undefined);
    setExistingImageId(undefined);
    setNewImagePreview("");
    setNewImageName("");
    if (imageInputRef.current) imageInputRef.current.value = "";
  }, []);

  const resetDraftVisual = useCallback(() => {
    uploadRequestRef.current += 1;
    clearDraftImage();
    setNewEmoji("");
    setIconPickerOpen(false);
    setImageProcessing(false);
  }, [clearDraftImage]);

  const cancelEditing = useCallback((announce = true) => {
    const previousName = editingOption?.name;
    setEditingOption(null);
    setNewName("");
    setNewGroup(tab === "food" ? foodCategories[0] ?? "家常菜" : "");
    resetDraftVisual();
    if (announce && previousName) setNotice(`已取消编辑“${previousName}”`);
  }, [editingOption, foodCategories, resetDraftVisual, tab]);

  const handleClose = useCallback(() => {
    if (adding) return;
    resetDraftVisual();
    onClose();
  }, [adding, onClose, resetDraftVisual]);

  useEffect(() => {
    if (restoreFocusFrameRef.current !== null) {
      cancelAnimationFrame(restoreFocusFrameRef.current);
      restoreFocusFrameRef.current = null;
    }
    const active = document.activeElement;
    if (
      previousFocusRef.current === null
      && active instanceof HTMLElement
      && !dialogRef.current?.contains(active)
    ) {
      previousFocusRef.current = active;
    }
    closeButtonRef.current?.focus();
    return () => {
      if (imagePreviewRef.current && imagePreviewOwnedRef.current) {
        URL.revokeObjectURL(imagePreviewRef.current);
      }
      const target = previousFocusRef.current;
      restoreFocusFrameRef.current = requestAnimationFrame(() => {
        restoreFocusFrameRef.current = null;
        target?.focus();
      });
    };
  }, []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab" && dialogRef.current) {
        const focusable = getFocusableElements(dialogRef.current);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (!dialogRef.current.contains(active)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }

      if (event.key !== "Escape") return;
      if (iconPickerOpen) {
        event.preventDefault();
        event.stopPropagation();
        setIconPickerOpen(false);
        requestAnimationFrame(() => moreIconsButtonRef.current?.focus());
        return;
      }
      if (editingOption) {
        event.preventDefault();
        event.stopPropagation();
        cancelEditing();
        return;
      }
      if (batchMode) {
        event.preventDefault();
        event.stopPropagation();
        setBatchMode(false);
        setSelectedOptionIds([]);
        setNotice("已退出批量管理");
        return;
      }
      handleClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [handleClose, iconPickerOpen, editingOption, batchMode, cancelEditing]);

  const tabOptions = useMemo(() => {
    if (tab === "food") return foods;
    return drinks.filter((option) => option.kind === tab);
  }, [tab, foods, drinks]);

  const groups = useMemo(
    () =>
      Array.from(
        new Set(
          tabOptions
            .map((option) => (tab === "food" ? option.tags[0] : option.brand))
            .filter((group): group is string => Boolean(group)),
        ),
      ),
    [tab, tabOptions],
  );

  const effectiveGroupFilter = groupFilter !== "全部" && groups.includes(groupFilter) ? groupFilter : "全部";

  const suggestedEmoji = useMemo(() => {
    if (tab === "food") return foods.find((option) => option.tags.includes(newGroup))?.emoji ?? "🍽️";
    return drinkEmoji(newName, tab);
  }, [tab, foods, newGroup, newName]);
  const activeEmoji = newEmoji || suggestedEmoji;
  const iconOptions = ICON_LIBRARY[tab];

  const visibleOptions = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase("zh-CN");
    return tabOptions.filter((option) => {
      const group = tab === "food" ? option.tags[0] : option.brand;
      const matchesGroup = effectiveGroupFilter === "全部" || group === effectiveGroupFilter;
      const matchesQuery = !keyword || `${option.name} ${group ?? ""}`.toLocaleLowerCase("zh-CN").includes(keyword);
      return matchesGroup && matchesQuery;
    });
  }, [tab, tabOptions, effectiveGroupFilter, query]);

  const selectedOptionSet = useMemo(() => new Set(selectedOptionIds), [selectedOptionIds]);
  const allVisibleSelected = visibleOptions.length > 0 && visibleOptions.every((option) => selectedOptionSet.has(optionIdentity(option)));
  const editingIdentity = editingOption ? optionIdentity(editingOption) : null;

  function switchTab(next: ManagerTab) {
    if (adding || imageProcessing) return;
    setTab(next);
    setQuery("");
    setGroupFilter("全部");
    setNewName("");
    setNewGroup(next === "food" ? foodCategories[0] ?? "家常菜" : "");
    setEditingOption(null);
    setBatchMode(false);
    setSelectedOptionIds([]);
    resetDraftVisual();
    setNotice("");
  }

  function handleTabKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const currentIndex = TABS.indexOf(tab);
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = TABS.length - 1;
    const nextTab = TABS[nextIndex];
    switchTab(nextTab);
    requestAnimationFrame(() => tabRefs.current[nextTab]?.focus());
  }

  function beginEdit(option: Option) {
    if (adding || imageProcessing) return;
    resetDraftVisual();
    setEditingOption(option);
    setNewName(option.name);
    setNewGroup(tab === "food" ? option.tags[0] ?? foodCategories[0] ?? "家常菜" : option.brand ?? "");
    setNewEmoji(option.emoji);
    setNotice(`正在编辑“${option.name}”`);

    if (option.imageId) {
      const requestId = uploadRequestRef.current + 1;
      uploadRequestRef.current = requestId;
      setExistingImageId(option.imageId);
      setImageProcessing(true);
      loadOptionImage(option.imageId)
        .then((url) => {
          if (uploadRequestRef.current !== requestId || !url) return;
          imagePreviewRef.current = url;
          imagePreviewOwnedRef.current = false;
          setNewImagePreview(url);
          setNewImageName("当前配图");
        })
        .catch(() => {
          if (uploadRequestRef.current === requestId) {
            setNotice(`正在编辑“${option.name}”，原配图暂时无法预览`);
          }
        })
        .finally(() => {
          if (uploadRequestRef.current === requestId) setImageProcessing(false);
        });
    }

    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    });
  }

  function selectEmoji(emoji: string) {
    clearDraftImage();
    setNewEmoji(emoji);
    setNotice(emoji ? `已选择 ${emoji} 图标` : "已切换为智能匹配图标");
  }

  async function handleImageUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const requestId = uploadRequestRef.current + 1;
    uploadRequestRef.current = requestId;
    setImageProcessing(true);
    setNotice("正在裁剪并压缩图片…");
    try {
      const blob = await prepareOptionImage(file);
      if (uploadRequestRef.current !== requestId) return;
      const previewUrl = URL.createObjectURL(blob);
      clearDraftImage();
      imagePreviewRef.current = previewUrl;
      imagePreviewOwnedRef.current = true;
      setNewImageBlob(blob);
      setNewImagePreview(previewUrl);
      setNewImageName(file.name);
      setIconPickerOpen(false);
      setNotice("图片已准备好，添加后会保存在当前设备");
    } catch (error) {
      if (uploadRequestRef.current === requestId) {
        setNotice(error instanceof Error ? error.message : "图片处理失败，请换一张再试");
      }
    } finally {
      if (uploadRequestRef.current === requestId) setImageProcessing(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (adding || imageProcessing) return;
    setAdding(true);
    try {
      const input: AddOptionInput = {
        tab,
        name: newName,
        group: newGroup,
        emoji: activeEmoji,
        imageBlob: newImageBlob,
        existingImageId,
        visualCustomized: Boolean(newEmoji || newImageBlob || existingImageId),
      };
      const result = editingOption ? await onUpdate(editingOption, input) : await onAdd(input);
      setNotice(result.message);
      if (result.ok) {
        setEditingOption(null);
        setNewName("");
        setNewGroup(tab === "food" ? foodCategories[0] ?? "家常菜" : "");
        resetDraftVisual();
      }
    } finally {
      setAdding(false);
    }
  }

  function handleReset() {
    if (adding) return;
    if (!window.confirm("恢复所有内置选项的删除和修改？你自行添加的内容会继续保留。")) return;
    const result = onReset();
    setNotice(result.message);
    if (result.ok) {
      setGroupFilter("全部");
      setQuery("");
      setEditingOption(null);
      setBatchMode(false);
      setSelectedOptionIds([]);
      setNewName("");
      setNewGroup(tab === "food" ? foodCategories[0] ?? "家常菜" : "");
      resetDraftVisual();
    }
  }

  function handleRemove(option: Option) {
    if (adding || imageProcessing) return;
    const result = onRemove(option);
    setNotice(result.message);
    if (result.ok && editingIdentity && editingIdentity === optionIdentity(option)) {
      setEditingOption(null);
      setNewName("");
      setNewGroup(tab === "food" ? foodCategories[0] ?? "家常菜" : "");
      resetDraftVisual();
    }
  }

  function toggleBatchMode() {
    if (adding || imageProcessing) return;
    if (batchMode) {
      setBatchMode(false);
      setSelectedOptionIds([]);
      setNotice("已退出批量管理");
      return;
    }
    cancelEditing(false);
    setBatchMode(true);
    setSelectedOptionIds([]);
    setNotice("请选择要删除的选项，可先搜索或筛选后全选当前结果");
  }

  function toggleOptionSelection(option: Option) {
    const identity = optionIdentity(option);
    setSelectedOptionIds((current) =>
      current.includes(identity) ? current.filter((item) => item !== identity) : [...current, identity],
    );
  }

  function toggleAllVisible() {
    const visibleIds = visibleOptions.map(optionIdentity);
    setSelectedOptionIds((current) => {
      if (visibleIds.every((identity) => current.includes(identity))) {
        return current.filter((identity) => !visibleIds.includes(identity));
      }
      return Array.from(new Set([...current, ...visibleIds]));
    });
  }

  function handleBulkRemove() {
    if (!selectedOptionIds.length || adding || imageProcessing) return;
    const selected = tabOptions.filter((option) => selectedOptionSet.has(optionIdentity(option)));
    if (!selected.length) {
      setSelectedOptionIds([]);
      setNotice("没有可删除的选项，请重新选择");
      return;
    }
    if (!window.confirm(`确定删除选中的 ${selected.length} 个选项吗？内置选项之后可以通过“恢复默认”找回。`)) return;
    const result = onBulkRemove(selected);
    setNotice(result.message);
    if (result.ok) {
      setSelectedOptionIds([]);
      setBatchMode(false);
    }
  }

  const teaCount = drinks.filter((option) => option.kind === "奶茶").length;
  const coffeeCount = drinks.filter((option) => option.kind === "咖啡").length;
  const activeTabId = `${baseId}-tab-${tab}`;

  return (
    <div className="option-manager-backdrop" onMouseDown={handleClose}>
      <section
        ref={dialogRef}
        className="option-manager-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="option-manager-head">
          <h2 id={titleId}>全部选项管理</h2>
          <button
            ref={closeButtonRef}
            className="option-manager-close"
            type="button"
            onClick={handleClose}
            aria-label="关闭全部选项管理"
            disabled={adding}
          >
            ×
          </button>
        </header>

        <div className="option-manager-tabs" role="tablist" aria-label="选项类型" onKeyDown={handleTabKeyDown}>
          <button
            ref={(element) => { tabRefs.current.food = element; }}
            id={`${baseId}-tab-food`}
            type="button"
            role="tab"
            aria-selected={tab === "food"}
            aria-controls={panelId}
            tabIndex={tab === "food" ? 0 : -1}
            className={tab === "food" ? "active" : ""}
            onClick={() => switchTab("food")}
            disabled={adding || imageProcessing}
          >
            菜品 <b>{foods.length}</b>
          </button>
          <button
            ref={(element) => { tabRefs.current["奶茶"] = element; }}
            id={`${baseId}-tab-奶茶`}
            type="button"
            role="tab"
            aria-selected={tab === "奶茶"}
            aria-controls={panelId}
            tabIndex={tab === "奶茶" ? 0 : -1}
            className={tab === "奶茶" ? "active" : ""}
            onClick={() => switchTab("奶茶")}
            disabled={adding || imageProcessing}
          >
            奶茶 <b>{teaCount}</b>
          </button>
          <button
            ref={(element) => { tabRefs.current["咖啡"] = element; }}
            id={`${baseId}-tab-咖啡`}
            type="button"
            role="tab"
            aria-selected={tab === "咖啡"}
            aria-controls={panelId}
            tabIndex={tab === "咖啡" ? 0 : -1}
            className={tab === "咖啡" ? "active" : ""}
            onClick={() => switchTab("咖啡")}
            disabled={adding || imageProcessing}
          >
            咖啡 <b>{coffeeCount}</b>
          </button>
        </div>

        <div className="option-manager-scroll" id={panelId} role="tabpanel" aria-labelledby={activeTabId}>
          <form ref={formRef} className={`option-add-form${editingOption ? " is-editing" : ""}`} onSubmit={handleSubmit}>
            <div className="option-add-copy">
              <div className="option-add-copy-title">
                <b>{editingOption ? `正在编辑 · ${editingOption.name}` : "添加一个新选项"}</b>
                {editingOption && <em>{editingOption.customId ? "自定义" : "内置"}</em>}
              </div>
              <span>
                {editingOption
                  ? "修改名称、分类/品牌或图标后保存"
                  : tab === "food" ? "填写菜名并选择大类" : `填写${tab}名称和品牌`}
              </span>
            </div>
            <div className={`option-add-fields${tab === "food" ? " is-food" : " is-drink"}`}>
              <label>
                <span>{tab === "food" ? "菜品名称" : `${tab}名称`}</span>
                <input
                  ref={nameInputRef}
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                  maxLength={MAX_OPTION_NAME_LENGTH}
                  disabled={adding || imageProcessing}
                  placeholder={tab === "food" ? "例如：妈妈牌红烧肉" : "例如：桂花拿铁"}
                />
              </label>
              {tab === "food" ? (
                <div className="option-add-field">
                  <span>所属大类</span>
                  <ManagerChoice
                    value={newGroup}
                    options={foodCategories}
                    onChange={setNewGroup}
                    ariaLabel="选择所属大类"
                    className="option-add-choice"
                    disabled={adding || imageProcessing}
                  />
                </div>
              ) : (
                <label>
                  <span>品牌名称</span>
                  <input
                    value={newGroup}
                    onChange={(event) => setNewGroup(event.target.value)}
                    maxLength={MAX_OPTION_GROUP_LENGTH}
                    disabled={adding || imageProcessing}
                    placeholder="例如：瑞幸咖啡"
                    list={`manager-${tab}-brands`}
                  />
                </label>
              )}
            </div>
            {tab !== "food" && (
              <datalist id={`manager-${tab}-brands`}>
                {groups.map((group) => <option key={group} value={group} />)}
              </datalist>
            )}
            <fieldset className="option-visual-field" disabled={imageProcessing || adding}>
              <legend className="visually-hidden">图标或配图</legend>
              <div className="option-visual-header">
                <span className="option-field-label" aria-hidden="true">图标或配图</span>
                <button
                  ref={moreIconsButtonRef}
                  className="option-more-icons"
                  type="button"
                  aria-expanded={iconPickerOpen}
                  aria-controls={`${imageInputId}-icon-library`}
                  onClick={() => setIconPickerOpen((current) => !current)}
                >
                  <span>{iconPickerOpen ? "收起图标" : "更多图标"}</span>
                  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m4 6 4 4 4-4" />
                  </svg>
                </button>
              </div>
              <div className="option-visual-box">
                <div className="option-visual-picker-row">
                  <div className={`option-visual-preview${newImagePreview ? " has-image" : ""}`}>
                    {imageProcessing ? (
                      <span className="option-image-loading" aria-hidden="true">···</span>
                    ) : newImagePreview ? (
                      // Local blob preview URL cannot be served through next/image.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={newImagePreview} alt={`${newName || "新选项"}的图片预览`} />
                    ) : (
                      <span aria-hidden="true">{activeEmoji}</span>
                    )}
                  </div>
                  <div className="option-visual-summary">
                    <b>{newImagePreview ? "自定义配图" : newEmoji ? "已选图标" : "智能匹配"}</b>
                    <small>{newImageName || (newEmoji ? "也可以换成自己的图片" : "会根据类型自动推荐")}</small>
                  </div>
                  <div className="option-image-actions">
                    <input
                      ref={imageInputRef}
                      className="visually-hidden"
                      id={imageInputId}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      aria-describedby={`${imageInputId}-hint`}
                      onChange={handleImageUpload}
                    />
                    <label ref={uploadLabelRef} className="option-upload-label" htmlFor={imageInputId}>
                      {imageProcessing ? "处理中…" : newImagePreview ? "更换配图" : "自行配图"}
                    </label>
                    {newImagePreview && (
                      <button
                        type="button"
                        onClick={() => {
                          clearDraftImage();
                          setNotice("已移除配图，恢复使用图标");
                          requestAnimationFrame(() => imageInputRef.current?.focus());
                        }}
                      >
                        移除
                      </button>
                    )}
                  </div>
                  <div className="option-quick-icons" role="group" aria-label="常用图标">
                    <button
                      type="button"
                      className={!newImagePreview && !newEmoji ? "selected automatic" : "automatic"}
                      aria-pressed={!newImagePreview && !newEmoji}
                      onClick={() => selectEmoji("")}
                      aria-label="使用智能匹配图标"
                    >
                      ✦
                    </button>
                    {iconOptions.slice(0, 5).map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        className={!newImagePreview && newEmoji === emoji ? "selected" : ""}
                        aria-pressed={!newImagePreview && newEmoji === emoji}
                        onClick={() => selectEmoji(emoji)}
                        aria-label={`使用${emoji}图标`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                  <small className="option-upload-hint" id={`${imageInputId}-hint`}>
                    JPG / PNG / WebP · 6MB 内
                  </small>
                </div>
                {iconPickerOpen && (
                  <div className="option-icon-library" id={`${imageInputId}-icon-library`}>
                    <div><b>选择一个喜欢的图标</b><span>共 {iconOptions.length} 个</span></div>
                    <div className="option-icon-grid" role="group" aria-label={`${tab === "food" ? "菜品" : tab}图标库`}>
                      <button
                        type="button"
                        className={!newImagePreview && !newEmoji ? "selected automatic" : "automatic"}
                        aria-pressed={!newImagePreview && !newEmoji}
                        onClick={() => selectEmoji("")}
                      >
                        <span>✦</span><small>智能</small>
                      </button>
                      {iconOptions.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          className={!newImagePreview && newEmoji === emoji ? "selected" : ""}
                          aria-pressed={!newImagePreview && newEmoji === emoji}
                          onClick={() => selectEmoji(emoji)}
                          aria-label={`使用${emoji}图标`}
                        >
                          <span aria-hidden="true">{emoji}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </fieldset>
            <div className="option-submit-row">
              <button className="option-add-button" type="submit" disabled={imageProcessing || adding}>
                {adding ? editingOption ? "正在保存…" : "正在添加…" : editingOption ? "保存修改" : "＋ 添加"}
              </button>
              {editingOption && (
                <button className="option-cancel-button" type="button" disabled={imageProcessing || adding} onClick={() => cancelEditing()}>
                  取消编辑
                </button>
              )}
            </div>
          </form>
          <div className="option-manager-notice" aria-live="polite">{notice}</div>

          <div className="option-list-tools">
            <label className="option-search">
              <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="8" cy="8" r="5" />
                <path d="m12 12 3.5 3.5" />
              </svg>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={tab === "food" ? "搜索菜名或分类" : "搜索名称或品牌"}
                aria-label="搜索已有选项"
              />
            </label>
            <ManagerChoice
              key={`filter-${tab}`}
              value={effectiveGroupFilter}
              options={["全部", ...groups]}
              onChange={setGroupFilter}
              ariaLabel={tab === "food" ? "按大类筛选" : "按品牌筛选"}
              className="option-filter-choice"
            />
            <span className="option-visible-count">显示 {visibleOptions.length} 项</span>
            <button
              className={`option-batch-toggle${batchMode ? " active" : ""}`}
              type="button"
              aria-pressed={batchMode}
              onClick={toggleBatchMode}
              disabled={adding || imageProcessing}
            >
              {batchMode ? (
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <path d="m4 4 8 8M12 4l-8 8" />
                </svg>
              ) : (
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m3.5 8.5 3 3 6-6.5" />
                </svg>
              )}
              <span>{batchMode ? "退出批量" : "批量删除"}</span>
            </button>
          </div>

          {batchMode && (
            <div className="option-batch-bar" role="group" aria-label="批量删除工具">
              <button type="button" className="option-batch-select-all" onClick={toggleAllVisible} disabled={!visibleOptions.length}>
                {allVisibleSelected ? "取消全选当前" : "全选当前结果"}
              </button>
              <span>已选 <b>{selectedOptionIds.length}</b> 项</span>
              <button type="button" className="option-batch-delete" onClick={handleBulkRemove} disabled={!selectedOptionIds.length}>
                删除选中
              </button>
            </div>
          )}

          {visibleOptions.length ? (
            <div className="option-item-grid" role="list">
              {visibleOptions.map((option) => {
                const group = tab === "food" ? option.tags[0] : option.brand;
                const identity = optionIdentity(option);
                const selected = selectedOptionSet.has(identity);
                const isEditingItem = editingIdentity === identity;
                return (
                  <article
                    className={`option-item${isEditingItem ? " is-editing" : ""}${batchMode ? " batch-mode" : ""}${selected ? " is-selected" : ""}`}
                    key={identity}
                    role="listitem"
                  >
                    {batchMode && (
                      <button
                        className="option-select-toggle"
                        type="button"
                        aria-pressed={selected}
                        aria-label={`${selected ? "取消选择" : "选择"}${option.name}`}
                        onClick={() => toggleOptionSelection(option)}
                      >
                        <span aria-hidden="true">✓</span>
                      </button>
                    )}
                    <OptionVisual option={option} className="option-item-visual" />
                    <div>
                      <b>{option.name}</b>
                      <small>
                        {group}
                        {option.customId ? " · 自定义" : option.isEdited ? " · 内置 · 已修改" : " · 内置"}
                        {isEditingItem ? " · 编辑中" : ""}
                      </small>
                    </div>
                    {!batchMode && (
                      <div className="option-item-actions">
                        <OptionRowAction label="编辑" tone="edit" disabled={adding || imageProcessing} ariaLabel={`编辑${option.name}`} onClick={() => beginEdit(option)} />
                        <OptionRowAction label="删除" tone="delete" disabled={adding || imageProcessing} ariaLabel={`删除${option.name}`} onClick={() => handleRemove(option)} />
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="option-list-empty">
              <span aria-hidden="true">⌕</span>
              <b>没有找到匹配选项</b>
              <p>换个关键词，或在上方添加一个新的。</p>
            </div>
          )}
        </div>

        <footer className="option-manager-footer">
          <span>修改仅保存在当前设备</span>
          <button type="button" onClick={handleReset} disabled={adding}>恢复默认</button>
        </footer>
      </section>
    </div>
  );
}
