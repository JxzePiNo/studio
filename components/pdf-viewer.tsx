"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PDFDocumentProxy, RenderTask, TextLayer } from "pdfjs-dist";
import { LoaderCircle } from "lucide-react";
import { authHeaders } from "@/lib/firebase-client";
import { readApiResponse } from "@/lib/api-response";
import styles from "./pdf-viewer.module.css";

function PdfTranslation({ layer, documentId, page }: { layer: HTMLDivElement; documentId: string; page: number }) {
  const [hint, setHint] = useState<{ text: string; left: number; top: number; below: boolean } | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let request: AbortController | undefined;
    const clear = () => {
      clearTimeout(timer);
      request?.abort();
      setHint(null);
    };
    const changed = () => {
      clear();
      const selection = window.getSelection();
      if (!selection?.rangeCount || selection.isCollapsed) return;
      const range = selection.getRangeAt(0);
      if (!layer.contains(range.startContainer) || !layer.contains(range.endContainer)) return;
      const term = selection.toString().trim();
      if (term.length > 160 || !/\p{L}/u.test(term)) return;
      const before = range.cloneRange();
      before.selectNodeContents(layer);
      before.setEnd(range.startContainer, range.startOffset);
      const after = range.cloneRange();
      after.selectNodeContents(layer);
      after.setStart(range.endContainer, range.endOffset);
      const context = [before.toString().slice(-600), term, after.toString().slice(0, 600)].join(" ");
      const controller = new AbortController();
      request = controller;
      timer = setTimeout(async () => {
        const show = (text: string) => {
          if (controller.signal.aborted) return;
          const box = range.getBoundingClientRect();
          if (!box.width || box.bottom < 0 || box.top > window.innerHeight) return;
          const below = box.top < 60;
          const halfWidth = Math.min(140, (window.innerWidth - 16) / 2);
          setHint({
            text,
            left: Math.max(halfWidth + 8, Math.min(window.innerWidth - halfWidth - 8, box.left + box.width / 2)),
            top: below ? box.bottom + 8 : box.top - 8,
            below,
          });
        };
        show("Traduzione…");
        try {
          const response = await fetch(`/api/documents/${encodeURIComponent(documentId)}/term`, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...await authHeaders() },
            body: JSON.stringify({ page, term, context, mode: "translate" }),
            signal: controller.signal,
          });
          const { translation } = await readApiResponse<{ translation: string | null }>(response);
          if (translation) show(translation);
          else if (!controller.signal.aborted) setHint(null);
        } catch {
          show("Traduzione non disponibile");
        }
      }, 350);
    };
    document.addEventListener("selectionchange", changed);
    window.addEventListener("scroll", clear, true);
    window.addEventListener("resize", clear);
    return () => {
      clearTimeout(timer);
      request?.abort();
      document.removeEventListener("selectionchange", changed);
      window.removeEventListener("scroll", clear, true);
      window.removeEventListener("resize", clear);
    };
  }, [layer, documentId, page]);

  return hint && createPortal(
    <div role="status" className={styles.hint} style={{ left: hint.left, top: hint.top, transform: hint.below ? "translateX(-50%)" : undefined }}>{hint.text}</div>,
    document.fullscreenElement || document.body,
  );
}

export async function loadPdf(url: string | Uint8Array, httpHeaders?: Record<string, string>, signal?: AbortSignal) {
  const pdfjs = await import("pdfjs-dist");
  signal?.throwIfAborted();
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({ ...(typeof url === "string" ? { url, httpHeaders } : { data: url }), isEvalSupported: false });
  let rejectAbort!: (reason: unknown) => void;
  const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
  const abort = () => { void task.destroy().catch(() => {}); rejectAbort(signal?.reason || new DOMException("Caricamento annullato", "AbortError")); };
  signal?.addEventListener("abort", abort, { once: true });
  try { return await Promise.race([task.promise, aborted]); }
  finally { signal?.removeEventListener("abort", abort); }
}
export function PdfCanvas({ pdf, page, documentId, zoom = 1, thumbnail = false, fitHeight = false, onOrientationChange }: { pdf: PDFDocumentProxy; page: number; documentId?: string; zoom?: number; thumbnail?: boolean; fitHeight?: boolean; onOrientationChange?: (portrait: boolean) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const textHost = useRef<HTMLDivElement>(null);
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const renderedPage = useRef<{ pdf: PDFDocumentProxy; page: number } | null>(null);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const [visible, setVisible] = useState(!thumbnail);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const element = container.current; if (!element) return;
    const observer = new ResizeObserver(() => {
      setWidth(element.clientWidth);
      const parent = element.parentElement;
      if (fitHeight && parent) {
        const style = getComputedStyle(parent);
        setHeight(Math.max(0, parent.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)));
      }
    });
    observer.observe(element);
    if (fitHeight && element.parentElement) observer.observe(element.parentElement);
    const intersection = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setVisible(true); intersection.disconnect(); } });
    intersection.observe(element);
    return () => { observer.disconnect(); intersection.disconnect(); };
  }, [fitHeight]);
  useEffect(() => {
    if (!width || !visible) return;
    let canceled = false;
    let task: RenderTask | undefined;
    let textLayer: TextLayer | undefined;
    let textElement: HTMLDivElement | undefined;
    setLayer(null);
    setLoading(true); setError("");
    // Each render uses a detached canvas so resizing never races a canceled render.
    const render = async () => {
      try {
        const p = await pdf.getPage(page);
        if (canceled) return;
        const base = p.getViewport({ scale: 1 });
        onOrientationChange?.(base.height > base.width);
        const ratio = thumbnail ? 1 : Math.min(window.devicePixelRatio || 1, 2);
        const scale = fitHeight && height > 0 ? Math.min(width / base.width, height / base.height) : width / base.width;
        const viewport = p.getViewport({ scale: scale * zoom * ratio });
        const offscreen = document.createElement("canvas");
        offscreen.width = viewport.width; offscreen.height = viewport.height;
        task = p.render({ canvasContext: offscreen.getContext("2d")!, viewport });
        await task.promise;
        if (canceled || !canvas.current) return;
        canvas.current.width = offscreen.width; canvas.current.height = offscreen.height;
        canvas.current.style.width = `${viewport.width / ratio}px`;
        canvas.current.style.height = `${viewport.height / ratio}px`;
        canvas.current.getContext("2d")!.drawImage(offscreen, 0, 0);
        // Position only after the new canvas has its final dimensions. Zooming
        // or resizing the current page must preserve the reader's position.
        const previous = renderedPage.current;
        const stage = container.current?.parentElement;
        if (!thumbnail && stage && (!previous || previous.pdf !== pdf || previous.page !== page)) {
          const backwards = previous?.pdf === pdf && page < previous.page;
          stage.scrollTo({ top: backwards ? stage.scrollHeight : 0, behavior: "instant" });
        }
        renderedPage.current = { pdf, page };
        setLoading(false);
        if (!thumbnail && documentId) {
          try {
            const { TextLayer } = await import("pdfjs-dist");
            if (canceled || !textHost.current) return;
            const textViewport = p.getViewport({ scale: scale * zoom });
            textElement = document.createElement("div");
            textElement.className = styles.textLayer;
            textElement.style.setProperty("--scale-factor", String(textViewport.scale));
            textLayer = new TextLayer({ textContentSource: p.streamTextContent(), container: textElement, viewport: textViewport });
            await textLayer.render();
            if (canceled || !textHost.current) return;
            textHost.current.append(textElement);
            setLayer(textElement);
          } catch {
            // The canvas remains readable when text extraction fails.
          }
        }
      } catch (e) { if (!canceled) { setError(e instanceof Error ? "Impossibile visualizzare questa pagina." : "Errore PDF."); setLoading(false); } }
    };
    void render();
    return () => { canceled = true; task?.cancel(); textLayer?.cancel(); textElement?.remove(); };
  }, [pdf, page, documentId, width, height, zoom, visible, thumbnail, fitHeight]);
  return <div ref={container} data-ready={!loading && !error} className={`pdf-canvas ${thumbnail ? "thumbnail-canvas" : ""}`}>
    <canvas ref={canvas} aria-label={`Slide ${page}`} role="img" style={{ visibility: loading || error ? "hidden" : "visible" }} />
    {documentId && !thumbnail && <div ref={textHost} />}
    {documentId && layer && !loading && !error && <PdfTranslation layer={layer} documentId={documentId} page={page} />}
    {loading && <div className="canvas-loader"><LoaderCircle className="spin" size={thumbnail ? 16 : 24} /><span className={thumbnail ? "sr-only" : ""}>Caricamento slide…</span></div>}
    {error && <p className="canvas-loader error-text">{error}</p>}
  </div>;
}
