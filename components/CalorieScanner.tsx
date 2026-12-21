"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type DragEvent,
} from "react";
import { compressImageToDataUrl, requestCalorieAnalysis } from "../lib/calorie-client";
import {
  clearCalorieHistory,
  EMPTY_CALORIE_HISTORY,
  getTodayCalorieTotal,
  loadCalorieHistory,
  removeCalorieRecord,
  saveCalorieRecord,
  subscribeCalorieHistory,
  type CalorieHistoryRecord,
} from "../lib/calorie-storage";
import type { CalorieAnalysis } from "../lib/calorie-types";
import { CalorieResultCard } from "./CalorieResultCard";

type FacingMode = "environment" | "user";

type TorchCapabilities = MediaTrackCapabilities & {
  torch?: boolean;
};

type TorchConstraintSet = MediaTrackConstraintSet & {
  torch?: boolean;
};

const QUICK_NOTE_CHIPS = ["少油", "半份主食", "无糖", "去皮", "一人份"];
const noopSubscribe = () => () => {};

function formatHistoryTime(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "较早记录";
  return date.toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function healthLabel(level: CalorieAnalysis["healthLevel"]): string {
  if (level === "light") return "轻盈";
  if (level === "indulgent") return "放纵";
  return "均衡";
}

function cameraErrorMessage(error: unknown): string {
  if (typeof window !== "undefined" && !window.isSecureContext) {
    return "当前连接不支持网页实时取景，请直接使用「系统相机」或「相册选图」。";
  }
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") {
      return "未获得相机权限，你可以在浏览器设置中开启，或直接使用「系统相机」与「相册选图」。";
    }
    if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
      return "未检测到可用摄像头，请使用「系统相机」或「相册选图」上传餐食照片。";
    }
    if (error.name === "NotReadableError" || error.name === "TrackStartError") {
      return "摄像头正被其他应用占用，请关闭后再试或改用「相册选图」。";
    }
  }
  return "暂时无法开启实时取景，请使用「系统相机」或「相册选图」。";
}

export function CalorieScanner() {
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraOpening, setCameraOpening] = useState(false);
  const [facingMode, setFacingMode] = useState<FacingMode>("environment");
  const [canFlipCamera, setCanFlipCamera] = useState(true);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [cameraNotice, setCameraNotice] = useState("");
  const [streamVersion, setStreamVersion] = useState(0);

  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [note, setNote] = useState("");

  const [analyzing, setAnalyzing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [analysis, setAnalysis] = useState<CalorieAnalysis | null>(null);
  const [analysisSaved, setAnalysisSaved] = useState(false);
  const [selectedHistory, setSelectedHistory] = useState<CalorieHistoryRecord | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraReqIdRef = useRef(0);
  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const albumInputRef = useRef<HTMLInputElement | null>(null);
  const resultAnchorRef = useRef<HTMLDivElement | null>(null);

  const ready = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const history = useSyncExternalStore(
    subscribeCalorieHistory,
    loadCalorieHistory,
    () => EMPTY_CALORIE_HISTORY,
  );

  const todayTotal = useMemo(() => getTodayCalorieTotal(history), [history]);

  const stopCamera = useCallback(() => {
    cameraReqIdRef.current += 1;
    const currentStream = streamRef.current;
    if (currentStream) {
      currentStream.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraOpening(false);
    setTorchSupported(false);
    setTorchOn(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const handleVisibility = () => {
      if (document.hidden && streamRef.current) {
        stopCamera();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      mountedRef.current = false;
      document.removeEventListener("visibilitychange", handleVisibility);
      stopCamera();
      abortRef.current?.abort();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (!cameraActive || !videoRef.current || !streamRef.current) return;
    const video = videoRef.current;
    video.srcObject = streamRef.current;
    video.play().catch(() => {});
  }, [cameraActive, streamVersion]);

  const startCamera = useCallback(async (targetFacing: FacingMode) => {
    setCameraNotice("");
    setErrorMessage("");
    setSelectedHistory(null);

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraNotice("当前浏览器不支持网页实时取景，请直接使用「系统相机」或「相册选图」。");
      return;
    }

    const reqId = cameraReqIdRef.current + 1;
    cameraReqIdRef.current = reqId;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    setCameraOpening(true);
    setTorchSupported(false);
    setTorchOn(false);

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
      } catch (innerError) {
        if (
          innerError instanceof DOMException &&
          (innerError.name === "OverconstrainedError" || innerError.name === "NotFoundError")
        ) {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } else {
          throw innerError;
        }
      }

      if (!mountedRef.current || cameraReqIdRef.current !== reqId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      setFacingMode(targetFacing);
      setCameraActive(true);
      setCameraOpening(false);
      setStreamVersion((v) => v + 1);

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack && typeof videoTrack.getCapabilities === "function") {
        try {
          const caps = videoTrack.getCapabilities() as TorchCapabilities;
          setTorchSupported(Boolean(caps.torch));
        } catch {
          setTorchSupported(false);
        }
      }

      if (typeof navigator.mediaDevices.enumerateDevices === "function") {
        navigator.mediaDevices
          .enumerateDevices()
          .then((devices) => {
            if (!mountedRef.current) return;
            const cameras = devices.filter((device) => device.kind === "videoinput");
            setCanFlipCamera(cameras.length !== 1);
          })
          .catch(() => {});
      }
    } catch (error) {
      if (!mountedRef.current || cameraReqIdRef.current !== reqId) return;
      setCameraActive(false);
      setCameraOpening(false);
      setCameraNotice(cameraErrorMessage(error));
    }
  }, []);

  const handleFlipCamera = useCallback(() => {
    const nextFacing: FacingMode = facingMode === "environment" ? "user" : "environment";
    void startCamera(nextFacing);
  }, [facingMode, startCamera]);

  const handleToggleTorch = useCallback(async () => {
    const videoTrack = streamRef.current?.getVideoTracks()[0];
    if (!videoTrack || !torchSupported) return;
    const nextState = !torchOn;
    try {
      const constraint: TorchConstraintSet = { torch: nextState };
      await videoTrack.applyConstraints({ advanced: [constraint] });
      setTorchOn(nextState);
    } catch {
      setTorchSupported(false);
      setTorchOn(false);
    }
  }, [torchOn, torchSupported]);

  const loadBlobAsPhoto = useCallback(async (blob: Blob) => {
    setProcessingPhoto(true);
    setErrorMessage("");
    setCameraNotice("");
    setSelectedHistory(null);
    try {
      const dataUrl = await compressImageToDataUrl(blob, 1280, 0.85);
      if (!mountedRef.current) return;
      stopCamera();
      setPhotoDataUrl(dataUrl);
      setAnalysis(null);
    } catch {
      if (!mountedRef.current) return;
      setErrorMessage("图片处理失败，请换一张清晰的照片再试。");
    } finally {
      if (mountedRef.current) {
        setProcessingPhoto(false);
      }
    }
  }, [stopCamera]);

  const handleCaptureFrame = useCallback(async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setCameraNotice("画面尚未准备好，请稍候一秒再拍。");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      setErrorMessage("无法读取相机画面，请改用「系统相机」或「相册选图」。");
      return;
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), "image/jpeg", 0.92);
    });

    if (blob) {
      await loadBlobAsPhoto(blob);
      return;
    }

    try {
      const fallbackUrl = canvas.toDataURL("image/jpeg", 0.88);
      stopCamera();
      setPhotoDataUrl(fallbackUrl);
      setAnalysis(null);
      setSelectedHistory(null);
    } catch {
      setErrorMessage("拍照失败，请改用「系统相机」或「相册选图」。");
    }
  }, [loadBlobAsPhoto, stopCamera]);

  const handleFileChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.type && !file.type.startsWith("image/")) {
      setErrorMessage("请选择图片格式的文件（JPG、PNG、WebP 等）。");
      return;
    }
    void loadBlobAsPhoto(file);
  }, [loadBlobAsPhoto]);

  const handleDrop = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    if (file.type && !file.type.startsWith("image/")) {
      setErrorMessage("请拖入一张餐食图片。");
      return;
    }
    void loadBlobAsPhoto(file);
  }, [loadBlobAsPhoto]);

  const toggleNoteChip = useCallback((chip: string) => {
    setNote((current) => {
      const parts = current
        .split(/[、,，\s]+/)
        .map((item) => item.trim())
        .filter(Boolean);
      const exists = parts.includes(chip);
      const next = exists ? parts.filter((item) => item !== chip) : [...parts, chip];
      return next.join("、").slice(0, 80);
    });
  }, []);

  const handleAnalyze = useCallback(async () => {
    if (!photoDataUrl || analyzing) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setAnalyzing(true);
    setErrorMessage("");
    setSelectedHistory(null);
    setAnalysisSaved(false);

    try {
      const response = await requestCalorieAnalysis({
        imageDataUrl: photoDataUrl,
        note: note.trim() || undefined,
        signal: controller.signal,
      });

      if (controller.signal.aborted || !mountedRef.current) return;

      if (!response.ok) {
        setErrorMessage(response.message || "识别没有成功，请稍后重试。");
        return;
      }

      setAnalysis(response.analysis);
      setAnalysisSaved(false);
      window.requestAnimationFrame(() => {
        resultAnchorRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof Error && error.name === "AbortError") return;
      setErrorMessage("网络连接不太稳定，请稍后点击重试。");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        if (mountedRef.current) {
          setAnalyzing(false);
        }
      }
    }
  }, [analyzing, note, photoDataUrl]);

  const handleCancelAnalyze = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setAnalyzing(false);
  }, []);

  const handleConfirmSave = useCallback(() => {
    if (!analysis || analysisSaved) return;
    saveCalorieRecord(analysis, note);
    setAnalysisSaved(true);
  }, [analysis, analysisSaved, note]);

  const handleResetPhoto = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setAnalyzing(false);
    setPhotoDataUrl(null);
    setAnalysis(null);
    setErrorMessage("");
    setSelectedHistory(null);
  }, []);

  const activeNoteTokens = useMemo(
    () =>
      new Set(
        note
          .split(/[、,，\s]+/)
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    [note],
  );

  const displayedAnalysis = selectedHistory ? selectedHistory.analysis : analysis;

  return (
    <>
      <section className="hero calorie-hero" id="top">
        <div className="eyebrow"><span>拍一拍</span> 饭前心里有数</div>
        <h1>这一顿，<em>大概多少卡。</em></h1>

        <div className="calorie-shell">
          <input
            ref={nativeCameraInputRef}
            className="visually-hidden"
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileChange}
            aria-label="调用系统相机拍照"
          />
          <input
            ref={albumInputRef}
            className="visually-hidden"
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            aria-label="从相册选择照片"
          />

          {cameraActive ? (
            <div className="camera-stage">
              <div className="camera-viewport">
                <video
                  ref={videoRef}
                  className={facingMode === "user" ? "is-mirrored" : ""}
                  playsInline
                  muted
                  autoPlay
                />
                <div className="camera-frame-guide" aria-hidden="true">
                  <span className="frame-corner frame-tl" />
                  <span className="frame-corner frame-tr" />
                  <span className="frame-corner frame-bl" />
                  <span className="frame-corner frame-br" />
                </div>

                <div className="camera-top-controls">
                  <div className="camera-tool-group">
                    {torchSupported && (
                      <button
                        type="button"
                        className={`camera-icon-btn${torchOn ? " is-active" : ""}`}
                        onClick={handleToggleTorch}
                        aria-label={torchOn ? "关闭补光灯" : "开启补光灯"}
                        title={torchOn ? "关闭补光灯" : "开启补光灯"}
                      >
                        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M11 2.5 5 11h5l-1 6.5L15 9h-5l1-6.5Z" />
                        </svg>
                      </button>
                    )}
                    {canFlipCamera && (
                      <button
                        type="button"
                        className="camera-icon-btn"
                        onClick={handleFlipCamera}
                        aria-label="切换前后摄像头"
                        title="切换前后摄像头"
                      >
                        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M4.5 7.5A5.8 5.8 0 0 1 15 6.2M15.5 12.5A5.8 5.8 0 0 1 5 13.8" />
                          <path d="M15.3 3.6v2.8h-2.8M4.7 16.4v-2.8h2.8" />
                        </svg>
                      </button>
                    )}
                    <button
                      type="button"
                      className="camera-icon-btn"
                      onClick={stopCamera}
                      aria-label="关闭取景器"
                      title="关闭取景器"
                    >
                      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                        <path d="M5.5 5.5 14.5 14.5M14.5 5.5 5.5 14.5" />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>

              <div className="camera-bar">
                <button
                  type="button"
                  className="filter-shortcut"
                  onClick={() => albumInputRef.current?.click()}
                >
                  相册选图
                </button>

                <button
                  type="button"
                  className="camera-shutter"
                  onClick={handleCaptureFrame}
                  disabled={processingPhoto}
                  aria-label="拍照"
                >
                  <span />
                </button>

                <button
                  type="button"
                  className="filter-shortcut"
                  onClick={() => nativeCameraInputRef.current?.click()}
                >
                  系统相机
                </button>
              </div>
            </div>
          ) : photoDataUrl ? (
            <div className="calorie-preview-stage">
              <div className={`calorie-preview-frame${analyzing ? " is-scanning" : ""}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photoDataUrl} alt="待识别的餐食照片" />
                {analyzing && (
                  <div className="calorie-scan-overlay" role="status" aria-live="polite">
                    <div className="calorie-scan-line" aria-hidden="true" />
                    <div className="calorie-scan-pill">
                      <span className="calorie-scan-dot" aria-hidden="true" />
                      <span>正在识别食材与热量…</span>
                      <button type="button" onClick={handleCancelAnalyze}>取消</button>
                    </div>
                  </div>
                )}
              </div>

              <div className="calorie-preview-tools">
                <button
                  type="button"
                  className="filter-shortcut"
                  onClick={() => void startCamera(facingMode)}
                  disabled={analyzing}
                >
                  实时重拍
                </button>
                <button
                  type="button"
                  className="filter-shortcut"
                  onClick={() => nativeCameraInputRef.current?.click()}
                  disabled={analyzing}
                >
                  系统相机
                </button>
                <button
                  type="button"
                  className="filter-shortcut"
                  onClick={() => albumInputRef.current?.click()}
                  disabled={analyzing}
                >
                  换一张图
                </button>
                <button
                  type="button"
                  className="filter-clear"
                  onClick={handleResetPhoto}
                  disabled={analyzing}
                >
                  清空
                </button>
              </div>

              <div className="calorie-note-box">
                <label className="calorie-note-label" htmlFor="calorie-note-input">
                  <span>补充说明</span>
                  <small>可选 · 帮估算更贴近实际</small>
                </label>
                <input
                  id="calorie-note-input"
                  type="text"
                  maxLength={80}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="例如：半份米饭、去皮、少油、无糖…"
                  disabled={analyzing}
                />
                <div className="calorie-note-chips" role="group" aria-label="快捷补充标签">
                  {QUICK_NOTE_CHIPS.map((chip) => {
                    const active = activeNoteTokens.has(chip);
                    return (
                      <button
                        key={chip}
                        type="button"
                        className={`calorie-chip${active ? " is-active" : ""}`}
                        onClick={() => toggleNoteChip(chip)}
                        disabled={analyzing}
                        aria-pressed={active}
                      >
                        {chip}
                      </button>
                    );
                  })}
                </div>
              </div>

              {errorMessage && (
                <div className="calorie-error-banner" role="alert">
                  <span>{errorMessage}</span>
                  <button type="button" onClick={() => void handleAnalyze()} disabled={analyzing}>
                    重试
                  </button>
                </div>
              )}

              <div className="picker-action-row">
                <button
                  className="pick-button"
                  type="button"
                  onClick={() => void handleAnalyze()}
                  disabled={analyzing || processingPhoto}
                >
                  <span className="button_top">
                    <span className="spark" aria-hidden="true">✦</span>
                    <span className="button-label">
                      {analyzing ? "正在估算热量…" : analysis ? "重新识别卡路里" : "开始识别卡路里"}
                    </span>
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div
              className={`calorie-dropzone${dragOver ? " is-dragover" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
            >
              <div className="calorie-empty-emblem" aria-hidden="true">
                <svg viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4.5 9.8A2.3 2.3 0 0 1 6.8 7.5h2.4l1.5-2h6.6l1.5 2h2.4a2.3 2.3 0 0 1 2.3 2.3v10.4a2.3 2.3 0 0 1-2.3 2.3H6.8a2.3 2.3 0 0 1-2.3-2.3V9.8Z" />
                  <circle cx="14" cy="14.8" r="4" />
                </svg>
              </div>
              <h2>拍张餐食照，立刻估算热量</h2>
              <p>对准盘子拍一张，或直接从相册选图，自动拆解食物热量与三大营养素</p>

              {cameraNotice && (
                <div className="calorie-notice" role="status">
                  {cameraNotice}
                </div>
              )}

              {errorMessage && (
                <div className="calorie-error-banner" role="alert">
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="calorie-capture-actions">
                <button
                  className="pick-button"
                  type="button"
                  onClick={() => void startCamera(facingMode)}
                  disabled={cameraOpening || processingPhoto}
                >
                  <span className="button_top">
                    <span className="spark" aria-hidden="true">✦</span>
                    <span className="button-label">
                      {cameraOpening ? "正在打开相机…" : "开启实时取景"}
                    </span>
                  </span>
                </button>

                <div className="calorie-secondary-actions">
                  <button
                    type="button"
                    className="filter-shortcut calorie-alt-btn"
                    onClick={() => nativeCameraInputRef.current?.click()}
                    disabled={processingPhoto}
                  >
                    <svg className="ctrl-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M2.5 5.6A1.4 1.4 0 0 1 3.9 4.2h1.3l.9-1.2h3.8l.9 1.2h1.3a1.4 1.4 0 0 1 1.4 1.4v6.1a1.4 1.4 0 0 1-1.4 1.4H3.9a1.4 1.4 0 0 1-1.4-1.4V5.6Z" />
                      <circle cx="8" cy="8.6" r="2.2" />
                    </svg>
                    <span>系统相机</span>
                  </button>
                  <button
                    type="button"
                    className="filter-shortcut calorie-alt-btn"
                    onClick={() => albumInputRef.current?.click()}
                    disabled={processingPhoto}
                  >
                    <svg className="ctrl-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="2.2" y="3" width="11.6" height="10" rx="1.8" />
                      <circle cx="5.8" cy="6.2" r="1" />
                      <path d="m3.5 11.4 3.1-3.1 2.2 2.2 1.8-1.8 2 2.7" />
                    </svg>
                    <span>相册选图</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      <div ref={resultAnchorRef} className="calorie-result-wrap">
        {displayedAnalysis && (
          <CalorieResultCard
            analysis={displayedAnalysis}
            note={selectedHistory ? selectedHistory.note : note.trim() || undefined}
            timestamp={selectedHistory?.timestamp}
            isFromHistory={Boolean(selectedHistory)}
            isSaved={analysisSaved}
            onConfirmSave={selectedHistory ? undefined : handleConfirmSave}
            onResetView={() => setSelectedHistory(null)}
          />
        )}
      </div>

      <section className="lower-section calorie-history-section">
        <div className="recent-choice">
          <div className="recent-heading">
            <div className="calorie-history-title-row">
              <span className="section-label">最近识别记录</span>
              {ready && todayTotal > 0 && (
                <span className="calorie-today-badge">今日累计 {todayTotal} kcal</span>
              )}
            </div>
            {ready && history.length > 0 && (
              <button
                type="button"
                className="filter-clear"
                onClick={() => {
                  clearCalorieHistory();
                  setSelectedHistory(null);
                }}
              >
                清空记录
              </button>
            )}
          </div>

          {ready && history.length > 0 ? (
            <div className="calorie-history-list">
              {history.map((record) => {
                const isSelected = selectedHistory?.id === record.id;
                return (
                  <div
                    key={record.id}
                    className={`calorie-history-row${isSelected ? " is-selected" : ""}`}
                  >
                    <button
                      type="button"
                      className="calorie-history-main"
                      onClick={() => {
                        setSelectedHistory(record);
                        window.requestAnimationFrame(() => {
                          resultAnchorRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                        });
                      }}
                    >
                      <span className="calorie-history-kcal">
                        <b>{record.analysis.totalCalories}</b>
                        <small>kcal</small>
                      </span>
                      <span className="calorie-history-copy">
                        <strong>{record.analysis.title}</strong>
                        <em>
                          {healthLabel(record.analysis.healthLevel)} · 蛋白 {record.analysis.protein}g · 碳水 {record.analysis.carbs}g · 脂肪 {record.analysis.fat}g
                        </em>
                      </span>
                      <time>{formatHistoryTime(record.timestamp)}</time>
                    </button>
                    <button
                      type="button"
                      className="calorie-history-remove"
                      onClick={() => {
                        if (selectedHistory?.id === record.id) {
                          setSelectedHistory(null);
                        }
                        removeCalorieRecord(record.id);
                      }}
                      aria-label={`删除 ${record.analysis.title} 的记录`}
                      title="删除记录"
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="no-history">拍下第一顿饭，热量估算与营养记录就会留在这里。</p>
          )}
        </div>
      </section>
    </>
  );
}
