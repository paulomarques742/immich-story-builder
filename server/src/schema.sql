CREATE TABLE IF NOT EXISTS users (
  id          TEXT PRIMARY KEY,
  email       TEXT UNIQUE NOT NULL,
  name        TEXT NOT NULL,
  password_hash TEXT,
  immich_token TEXT,
  role        TEXT DEFAULT 'editor',
  created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS stories (
  id          TEXT PRIMARY KEY,
  slug        TEXT UNIQUE NOT NULL,
  title       TEXT NOT NULL,
  description TEXT,
  cover_asset_id TEXT,
  password_hash TEXT,
  immich_album_ids TEXT NOT NULL DEFAULT '[]',
  sync_mode   TEXT DEFAULT 'notify',
  published   INTEGER DEFAULT 0,
  created_by  TEXT REFERENCES users(id),
  created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS blocks (
  id          TEXT PRIMARY KEY,
  story_id    TEXT REFERENCES stories(id) ON DELETE CASCADE,
  type        TEXT NOT NULL,
  position    INTEGER NOT NULL,
  content     TEXT NOT NULL,
  created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS comments (
  id          TEXT PRIMARY KEY,
  story_id    TEXT REFERENCES stories(id) ON DELETE CASCADE,
  asset_id    TEXT NOT NULL,
  author_name TEXT NOT NULL,
  body        TEXT NOT NULL,
  approved    INTEGER DEFAULT 1,
  created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS likes (
  id          TEXT PRIMARY KEY,
  story_id    TEXT REFERENCES stories(id) ON DELETE CASCADE,
  asset_id    TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(story_id, asset_id, fingerprint)
);

CREATE TABLE IF NOT EXISTS story_assets (
  story_id    TEXT REFERENCES stories(id) ON DELETE CASCADE,
  asset_id    TEXT NOT NULL,
  album_id    TEXT NOT NULL,
  seen_at     DATETIME DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (story_id, asset_id)
);

CREATE TABLE IF NOT EXISTS sync_notifications (
  id          TEXT PRIMARY KEY,
  story_id    TEXT REFERENCES stories(id) ON DELETE CASCADE,
  new_asset_ids TEXT NOT NULL,
  created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
  dismissed   INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS contributions (
  id              TEXT PRIMARY KEY,
  story_id        TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  immich_asset_id TEXT,
  original_name   TEXT NOT NULL,
  mime_type       TEXT NOT NULL,
  uploader_name   TEXT,
  status          TEXT NOT NULL DEFAULT 'pending'
                    CHECK(status IN ('pending','approved','rejected')),
  uploaded_at     DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS notifications (
  id          TEXT PRIMARY KEY,
  user_id     TEXT REFERENCES users(id) ON DELETE CASCADE,
  type        TEXT NOT NULL,
  payload     TEXT NOT NULL,
  read        INTEGER DEFAULT 0,
  created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Grupos de partilha: um link fixo (/g/:slug) que lista as stories partilhadas com o grupo.
-- ("groups" é palavra reservada no SQLite, daí o prefixo share_)
CREATE TABLE IF NOT EXISTS share_groups (
  id            TEXT PRIMARY KEY,
  slug          TEXT UNIQUE NOT NULL,
  name          TEXT NOT NULL,
  description   TEXT,
  password_hash TEXT,
  created_by    TEXT REFERENCES users(id),
  created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS share_group_stories (
  group_id    TEXT NOT NULL REFERENCES share_groups(id) ON DELETE CASCADE,
  story_id    TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  added_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (group_id, story_id)
);

-- v2: metadados dos assets, para o viewer não depender de pedidos ao Immich
CREATE TABLE IF NOT EXISTS asset_meta (
  asset_id   TEXT PRIMARY KEY,
  type       TEXT NOT NULL DEFAULT 'IMAGE',
  width      INTEGER,
  height     INTEGER,
  color      TEXT,
  taken_at   TEXT,
  lat        REAL,
  lng        REAL,
  city       TEXT,
  country    TEXT,
  duration   REAL,
  people     TEXT NOT NULL DEFAULT '[]',
  fetched_at INTEGER NOT NULL
);

-- v2: uploads de convidados em partes (limite de 100 MB por pedido na Cloudflare)
CREATE TABLE IF NOT EXISTS uploads (
  id            TEXT PRIMARY KEY,
  story_id      TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  mime_type     TEXT NOT NULL,
  size          INTEGER NOT NULL,
  modified_at   TEXT,
  uploader_name TEXT,
  created_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_blocks_story       ON blocks(story_id, position);
CREATE INDEX IF NOT EXISTS idx_comments_story     ON comments(story_id, asset_id);
CREATE INDEX IF NOT EXISTS idx_likes_story        ON likes(story_id, asset_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_contrib_story      ON contributions(story_id, status);
CREATE INDEX IF NOT EXISTS idx_group_stories      ON share_group_stories(story_id);

-- Avisos de fotos novas (Web Push). kind: 's' = story, 'g' = grupo.
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint   TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  target_id  TEXT NOT NULL,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  stamp      TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
-- O que já foi anunciado: fotos de cada story, stories de cada grupo (JSON).
CREATE TABLE IF NOT EXISTS push_state (
  kind TEXT NOT NULL,
  id   TEXT NOT NULL,
  rev  INTEGER NOT NULL DEFAULT 0,
  seen TEXT NOT NULL,
  PRIMARY KEY (kind, id)
);
CREATE INDEX IF NOT EXISTS idx_push_target ON push_subs(kind, target_id);
