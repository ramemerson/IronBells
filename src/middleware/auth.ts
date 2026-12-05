import type { NextFunction, Request, Response } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import { upsertUser } from '../db/queries.ts';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  displayName: string;
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token is missing.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = typeof decoded.email === 'string' ? decoded.email : '';
    const displayName =
      typeof decoded.name === 'string'
        ? decoded.name
        : email
          ? email.split('@')[0]
          : 'Athlete';

    await upsertUser(decoded.uid, email, displayName);

    req.user = {
      uid: decoded.uid,
      email,
      displayName,
    };
    next();
  } catch (error) {
    console.error('Auth verification failed:', error);
    res.status(401).json({ error: 'Your session expired or is invalid. Please sign in again.' });
  }
}
