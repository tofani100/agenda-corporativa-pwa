import { Router, Request, Response } from 'express';
import { Storage } from '@google-cloud/storage';
import multer from 'multer';
import { AuthenticatedRequest, requireFirebaseAuth } from '../middleware/auth.js';

export const storageRouter = Router();

const MAX_DIRECT_PROXY_BYTES = 25 * 1024 * 1024; // 25MB via proxy Express/Cloud Run HTTP/1.1
const MAX_SIGNED_UPLOAD_BYTES = 50 * 1024 * 1024; // 50MB via GCS V4 Signed URL (contorna limite 32MB do Cloud Run)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DIRECT_PROXY_BYTES },
});

const storage = new Storage();
const BUCKET_NAME = process.env.GCS_ATTACHMENTS_BUCKET || 'agenda-pernam-attachments-store';

let bucketEnsured = false;
async function getAttachmentsBucket() {
  const bucket = storage.bucket(BUCKET_NAME);
  if (!bucketEnsured) {
    try {
      const [exists] = await bucket.exists();
      if (!exists) {
        await storage.createBucket(BUCKET_NAME, {
          location: 'US-EAST1',
          standard: true,
        });
      }
      bucketEnsured = true;
    } catch (err: any) {
      console.warn('[GCS Bucket Ensure]:', err?.message);
    }
  }
  return bucket;
}

/**
 * POST /api/storage/upload
 * Recebe anexos otimizados client-side (WebP + thumb, Planilha <= 10MB, PDF/Vídeo <= 25MB)
 * validando Firebase ID Token e salva no Google Cloud Storage (NUNCA no Firestore!).
 */
storageRouter.post(
  '/upload',
  requireFirebaseAuth,
  upload.single('file'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Arquivo não enviado.' });
        return;
      }

      const env = req.authUser?.projectId === 'agenda-pernam-prod' ? 'prod' : 'dev';
      const rawGroup = String(req.body?.groupId || 'geral').replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeOriginal = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
      const objectKey = `attachments/${env}/${rawGroup}/${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}-${safeOriginal}`;

      const bucket = await getAttachmentsBucket();
      const gcsFile = bucket.file(objectKey);

      await gcsFile.save(file.buffer, {
        resumable: file.size > 5 * 1024 * 1024,
        contentType: file.mimetype || 'application/octet-stream',
        metadata: {
          cacheControl: 'public, max-age=31536000, immutable',
          metadata: {
            uploadedBy: req.authUser?.uid || '',
            uploadedEmail: req.authUser?.email || '',
            environment: env,
          },
        },
      });

      const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      const publicBase = process.env.PUBLIC_SERVICE_URL || `${proto}://${host}`;
      const encodedPath = objectKey.split('/').map(encodeURIComponent).join('/');
      const fileUrl = `${publicBase}/api/storage/object/${encodedPath}`;

      res.json({
        success: true,
        url: fileUrl,
        storagePath: objectKey,
        size: file.size,
        contentType: file.mimetype,
      });
    } catch (err: any) {
      console.error('[Storage Upload Error]:', err?.message);
      res.status(500).json({
        error: 'Falha ao armazenar anexo no Cloud Storage.',
        details: err?.message,
      });
    }
  }
);

/**
 * POST /api/storage/signed-upload-url
 * Gera URL assinada V4 (PUT direto no Google Cloud Storage) para arquivos grandes entre 25MB e 50MB,
 * contornando o limite HTTP/1.1 de 32MB do Cloud Run sem consumir RAM do container.
 */
storageRouter.post(
  '/signed-upload-url',
  requireFirebaseAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const fileName = String(req.body?.fileName || '').trim();
      const contentType = String(req.body?.contentType || 'application/octet-stream').trim();
      const size = Number(req.body?.size || 0);
      const rawGroup = String(req.body?.groupId || 'geral').replace(/[^a-zA-Z0-9_-]/g, '_');

      if (!fileName) {
        res.status(400).json({ error: 'Nome do arquivo não informado.' });
        return;
      }
      if (!Number.isFinite(size) || size <= 0 || size > MAX_SIGNED_UPLOAD_BYTES) {
        res.status(400).json({
          error: 'O arquivo excede o limite máximo permitido de 50MB.',
        });
        return;
      }

      const env = req.authUser?.projectId === 'agenda-pernam-prod' ? 'prod' : 'dev';
      const safeOriginal = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const objectKey = `attachments/${env}/${rawGroup}/${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}-${safeOriginal}`;

      const bucket = await getAttachmentsBucket();
      const gcsFile = bucket.file(objectKey);

      const [uploadUrl] = await gcsFile.getSignedUrl({
        version: 'v4',
        action: 'write',
        expires: Date.now() + 15 * 60 * 1000, // 15 min
        contentType,
      });

      const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      const publicBase = process.env.PUBLIC_SERVICE_URL || `${proto}://${host}`;
      const encodedPath = objectKey.split('/').map(encodeURIComponent).join('/');
      const fileUrl = `${publicBase}/api/storage/object/${encodedPath}`;

      res.json({
        success: true,
        uploadUrl,
        url: fileUrl,
        storagePath: objectKey,
        contentType,
      });
    } catch (err: any) {
      console.error('[Storage Signed URL Error]:', err?.message);
      res.status(500).json({
        error: 'Falha ao gerar URL de upload direto para arquivo grande.',
        details: err?.message,
      });
    }
  }
);

/**
 * GET /api/storage/object/attachments/:env/:groupId/:fileName
 * Streaming progressivo com suporte a HTTP Range (206 Partial Content) para vídeos,
 * PDFs inline (pdf.js) e imagens WebP com cache agressivo para o Service Worker do PWA.
 */
storageRouter.get(
  '/object/attachments/:env/:groupId/:fileName',
  async (req: Request, res: Response) => {
    try {
      const { env, groupId, fileName } = req.params;
      const objectKey = `attachments/${env}/${groupId}/${fileName}`;
      const bucket = await getAttachmentsBucket();
      const gcsFile = bucket.file(objectKey);

      const [exists] = await gcsFile.exists();
      if (!exists) {
        res.status(404).json({ error: 'Anexo não encontrado.' });
        return;
      }

      const [metadata] = await gcsFile.getMetadata();
      const totalSize = Number(metadata.size || 0);
      const contentType = metadata.contentType || 'application/octet-stream';

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

      const range = req.headers.range;
      // Cloud Run HTTP/1.1 bloqueia respostas > 32 MiB com HTTP 500.
      // Para arquivos > 25 MB (ex.: PDFs de 40–50 MB), redireciona 302 para URL assinada V4 direta do GCS
      // (download direto da borda do Google Storage, sem limite de 32 MB e sem consumir RAM do Cloud Run).
      if (totalSize > MAX_DIRECT_PROXY_BYTES) {
        const [signedReadUrl] = await gcsFile.getSignedUrl({
          version: 'v4',
          action: 'read',
          expires: Date.now() + 60 * 60 * 1000, // 1 hora
          responseType: contentType,
        });
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.redirect(302, signedReadUrl);
        return;
      }

      if (range && totalSize > 0) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : totalSize - 1;
        const chunkSize = end - start + 1;

        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
        res.setHeader('Content-Length', String(chunkSize));

        gcsFile
          .createReadStream({ start, end })
          .on('error', () => res.end())
          .pipe(res);
        return;
      }

      if (totalSize > 0) {
        res.setHeader('Content-Length', String(totalSize));
      }

      gcsFile
        .createReadStream()
        .on('error', () => res.end())
        .pipe(res);
    } catch (err: any) {
      res.status(500).json({ error: 'Erro ao transmitir anexo.', details: err?.message });
    }
  }
);
