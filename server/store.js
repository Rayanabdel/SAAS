import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');

const EMPTY = {
  users: [],
  businesses: [],
  leads: [],
  followups: [],
  jobs: [],
  events: [],
  sessions: {},
  meta: {},
};

let db = null;

export function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_PATH)) {
    db = structuredClone(EMPTY);
    persist();
    return db;
  }
  try {
    db = { ...structuredClone(EMPTY), ...JSON.parse(fs.readFileSync(DB_PATH, 'utf8')) };
  } catch {
    db = structuredClone(EMPTY);
  }
  return db;
}

export function get() {
  if (!db) load();
  return db;
}

function persist() {
  const tmp = `${DB_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_PATH);
}

/** Run a mutation and write it to disk once. */
export function mutate(fn) {
  const current = get();
  const result = fn(current);
  persist();
  return result;
}

export function reset() {
  db = structuredClone(EMPTY);
  persist();
}

export const storePaths = { DATA_DIR, DB_PATH };
