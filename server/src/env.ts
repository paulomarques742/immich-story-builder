import path from 'node:path';

export type Lang = 'en' | 'pt';

const int = (v: string | undefined, d: number) => { const n = parseInt(v ?? '', 10); return Number.isFinite(n) ? n : d; };
const e = process.env;

const dbPath = path.resolve(e.DATABASE_PATH || './data/db.sqlite');

export const env = {
  prod: e.NODE_ENV === 'production',
  port: int(e.PORT, 3001),
  dbPath,
  dataDir: path.dirname(dbPath),
  webDist: path.resolve(e.WEB_DIST || '../web/dist'),
  jwtSecret: e.JWT_SECRET || '',
  adminEmail: (e.ADMIN_EMAIL || '').trim().toLowerCase(),
  // Para o que não tem a língua de um visitante: pré-visualização de links, avisos de quem se inscreveu antes de haver escolha.
  lang: (/^pt/i.test(e.DEFAULT_LANG || '') ? 'pt' : 'en') as Lang,
  publicUrl: (e.PUBLIC_URL || '').replace(/\/$/, ''),
  immichUrl: (e.IMMICH_URL || '').replace(/\/$/, '').replace(/\/api$/, ''),
  immichKey: e.IMMICH_API_KEY || '',
  contribAlbum: e.IMMICH_CONTRIBUTIONS_ALBUM || 'Memoire',
  contribMaxBytes: int(e.CONTRIBUTION_MAX_SIZE_MB, 200) * 1024 * 1024,
  cacheMaxBytes: int(e.CACHE_MAX_MB, 2048) * 1024 * 1024,
  syncMinutes: Math.max(1, int(e.SYNC_INTERVAL_MINUTES, 15)),
  // Minutos sem alterações numa story antes de avisar quem a segue.
  pushQuietMinutes: Math.max(0, int(e.PUSH_QUIET_MINUTES, 10)),
  pushRetryMs: int(e.PUSH_RETRY_MS, 2000),
  pushTestOrigin: e.PUSH_TEST_ORIGIN || '', // só para testes: aceita um serviço de push simulado
  importCfg: {
    burstSeconds: int(e.IMPORT_BURST_THRESHOLD_SECONDS, 45),
    gpsMeters: int(e.IMPORT_GPS_PROXIMITY_METERS, 200),
    videoSeconds: int(e.IMPORT_VIDEO_LONG_SECONDS, 10),
    featuredMinRating: int(e.IMPORT_FEATURED_MIN_RATING, 4),
  },
};

export function checkEnv() {
  const problems: string[] = [];
  if (env.jwtSecret.length < 32) problems.push('JWT_SECRET is missing or has fewer than 32 characters (create one: openssl rand -base64 48)');
  if (!env.immichUrl) problems.push('IMMICH_URL is missing');
  if (!env.immichKey) problems.push('IMMICH_API_KEY is missing');
  if (problems.length) {
    for (const p of problems) console.error('FATAL:', p);
    process.exit(1);
  }
}
