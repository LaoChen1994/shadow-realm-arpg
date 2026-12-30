import path from 'node:path';
import { createGameServer } from './app.ts';

const PORT = Number(process.env.PORT || 4100);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
const DIST_DIR = process.env.DIST_DIR || path.resolve(process.cwd(), 'dist');
const WORLD_BOSS_MAX_HP = process.env.WORLD_BOSS_MAX_HP ? Number(process.env.WORLD_BOSS_MAX_HP) : undefined;

const { server } = createGameServer({ dataDir: DATA_DIR, distDir: DIST_DIR, worldBossMaxHp: WORLD_BOSS_MAX_HP });

server.listen(PORT, HOST, () => {
  console.log(`[shadow-realm-server] listening on http://${HOST}:${PORT} (data: ${DATA_DIR})`);
});
