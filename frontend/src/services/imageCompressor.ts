import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { auth, storage } from './firebase';
import { AttachmentMeta } from '../types';

const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50MB (V-46)
const MAX_PDF_BYTES = 50 * 1024 * 1024; // 50MB para PDFs (V-46)
const MAX_SPREADSHEET_BYTES = 10 * 1024 * 1024; // 10MB para Planilhas e demais docs
const DIRECT_PROXY_LIMIT_BYTES = 25 * 1024 * 1024; // <= 25MB via proxy atual; > 25MB via GCS V4 Signed URL
const MAX_IMAGE_PX = 1280;
const IMAGE_WEBP_QUALITY = 0.75;
const THUMB_MAX_PX = 220;
const THUMB_WEBP_QUALITY = 0.62; // ~10KB-20KB

export function validateAttachmentSize(file: File): string | null {
  const isVideo = file.type.startsWith('video/');
  const isImage = file.type.startsWith('image/');
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

  if (isVideo && file.size > MAX_VIDEO_BYTES) {
    return `O vídeo "${file.name}" excede o limite máximo de 50MB.`;
  }
  if (isPdf && file.size > MAX_PDF_BYTES) {
    return `O PDF "${file.name}" excede o limite máximo de 50MB.`;
  }
  if (!isVideo && !isImage && !isPdf && file.size > MAX_SPREADSHEET_BYTES) {
    return `O arquivo "${file.name}" excede o limite de 10MB para planilhas/documentos.`;
  }
  if (file.size > MAX_VIDEO_BYTES) {
    return `O arquivo "${file.name}" excede o limite máximo de 50MB.`;
  }
  return null;
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(objectUrl);
      reject(err);
    };
    img.src = objectUrl;
  });
}

function renderWebpBlob(
  img: HTMLImageElement,
  maxDimension: number,
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    let { width, height } = img;
    if (width > maxDimension || height > maxDimension) {
      if (width >= height) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('Canvas 2D indisponível'));
      return;
    }

    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Falha ao comprimir imagem para WebP'));
          return;
        }
        resolve(blob);
      },
      'image/webp',
      quality
    );
  });
}

export async function compressImageToWebpAndThumb(
  file: File
): Promise<{ mainBlob: Blob; thumbBlob: Blob; baseName: string }> {
  const img = await loadImageFromFile(file);
  const mainBlob = await renderWebpBlob(img, MAX_IMAGE_PX, IMAGE_WEBP_QUALITY);
  const thumbBlob = await renderWebpBlob(img, THUMB_MAX_PX, THUMB_WEBP_QUALITY);
  const baseName = file.name.replace(/\.[^/.]+$/, '') || 'imagem';
  return { mainBlob, thumbBlob, baseName };
}

async function uploadSingleBlobToStorage(
  blob: Blob,
  fileName: string,
  contentType: string,
  groupId: string
): Promise<string> {
  const cloudRunBase = (import.meta.env.VITE_CLOUD_RUN_URL || '').replace(/\/+$/, '');

  // 1. Upload via Cloud Run -> Google Cloud Storage (garante CORS para pdf.js + Range streaming de vídeo)
  if (cloudRunBase && auth.currentUser) {
    try {
      const idToken = await auth.currentUser.getIdToken();

      // 1A. Arquivos > 25MB (até 50MB): upload direto ao GCS via Signed URL V4 (contorna limite 32MB do Cloud Run)
      if (blob.size > DIRECT_PROXY_LIMIT_BYTES) {
        const signRes = await fetch(`${cloudRunBase}/api/storage/signed-upload-url`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            groupId,
            fileName,
            contentType,
            size: blob.size,
          }),
        });
        if (signRes.ok) {
          const signJson = await signRes.json();
          if (signJson?.uploadUrl && signJson?.url) {
            const putRes = await fetch(signJson.uploadUrl, {
              method: 'PUT',
              headers: {
                'Content-Type': contentType,
              },
              body: blob,
            });
            if (putRes.ok) {
              return String(signJson.url);
            }
          }
        }
      } else {
        // 1B. Arquivos <= 25MB: fluxo atual já consolidado via proxy Express
        const formData = new FormData();
        formData.append('groupId', groupId);
        formData.append('file', new File([blob], fileName, { type: contentType }));

        const res = await fetch(`${cloudRunBase}/api/storage/upload`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
          body: formData,
        });

        if (res.ok) {
          const json = await res.json();
          if (json?.url) {
            return String(json.url);
          }
        }
      }
    } catch (err) {
      console.warn('[Cloud Run Storage fallback to Firebase Storage SDK]:', err);
    }
  }

  // 2. Upload direto ao Firebase Storage SDK (conforme storage.rules /attachments/{groupId}/...)
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `attachments/${groupId}/${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 7)}-${safeName}`;
  const storageRef = ref(storage, storagePath);
  await uploadBytes(storageRef, blob, {
    contentType,
    cacheControl: 'public, max-age=31536000, immutable',
  });
  return getDownloadURL(storageRef);
}

/**
 * Processa o arquivo selecionado pelo colaborador:
 * - Imagens: comprime client-side para WebP (máx 1280px, 75%) + gera thumbnail (~20KB).
 * - Vídeos (máx 25MB), PDFs e Planilhas XLSX/CSV (máx 10MB): envia para Storage.
 * Retorna APENAS metadados leves { name, type, url, thumbUrl, size } para gravar no Firestore.
 */
export async function processAndUploadAttachment(
  file: File,
  groupId: string
): Promise<AttachmentMeta> {
  const sizeError = validateAttachmentSize(file);
  if (sizeError) {
    throw new Error(sizeError);
  }

  if (file.type.startsWith('image/')) {
    const { mainBlob, thumbBlob, baseName } = await compressImageToWebpAndThumb(file);
    const webpName = `${baseName}.webp`;
    const thumbName = `${baseName}-thumb.webp`;

    const [url, thumbUrl] = await Promise.all([
      uploadSingleBlobToStorage(mainBlob, webpName, 'image/webp', groupId),
      uploadSingleBlobToStorage(thumbBlob, thumbName, 'image/webp', groupId),
    ]);

    return {
      name: webpName,
      type: 'image/webp',
      url,
      thumbUrl,
      size: mainBlob.size,
    };
  }

  const inferredType =
    file.type ||
    (file.name.toLowerCase().endsWith('.pdf')
      ? 'application/pdf'
      : file.name.toLowerCase().endsWith('.xlsx')
      ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      : file.name.toLowerCase().endsWith('.csv')
      ? 'text/csv'
      : 'application/octet-stream');

  const url = await uploadSingleBlobToStorage(file, file.name, inferredType, groupId);

  return {
    name: file.name,
    type: inferredType,
    url,
    thumbUrl: null,
    size: file.size,
  };
}
