import React, { useEffect, useId, useRef, useState } from 'react';
import {
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Download,
  ChevronLeft,
  ChevronRight,
  Loader2,
  FileSpreadsheet,
  FileText,
} from 'lucide-react';
import { AttachmentMeta } from '../types';

interface AttachmentViewerProps {
  attachment: AttachmentMeta | null;
  onClose: () => void;
}

// Cache leve em memória RAM com teto de 30 MB totais (evita estouro de RAM em PDFs de 25 MB;
// a 2ª abertura também é atendida instantaneamente pelo cache em disco do Service Worker)
const MAX_PDF_RAM_CACHE_BYTES = 30 * 1024 * 1024;
const pdfBytesCache = new Map<string, Uint8Array>();
let pdfBytesCacheTotal = 0;

function putPdfInRamCache(url: string, bytes: Uint8Array) {
  if (bytes.byteLength > MAX_PDF_RAM_CACHE_BYTES) return;
  const existing = pdfBytesCache.get(url);
  if (existing) {
    pdfBytesCacheTotal -= existing.byteLength;
    pdfBytesCache.delete(url);
  }
  while (
    pdfBytesCache.size > 0 &&
    pdfBytesCacheTotal + bytes.byteLength > MAX_PDF_RAM_CACHE_BYTES
  ) {
    const oldestKey = pdfBytesCache.keys().next().value;
    if (!oldestKey) break;
    const removed = pdfBytesCache.get(oldestKey);
    if (removed) pdfBytesCacheTotal -= removed.byteLength;
    pdfBytesCache.delete(oldestKey);
  }
  pdfBytesCache.set(url, bytes);
  pdfBytesCacheTotal += bytes.byteLength;
}

function formatMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1).replace('.', ',');
}

async function fetchPdfBytesWithRetry(
  url: string,
  maxAttempts = 3,
  onProgress?: (loaded: number, total: number) => void
): Promise<Uint8Array> {
  const cached = pdfBytesCache.get(url);
  if (cached) {
    // Retorna cópia porque o pdf.js transfere o buffer para o Web Worker
    return cached.slice();
  }

  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 120000);
    try {
      const res = await fetch(url, {
        method: 'GET',
        mode: 'cors',
        credentials: 'omit',
        cache: 'force-cache',
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const contentLength = Number(res.headers.get('content-length') || '0');
      let bytes: Uint8Array;

      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        let loaded = 0;
        let lastReportAt = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            loaded += value.byteLength;
            const now = Date.now();
            if (onProgress && (now - lastReportAt > 120 || loaded === contentLength)) {
              lastReportAt = now;
              onProgress(loaded, contentLength);
            }
          }
        }

        bytes = new Uint8Array(loaded);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.byteLength;
        }
      } else {
        const buf = await res.arrayBuffer();
        bytes = new Uint8Array(buf);
      }

      clearTimeout(timeoutId);

      if (bytes.byteLength < 100) {
        throw new Error('PDF vazio ou incompleto');
      }

      putPdfInRamCache(url, bytes);
      return bytes.slice();
    } catch (err) {
      clearTimeout(timeoutId);
      lastErr = err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, attempt * 800));
      }
    }
  }

  throw lastErr || new Error('Falha ao baixar PDF');
}

export const AttachmentViewer: React.FC<AttachmentViewerProps> = ({
  attachment,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  // Zoom state para Lightbox WebP (com suporte a pinch-to-zoom)
  const [scale, setScale] = useState<number>(1);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartScaleRef = useRef<number>(1);

  // Estado do leitor inline de PDF (pdf.js carregado sob demanda)
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [pdfPage, setPdfPage] = useState<number>(1);
  const [pdfTotalPages, setPdfTotalPages] = useState<number>(0);
  const [pdfScale, setPdfScale] = useState<number>(1.25);
  const [loadingAsset, setLoadingAsset] = useState<boolean>(false);
  const [downloadProgress, setDownloadProgress] = useState<{ loaded: number; total: number } | null>(null);
  const [assetError, setAssetError] = useState<string | null>(null);

  // Estado para visualização inline de planilhas XLSX/CSV
  const [sheetRows, setSheetRows] = useState<string[][]>([]);

  // Gerencia abertura nativa showModal() + fallback closedby="any" (Modern Web Guidance)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (attachment) {
      setScale(1);
      setPdfDoc(null);
      setPdfPage(1);
      setPdfTotalPages(0);
      setSheetRows([]);
      setDownloadProgress(null);
      setAssetError(null);
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [attachment]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);

    let handleBackdropClick: ((event: MouseEvent) => void) | null = null;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      handleBackdropClick = (event: MouseEvent) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const isDialogContent =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!isDialogContent) {
          dialog.close();
        }
      };
      dialog.addEventListener('click', handleBackdropClick);
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      if (handleBackdropClick) {
        dialog.removeEventListener('click', handleBackdropClick);
      }
    };
  }, [onClose]);

  const isImage = Boolean(
    attachment &&
      (attachment.type.startsWith('image/') ||
        /\.(webp|png|jpe?g|gif)$/i.test(attachment.name))
  );
  const isVideo = Boolean(
    attachment &&
      (attachment.type.startsWith('video/') ||
        /\.(mp4|webm|mov|m4v)$/i.test(attachment.name))
  );
  const isPdf = Boolean(
    attachment &&
      (attachment.type === 'application/pdf' || /\.pdf$/i.test(attachment.name))
  );
  const isSpreadsheet = Boolean(
    attachment &&
      (attachment.type.includes('spreadsheet') ||
        attachment.type.includes('excel') ||
        attachment.type === 'text/csv' ||
        /\.(xlsx|xls|csv)$/i.test(attachment.name))
  );

  // Carrega PDF sob demanda com pdf.js via download único + retry automático (evita erro de 1ª abertura no mobile)
  useEffect(() => {
    if (!attachment || !isPdf) return;
    let cancelled = false;
    let activeTask: any = null;

    (async () => {
      setLoadingAsset(true);
      setDownloadProgress(null);
      setAssetError(null);
      try {
        const expectedTotal = attachment.size || 0;
        const [pdfjs, bytes] = await Promise.all([
          import('pdfjs-dist'),
          fetchPdfBytesWithRetry(attachment.url, 3, (loaded, total) => {
            if (!cancelled) {
              setDownloadProgress({ loaded, total: total || expectedTotal });
            }
          }),
        ]);
        if (cancelled) return;

        const workerUrl = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url
        ).toString();
        if (pdfjs.GlobalWorkerOptions.workerSrc !== workerUrl) {
          pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        }

        const openDoc = async (data: Uint8Array) => {
          activeTask = pdfjs.getDocument({
            data,
            disableStream: true,
            disableAutoFetch: true,
          });
          return activeTask.promise;
        };

        let loaded: any;
        try {
          loaded = await openDoc(bytes);
        } catch {
          // Retentativa automática única caso o Web Worker esteja inicializando na 1ª abertura mobile
          await new Promise((r) => setTimeout(r, 400));
          if (cancelled) return;
          const freshBytes = await fetchPdfBytesWithRetry(attachment.url, 2);
          if (cancelled) return;
          loaded = await openDoc(freshBytes);
        }

        if (!cancelled) {
          setPdfDoc(loaded);
          setPdfTotalPages(loaded.numPages);
          setPdfPage(1);
        }
      } catch {
        if (!cancelled) {
          setAssetError(
            'Não foi possível renderizar o PDF inline. Você pode abri-lo ou baixá-lo diretamente abaixo.'
          );
        }
      } finally {
        if (!cancelled) setLoadingAsset(false);
      }
    })();

    return () => {
      cancelled = true;
      if (activeTask && typeof activeTask.destroy === 'function') {
        activeTask.destroy().catch(() => {});
      }
    };
  }, [attachment, isPdf]);

  // Renderização PROGRESSIVA sob demanda (Páginas 1-2 imediatas + IntersectionObserver para o restante)
  // Mantém PDFs de 25 MB e 50+ páginas rápidos e leves no celular sem travar a RAM
  const pagesContainerRef = useRef<HTMLDivElement | null>(null);
  const [pdfZoomed, setPdfZoomed] = useState<boolean>(false);

  useEffect(() => {
    const container = pagesContainerRef.current;
    if (!pdfDoc || !container) return;
    let cancelled = false;
    container.innerHTML = '';

    const availableWidth = Math.max(280, container.clientWidth - 8);
    // Limita DPR em 2 para manter alta nitidez consumindo até metade da RAM em telas mobile 3x/4x
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const renderedPages = new Set<number>();
    const renderingPages = new Set<number>();
    let observer: IntersectionObserver | null = null;

    const renderPageIntoSlot = async (pageNum: number, slot: HTMLDivElement) => {
      if (cancelled || renderedPages.has(pageNum) || renderingPages.has(pageNum)) return;
      renderingPages.add(pageNum);
      try {
        const page = await pdfDoc.getPage(pageNum);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const fitScale = (availableWidth / base.width) * (pdfZoomed ? 1.8 : 1);
        const viewport = page.getViewport({ scale: fitScale * dpr });

        const cssW = Math.floor(viewport.width / dpr);
        const cssH = Math.floor(viewport.height / dpr);

        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;
        canvas.setAttribute('aria-label', `Página ${pageNum} de ${pdfDoc.numPages}`);
        canvas.className = 'block mx-auto bg-white rounded-md shadow-md';

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        await page.render({ canvasContext: ctx, viewport }).promise;
        if (cancelled) return;

        slot.innerHTML = '';
        slot.style.minHeight = `${cssH}px`;
        slot.appendChild(canvas);
        renderedPages.add(pageNum);
      } catch {
        // ignora falha pontual de renderização em página isolada
      } finally {
        renderingPages.delete(pageNum);
      }
    };

    (async () => {
      // Calcula proporção da página 1 para reservar altura exata dos placeholders sem pulos no scroll
      let estWidth = Math.floor(availableWidth * (pdfZoomed ? 1.8 : 1));
      let estHeight = Math.floor(estWidth * 1.414); // proporção A4 padrão como fallback
      try {
        const firstPage = await pdfDoc.getPage(1);
        if (cancelled) return;
        const base = firstPage.getViewport({ scale: 1 });
        const fitScale = (availableWidth / base.width) * (pdfZoomed ? 1.8 : 1);
        estWidth = Math.floor(base.width * fitScale);
        estHeight = Math.floor(base.height * fitScale);
      } catch {
        // usa fallback A4
      }

      const slots: HTMLDivElement[] = [];
      for (let n = 1; n <= pdfDoc.numPages; n++) {
        const slot = document.createElement('div');
        slot.dataset.page = String(n);
        slot.style.width = `${estWidth}px`;
        slot.style.minHeight = `${estHeight}px`;
        slot.className =
          'mx-auto mb-2 rounded-md bg-slate-900/70 border border-white/10 flex items-center justify-center text-xs text-slate-400';
        slot.textContent = `Carregando página ${n}...`;
        container.appendChild(slot);
        slots.push(slot);
      }

      // Renderiza páginas 1 e 2 imediatamente para leitura instantânea
      if (slots[0]) await renderPageIntoSlot(1, slots[0]);
      if (!cancelled && slots[1]) await renderPageIntoSlot(2, slots[1]);
      if (cancelled || slots.length <= 2) return;

      // Demais páginas são renderizadas sob demanda conforme o usuário rola o documento
      if (typeof IntersectionObserver !== 'undefined') {
        observer = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (!entry.isIntersecting) continue;
              const slot = entry.target as HTMLDivElement;
              const pageNum = Number(slot.dataset.page || '0');
              if (pageNum > 0) {
                observer?.unobserve(slot);
                void renderPageIntoSlot(pageNum, slot);
              }
            }
          },
          { rootMargin: '600px 0px' }
        );
        for (let i = 2; i < slots.length; i++) {
          observer.observe(slots[i]);
        }
      } else {
        // Fallback para navegadores muito antigos sem IntersectionObserver
        for (let i = 2; i < slots.length; i++) {
          if (cancelled) return;
          await renderPageIntoSlot(i + 1, slots[i]);
        }
      }
    })();

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [pdfDoc, pdfZoomed]);

  // Carrega planilha XLSX/CSV sob demanda
  useEffect(() => {
    if (!attachment || !isSpreadsheet) return;
    let cancelled = false;

    (async () => {
      setLoadingAsset(true);
      setAssetError(null);
      try {
        const XLSX = await import('xlsx');
        const res = await fetch(attachment.url);
        const buf = await res.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const firstSheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<string[]>(firstSheet, {
          header: 1,
          defval: '',
        });
        if (!cancelled) {
          setSheetRows(rows.slice(0, 100));
        }
      } catch {
        if (!cancelled) {
          setAssetError('Baixe a planilha abaixo para abrir todas as abas.');
        }
      } finally {
        if (!cancelled) setLoadingAsset(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [attachment, isSpreadsheet]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDistRef.current = Math.hypot(dx, dy);
      pinchStartScaleRef.current = scale;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartDistRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const next = Math.min(
        4,
        Math.max(1, pinchStartScaleRef.current * (dist / pinchStartDistRef.current))
      );
      setScale(next);
    }
  };

  const handleTouchEnd = () => {
    pinchStartDistRef.current = null;
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      aria-labelledby={titleId}
      className="dialog-flex full-bleed-mobile sm:m-auto sm:w-[94vw] sm:max-w-4xl sm:h-auto sm:max-h-[92dvh] rounded-none sm:rounded-2xl bg-slate-950 text-white p-0 shadow-2xl border-0 sm:border sm:border-white/15 overflow-hidden"
    >
      {attachment && (
        <>
          {/* Cabeçalho do Visualizador */}
          <div className="flex items-center justify-between gap-2 px-4 py-3 bg-slate-900 border-b border-white/10 shrink-0">
            <h1 id={titleId} className="text-sm font-bold truncate">
              {attachment.name}
            </h1>

            <div className="flex items-center gap-1.5 shrink-0">
              {isImage && (
                <>
                  <button
                    type="button"
                    onClick={() => setScale((s) => Math.max(1, +(s - 0.5).toFixed(2)))}
                    aria-label="Reduzir zoom"
                    className="p-2 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                  >
                    <ZoomOut className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setScale(1)}
                    aria-label="Redefinir zoom"
                    className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-mono cursor-pointer"
                  >
                    {Math.round(scale * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setScale((s) => Math.min(4, +(s + 0.5).toFixed(2)))}
                    aria-label="Aumentar zoom"
                    className="p-2 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                  >
                    <ZoomIn className="w-4 h-4" aria-hidden="true" />
                  </button>
                </>
              )}

              <a
                href={attachment.url}
                target="_blank"
                rel="noopener noreferrer"
                download={attachment.name}
                aria-label={`Baixar ${attachment.name}`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0044CC] hover:bg-blue-600 text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Baixar</span>
              </a>

              <form method="dialog">
                <button
                  type="submit"
                  aria-label="Fechar visualizador de anexo"
                  {...({ autofocus: '' } as React.ButtonHTMLAttributes<HTMLButtonElement>)}
                  className="p-2 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </form>
            </div>
          </div>

          {/* Corpo do Visualizador */}
          <div
            className={`flex-1 overflow-y-auto flex flex-col items-center p-2 sm:p-3 min-h-[50vh] bg-slate-950 ${
              isPdf || isSpreadsheet ? 'justify-start' : 'justify-center'
            }`}
          >
            {loadingAsset && (
              <div className="flex flex-col items-center gap-2.5 py-12 text-slate-300 w-full max-w-xs">
                <Loader2 className="w-7 h-7 animate-spin text-[#FFCC00]" aria-hidden="true" />
                {isPdf && downloadProgress && downloadProgress.loaded > 0 ? (
                  <>
                    <span className="text-xs font-semibold text-white">
                      {downloadProgress.total > 0
                        ? `Baixando PDF... ${Math.min(
                            100,
                            Math.round((downloadProgress.loaded / downloadProgress.total) * 100)
                          )}% (${formatMb(downloadProgress.loaded)} / ${formatMb(
                            downloadProgress.total
                          )} MB)`
                        : `Baixando PDF... ${formatMb(downloadProgress.loaded)} MB`}
                    </span>
                    {downloadProgress.total > 0 && (
                      <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
                        <div
                          className="h-full bg-[#FFCC00] transition-all duration-150"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round((downloadProgress.loaded / downloadProgress.total) * 100)
                            )}%`,
                          }}
                        />
                      </div>
                    )}
                  </>
                ) : (
                  <span className="text-xs">Abrindo anexo otimizado...</span>
                )}
              </div>
            )}

            {/* 1. Lightbox Nativo WebP com Pinch-to-Zoom */}
            {isImage && (
              <div
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                onDoubleClick={() => setScale((s) => (s > 1 ? 1 : 2))}
                className="w-full h-full flex items-center justify-center overflow-auto touch-pan-x touch-pan-y"
              >
                <img
                  src={attachment.url}
                  alt={attachment.name}
                  style={{
                    transform: `scale(${scale})`,
                    transformOrigin: 'center center',
                    transition: pinchStartDistRef.current ? 'none' : 'transform 150ms ease-out',
                  }}
                  className="max-h-[76vh] w-auto object-contain rounded-lg select-none"
                />
              </div>
            )}

            {/* 2. Vídeo com Streaming Progressivo (sem pré-download completo) */}
            {isVideo && (
              <video
                src={attachment.url}
                controls
                playsInline
                preload="metadata"
                className="max-h-[76vh] w-full rounded-xl bg-black"
              >
                Seu navegador não suporta reprodução de vídeo.
              </video>
            )}

            {/* 3. Visualizador Inline Leve de PDF (pdf.js sob demanda) */}
            {isPdf && !loadingAsset && (
              <div className="w-full flex flex-col items-center gap-2">
                {pdfDoc ? (
                  <>
                    <div className="sticky top-0 z-10 flex items-center gap-2 bg-slate-900/95 px-3 py-1 rounded-full border border-white/10 text-xs">
                      <span>{pdfTotalPages} página(s) — role para ler</span>
                      <button
                        type="button"
                        onClick={() => setPdfZoomed((z) => !z)}
                        aria-label="Alternar zoom do PDF"
                        className="px-2 py-0.5 rounded-sm bg-white/10 hover:bg-white/20 cursor-pointer"
                      >
                        {pdfZoomed ? 'Ajustar à tela' : 'Ampliar'}
                      </button>
                    </div>
                    <div
                      ref={pagesContainerRef}
                      className={`w-full ${pdfZoomed ? 'overflow-x-auto' : ''}`}
                    />
                  </>
                ) : (
                  <div className="text-center py-8 px-4">
                    <FileText className="w-10 h-10 text-[#FFCC00] mx-auto mb-2" aria-hidden="true" />
                    <p className="text-sm text-slate-300 mb-4">{assetError}</p>
                    <a
                      href={attachment.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FFCC00] text-[#003399] font-bold text-sm"
                    >
                      Abrir PDF em Nova Guia
                    </a>
                  </div>
                )}
              </div>
            )}

            {/* 4. Visualização Rápida de Planilhas XLSX / CSV */}
            {isSpreadsheet && !loadingAsset && (
              <div className="w-full">
                {sheetRows.length > 0 ? (
                  <div
                    role="region"
                    aria-label={`Prévia da planilha ${attachment.name}`}
                    tabIndex={0}
                    className="w-full max-h-[70vh] overflow-auto rounded-xl border border-white/15 bg-white text-slate-900"
                  >
                    <table className="w-full text-xs border-collapse">
                      <tbody>
                        {sheetRows.map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className={
                              rIdx === 0
                                ? 'bg-[#003399] text-white font-bold sticky top-0'
                                : rIdx % 2 === 0
                                ? 'bg-slate-50'
                                : 'bg-white'
                            }
                          >
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="px-2.5 py-1.5 border-b border-r border-slate-200 whitespace-nowrap"
                              >
                                {String(cell ?? '')}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="text-center py-8">
                    <FileSpreadsheet
                      className="w-10 h-10 text-[#FFCC00] mx-auto mb-2"
                      aria-hidden="true"
                    />
                    <p className="text-sm text-slate-300">{assetError || 'Planilha pronta para download.'}</p>
                  </div>
                )}
              </div>
            )}

            {/* 5. Outros Documentos */}
            {!isImage && !isVideo && !isPdf && !isSpreadsheet && !loadingAsset && (
              <div className="text-center py-10 px-4">
                <RotateCcw className="w-8 h-8 text-[#FFCC00] mx-auto mb-2 hidden" aria-hidden="true" />
                <FileText className="w-12 h-12 text-[#FFCC00] mx-auto mb-3" aria-hidden="true" />
                <p className="text-sm text-slate-200 mb-4">{attachment.name}</p>
                <a
                  href={attachment.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FFCC00] text-[#003399] font-bold text-sm"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  Abrir / Baixar Documento
                </a>
              </div>
            )}
          </div>
        </>
      )}
    </dialog>
  );
};
