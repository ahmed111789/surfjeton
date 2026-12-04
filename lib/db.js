import { neon } from '@neondatabase/serverless';

// Trois moteurs possibles, avec le même SQL :
// - Postgres externe (Neon) si DATABASE_URL est défini ;
// - sinon, sur Vercel, PGlite sauvegardé et chiffré dans Vercel Blob (lib/blobdb.js) ;
// - en local, scripts/dev.js fournit une base PGlite en mémoire.

export const SCHEMA = [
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
  `CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY,
    pseudo TEXT NOT NULL,
    pass_hash TEXT NOT NULL,
    bio TEXT,
    influencer BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS users_pseudo_idx ON users (lower(pseudo))`,
  `ALTER TABLE sessions ADD COLUMN IF NOT EXISTS user_id UUID`,
  `CREATE TABLE IF NOT EXISTS friendships (
    user_a UUID NOT NULL,
    user_b UUID NOT NULL,
    requested_by UUID NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_a, user_b),
    CHECK (user_a < user_b)
  )`,
  `CREATE TABLE IF NOT EXISTS clips (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    spot_id TEXT,
    caption TEXT,
    visibility TEXT NOT NULL CHECK (visibility IN ('public', 'friends')),
    video_url TEXT NOT NULL,
    poster_url TEXT,
    duration_s REAL,
    size_bytes INTEGER,
    hidden BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS clips_feed_idx ON clips (created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS clip_likes (
    clip_id UUID NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (clip_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS clip_reports (
    clip_id UUID NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (clip_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS lineup_games (
    id UUID PRIMARY KEY,
    device_id UUID NOT NULL,
    spot_id TEXT NOT NULL,
    amount INT NOT NULL CHECK (amount > 0),
    hs REAL NOT NULL,
    period REAL NOT NULL,
    waves REAL[] NOT NULL,
    pos INT NOT NULL DEFAULT 0,
    tips INT NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'en_cours',
    ridden REAL,
    local_height REAL,
    payout INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS lineup_games_device ON lineup_games (device_id, created_at)`,
  `ALTER TABLE lineup_games ADD COLUMN IF NOT EXISTS user_id UUID`,
  `CREATE INDEX IF NOT EXISTS lineup_games_week ON lineup_games (created_at, user_id)`,
  `CREATE TABLE IF NOT EXISTS lineup_daily (
    device_id UUID NOT NULL,
    day DATE NOT NULL,
    PRIMARY KEY (device_id, day)
  )`,
  `CREATE TABLE IF NOT EXISTS page_views (
    day DATE NOT NULL,
    path TEXT NOT NULL,
    views INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, path)
  )`
];

let driver = null;
let ready = null;

async function getDriver() {
  if (driver) return driver;
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (globalThis.__surfjetonLocalDb) {
    driver = globalThis.__surfjetonLocalDb;
  } else if (url) {
    const sql = neon(url);
    driver = {
      query: (text, params = []) => sql.query(text, params),
      // Toutes les instructions en une seule requête HTTP.
      batch: (statements) => sql.transaction(statements.map((t) => sql.query(t)))
    };
  } else if (process.env.BLOB_READ_WRITE_TOKEN && process.env.SESSION_SECRET) {
    driver = await import('./blobdb.js');
  } else {
    throw new Error('Aucune base de données configurée');
  }
  return driver;
}

async function migrate(d) {
  // Un seul aller-retour pour tout le schéma au lieu d'un par instruction.
  if (d.batch) await d.batch(SCHEMA);
  // greenskill-ignore G05 : repli pour un pilote sans envoi groupé.
  else for (const statement of SCHEMA) await d.query(statement);
  // Données de démonstration (fictives) pour le jury, seulement sur une base vide.
  if (process.env.DEMO_SEED === '1') {
    const [{ n }] = await d.query('SELECT COUNT(*)::int AS n FROM sessions');
    if (n === 0) {
      const { seed } = await import('../scripts/seed.js');
      await seed((text, params) => d.query(text, params));
    }
  }
}

export async function query(text, params = []) {
  const d = await getDriver();
  if (!ready) {
    ready = migrate(d).catch((err) => {
      ready = null;
      throw err;
    });
  }
  await ready;
  return d.query(text, params);
}
