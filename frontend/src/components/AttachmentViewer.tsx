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

// Cache leve em memória dos últimos 5 PDFs baixados para reabertura instantânea (0ms)
const pdfBytesCache = new Map<string, Uint8Array>();

async function fetchPdfBytesWithRetry(url: string, maxAttempts = 3): Promise<Uint8Array> {
  const cached = pdfBytesCache.get(url);
  if (cached) {
    // Retorna cópia porque o pdf.js transfere o buffer para o Web Worker
    return cached.slice();
  }

  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 20000);
      const res = await fetch(url, {
        method: 'GET',
        mode: 'cors',
        credentials: 'omit',
        cache: 'force-cache',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const buf = await res.arrayBuffer();
      if (buf.byteLength < 100) {
        throw new Error('PDF vazio ou incompleto');
      }

      const bytes = new Uint8Array(buf);
      if (pdfBytesCache.size >= 5) {
        const oldestKey = pdfBytesCache.keys().next().value;
        if (oldestKey) pdfBytesCache.delete(oldestKey);
      }
      pdfBytesCache.set(url, bytes);
      return bytes.slice();
    } catch (err) {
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
      setAssetError(null);
      try {
        const [pdfjs, bytes] = await Promise.all([
          import('pdfjs-dist'),
          fetchPdfBytesWithRetry(attachment.url, 3),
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

  // Renderiza TODAS as páginas empilhadas verticalmente (rolagem natural, sem setas)
  const pagesContainerRef = useRef<HTMLDivElement | null>(null);
  const [pdfZoomed, setPdfZoomed] = useState<boolean>(false);

  useEffect(() => {
    const container = pagesContainerRef.current;
    if (!pdfDoc || !container) return;
    let cancelled = false;
    container.innerHTML = '';

    const availableWidth = Math.max(280, container.clientWidth - 8);
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

    (async () => {
      for (let n = 1; n <= pdfDoc.numPages; n++) {
        if (cancelled) return;
        try {
          const page = await pdfDoc.getPage(n);
          if (cancelled) return;
          const base = page.getViewport({ scale: 1 });
          const fitScale = (availableWidth / base.width) * (pdfZoomed ? 1.8 : 1);
          const viewport = page.getViewport({ scale: fitScale * dpr });

          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
          canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;
          canvas.setAttribute('aria-label', `Página ${n} de ${pdfDoc.numPages}`);
          canvas.className = 'block mx-auto mb-2 bg-white rounded-md shadow-md';
          container.appendChild(canvas);

          const ctx = canvas.getContext('2d');
          if (!ctx) continue;
          await page.render({ canvasContext: ctx, viewport }).promise;
        } catch {
          // continua para a próxima página
        }
      }
    })();

    return () => {
      cancelled = true;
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
              <div className="flex flex-col items-center gap-2 py-12 text-slate-300">
                <Loader2 className="w-7 h-7 animate-spin text-[#FFCC00]" aria-hidden="true" />
                <span className="text-xs">Abrindo anexo otimizado...</span>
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
