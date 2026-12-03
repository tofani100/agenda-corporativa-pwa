import { Request, Response, NextFunction } from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

const ALLOWED_PROJECTS = (
  process.env.ALLOWED_FIREBASE_PROJECTS || 'agenda-pernam-dev,agenda-pernam-prod'
)
  .split(',')
  .map((p) => p.trim())
  .filter(Boolean);

export interface AuthenticatedRequest extends Request {
  authUser?: {
    uid: string;
    email: string;
    projectId: string;
    name?: string;
  };
}

export async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Token Firebase ausente no cabeçalho Authorization.' });
    return;
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Token Firebase vazio.' });
    return;
  }

  try {
    const { payload } = await jwtVerify(idToken, FIREBASE_JWKS, {
      audience: ALLOWED_PROJECTS,
    });

    const aud = typeof payload.aud === 'string' ? payload.aud : ALLOWED_PROJECTS[0];
    const expectedIssuer = `https://securetoken.google.com/${aud}`;
    if (payload.iss !== expectedIssuer) {
      res.status(401).json({ error: 'Emissor do token Firebase inválido.' });
      return;
    }

    const uid = typeof payload.user_id === 'string' ? payload.user_id : (payload.sub || '');
    const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';

    if (!uid || !email) {
      res.status(401).json({ error: 'Token Firebase sem UID ou e-mail válido.' });
      return;
    }

    req.authUser = {
      uid,
      email,
      projectId: aud,
      name: typeof payload.name === 'string' ? payload.name : undefined,
    };

    next();
  } catch (err: any) {
    res.status(401).json({
      error: 'Falha ao validar Firebase ID Token.',
      details: err?.message || 'invalid_token',
    });
  }
}
