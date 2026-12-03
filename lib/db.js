import { neon } from '@neondatabase/serverless';

// En production : Postgres (Neon) via DATABASE_URL.
// En local : scripts/dev.js fournit une base PGlite en mémoire.

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS sessions (
    id UUID PRIMARY KEY,
    device_id UUID NOT NULL,
    spot_id TEXT NOT NULL,
    session_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    duration_min INTEGER NOT NULL,
    swimmers INTEGER NOT NULL DEFAULT 0,
    riders INTEGER NOT NULL DEFAULT 0,
    boats_fishing INTEGER NOT NULL DEFAULT 0,
    boats_leisure INTEGER NOT NULL DEFAULT 0,
    boats_sailing INTEGER NOT NULL DEFAULT 0,
    products TEXT[] NOT NULL DEFAULT '{}',
    products_other TEXT,
    pollution TEXT[] NOT NULL DEFAULT '{}',
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_device_idx ON sessions (device_id, session_date DESC)`,
  `CREATE INDEX IF NOT EXISTS sessions_spot_idx ON sessions (spot_id, session_date)`,
  `ALTER TABLE sessions ADD COLUMN IF NOT EXISTS rating SMALLINT`,
  `CREATE TABLE IF NOT EXISTS health_reports (
    session_id UUID PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    device_id UUID NOT NULL,
    spot_id TEXT NOT NULL,
    session_date DATE NOT NULL,
    symptoms TEXT[] NOT NULL,
    consent_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS health_spot_idx ON health_reports (spot_id, session_date)`,
  `CREATE TABLE IF NOT EXISTS custom_spots (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    town TEXT,
    lat NUMERIC(8, 5) NOT NULL,
    lng NUMERIC(8, 5) NOT NULL,
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS spot_confirmations (
    spot_id TEXT NOT NULL REFERENCES custom_spots(id) ON DELETE CASCADE,
    device_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (spot_id, device_id)
  )`,
  `CREATE TABLE IF NOT EXISTS dd_decisions (
    id SERIAL PRIMARY KEY,
    spot_id TEXT NOT NULL,
    month TEXT NOT NULL,
    anomaly_key TEXT NOT NULL,
    anomaly_label TEXT NOT NULL,
    choice TEXT NOT NULL CHECK (choice IN ('accept', 'verify')),
    reason TEXT NOT NULL,
    before_min INTEGER NOT NULL,
    after_min INTEGER NOT NULL,
    simulated BOOLEAN NOT NULL DEFAULT false,
    device_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS dd_spot_idx ON dd_decisions (spot_id, month, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS page_views (
    day DATE NOT NULL,
    path TEXT NOT NULL,
    views INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, path)
  )`
];

let driver = null;
let ready = null;

function getDriver() {
  if (driver) return driver;
  if (globalThis.__surfjetonLocalDb) {
    driver = globalThis.__surfjetonLocalDb;
  } else {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw new Error('DATABASE_URL manquant');
    const sql = neon(url);
    driver = { query: (text, params = []) => sql.query(text, params) };
  }
  return driver;
}

async function migrate(d) {
  for (const statement of SCHEMA) await d.query(statement);
}

export async function query(text, params = []) {
  const d = getDriver();
  if (!ready) {
    ready = migrate(d).catch((err) => {
      ready = null;
      throw err;
    });
  }
  await ready;
  return d.query(text, params);
}
