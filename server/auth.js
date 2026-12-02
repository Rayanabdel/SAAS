import crypto from 'node:crypto';
import { get, mutate, newId } from './store.js';

const SESSION_COOKIE = 'rf_session';
const SESSION_MS = 1000 * 60 * 60 * 24 * 30;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const [scheme, salt, hash] = stored.split(':');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

export function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  mutate((db) => {
    const now = Date.now();
    for (const [key, session] of Object.entries(db.sessions)) {
      if (session.expiresAt < now) delete db.sessions[key];
    }
    db.sessions[token] = { userId, expiresAt: now + SESSION_MS, createdAt: new Date().toISOString() };
  });
  return token;
}

export function destroySession(token) {
  if (!token) return;
  mutate((db) => {
    delete db.sessions[token];
  });
}

export function userFromToken(token) {
  if (!token) return null;
  const db = get();
  const session = db.sessions[token];
  if (!session || session.expiresAt < Date.now()) return null;
  const user = db.users.find((u) => u.id === session.userId);
  if (!user) return null;
  const business = db.businesses.find((b) => b.id === user.businessId) || null;
  return { user, business };
}

export function parseCookies(header = '') {
  return header.split(';').reduce((acc, part) => {
    const index = part.indexOf('=');
    if (index === -1) return acc;
    const key = part.slice(0, index).trim();
    if (!key) return acc;
    acc[key] = decodeURIComponent(part.slice(index + 1).trim());
    return acc;
  }, {});
}

export function sessionCookie(token) {
  return `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.floor(SESSION_MS / 1000)}`;
}

export function clearCookie() {
  return `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
}

export function readSessionToken(req) {
  return parseCookies(req.headers.cookie || '')[SESSION_COOKIE] || null;
}

export function requireAuth(req, res, next) {
  const found = userFromToken(readSessionToken(req));
  if (!found) return res.status(401).json({ error: 'Not signed in' });
  req.user = found.user;
  req.business = found.business;
  next();
}

export function createUserWithBusiness({ email, password, businessName, industry = 'plumbing', city = '' }) {
  const normalized = String(email || '').trim().toLowerCase();
  const db = get();
  if (db.users.some((u) => u.email === normalized)) {
    const error = new Error('An account with that email already exists');
    error.status = 409;
    throw error;
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized)) {
    const error = new Error('Enter a valid email address');
    error.status = 400;
    throw error;
  }
  if (String(password || '').length < 8) {
    const error = new Error('Password must be at least 8 characters');
    error.status = 400;
    throw error;
  }
  const businessId = newId('biz');
  const userId = newId('usr');
  mutate((store) => {
    store.businesses.push({
      id: businessId,
      name: String(businessName || 'My Service Business').trim().slice(0, 80),
      industry,
      city: String(city || '').trim().slice(0, 60),
      agentName: 'Team',
      phone: '',
      plan: 'growth',
      subscriptionMonthly: 199,
      automationEnabled: true,
      demo: false,
      quietHours: { start: 8, end: 20 },
      rules: { firstResponseHours: 24, quoteFollowUpDays: 3, dormantDays: 270, replySilenceDays: 5, maxTouches: 3 },
      avgJobValue: 650,
      createdAt: new Date().toISOString(),
    });
    store.users.push({
      id: userId,
      email: normalized,
      passwordHash: hashPassword(password),
      businessId,
      name: normalized.split('@')[0],
      role: 'owner',
      createdAt: new Date().toISOString(),
    });
  });
  return { userId, businessId };
}

export function logEvent(db, businessId, type, message, extra = {}) {
  db.events.unshift({
    id: newId('evt'),
    businessId,
    type,
    message,
    at: new Date().toISOString(),
    ...extra,
  });
  db.events = db.events.slice(0, 400);
}
