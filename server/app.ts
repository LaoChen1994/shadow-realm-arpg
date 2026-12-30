import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type {
  EquipmentItem,
  GemKind,
  HeroClassId,
  ItemRarity,
  OnlineHeroPresence,
  SavePayload,
  TitleId,
  WingTier,
  WorldBossState,
  WorldChatMessage,
  ZoneId,
} from '../src/shared/types.ts';
import { GameDatabase } from './db.ts';

const MAX_BODY_BYTES = 512 * 1024;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(payload);
}

function getBearerToken(req: http.IncomingMessage): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  return token.length > 0 ? token : null;
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return await new Promise((resolve, reject) => {
    let total = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        if (!text) {
          resolve({});
          return;
        }
        const parsed = JSON.parse(text);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          reject(new Error('INVALID_JSON'));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function serveStaticFile(res: http.ServerResponse, distDir: string, pathname: string): boolean {
  if (!fs.existsSync(distDir)) return false;
  const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolved = path.resolve(distDir, relPath);
  if (!resolved.startsWith(path.resolve(distDir))) {
    return false;
  }
  const targetFile = fs.existsSync(resolved) && fs.statSync(resolved).isFile()
    ? resolved
    : path.join(distDir, 'index.html');

  if (!fs.existsSync(targetFile)) return false;
  const ext = path.extname(targetFile).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  fs.createReadStream(targetFile).pipe(res);
  return true;
}

export function createGameServer(options: {
  dataDir: string;
  distDir?: string;
  worldBossMaxHp?: number;
}): {
  server: http.Server;
  db: GameDatabase;
} {
  const db = new GameDatabase(options.dataDir);
  const distDir = options.distDir ?? path.resolve(process.cwd(), 'dist');

  // Real-time in-memory Sanctuary presence & World Chat/Broadcast hub
  const livePlayers = new Map<string, OnlineHeroPresence>();
  const worldMessages: WorldChatMessage[] = [
    {
      id: 'sys_welcome',
      kind: 'broadcast',
      senderName: '圣域公告',
      text: '欢迎踏入《暗影纪元：遗忘圣域》！全服世界首领「赤月魔龙·巴哈姆特」已降临，点击顶部【魔龙】按钮即可全服共斗！',
      createdAt: Date.now(),
    },
  ];
  let chatSeq = 1;
  const PRESENCE_TTL_MS = 18_000;

  // Shared Server World Boss Raid Hub
  const WORLD_BOSS_ROSTER = [
    { name: '赤月魔龙·巴哈姆特', title: '全服共斗世界首领 · 灭世龙炎', level: 25 },
    { name: '深渊毁灭君主·迪亚波罗', title: '全服共斗世界首领 · 恐惧化身', level: 26 },
    { name: '永夜骸骨皇帝·李奥瑞克', title: '全服共斗世界首领 · 冥界主宰', level: 24 },
  ];
  const WB_DEFAULT_HP = Math.max(2000, Math.round(options.worldBossMaxHp ?? 60_000));
  const WB_RESPAWN_MS = 45_000;

  interface RaidParticipant {
    actorId: string;
    heroName: string;
    classId: HeroClassId;
    totalDamage: number;
    hits: number;
    lastHitAt: number;
  }

  let wbCycle = 1;
  let wbHp = WB_DEFAULT_HP;
  let wbMaxHp = WB_DEFAULT_HP;
  let wbAlive = true;
  let wbSlainBy: string | null = null;
  let wbRespawnAt: number | null = null;
  const wbParticipants = new Map<string, RaidParticipant>();
  const wbClaimedActors = new Set<string>();

  const pushServerBroadcast = (text: string): void => {
    chatSeq += 1;
    worldMessages.push({
      id: `msg_${Date.now()}_${chatSeq}`,
      kind: 'broadcast',
      senderName: '全服通告',
      text,
      createdAt: Date.now(),
    });
    if (worldMessages.length > 40) {
      worldMessages.splice(0, worldMessages.length - 40);
    }
  };

  const checkWorldBossRespawn = (): void => {
    if (!wbAlive && wbRespawnAt && Date.now() >= wbRespawnAt) {
      wbCycle += 1;
      wbMaxHp = WB_DEFAULT_HP;
      wbHp = wbMaxHp;
      wbAlive = true;
      wbSlainBy = null;
      wbRespawnAt = null;
      wbParticipants.clear();
      wbClaimedActors.clear();
      const tpl = WORLD_BOSS_ROSTER[(wbCycle - 1) % WORLD_BOSS_ROSTER.length];
      pushServerBroadcast(`全服世界首领「${tpl.name}」(第 ${wbCycle} 轮) 已重新苏醒，全服勇者速往讨伐！`);
    }
  };

  const buildWorldBossView = (actorId: string | null): WorldBossState => {
    checkWorldBossRespawn();
    const tpl = WORLD_BOSS_ROSTER[(wbCycle - 1) % WORLD_BOSS_ROSTER.length];
    const sorted = Array.from(wbParticipants.values()).sort(
      (a, b) => b.totalDamage - a.totalDamage || b.hits - a.hits,
    );
    const rankings = sorted.slice(0, 10).map((p, idx) => ({
      rank: idx + 1,
      actorId: p.actorId,
      heroName: p.heroName,
      classId: p.classId,
      totalDamage: p.totalDamage,
      hits: p.hits,
    }));
    const myIdx = actorId ? sorted.findIndex((p) => p.actorId === actorId) : -1;
    const myEntry = myIdx >= 0 ? sorted[myIdx] : null;
    const rewardClaimed = Boolean(actorId && wbClaimedActors.has(actorId));
    const canClaimReward = Boolean(!wbAlive && myEntry && myEntry.totalDamage > 0 && !rewardClaimed);

    return {
      cycle: wbCycle,
      name: tpl.name,
      title: tpl.title,
      level: tpl.level,
      hp: wbHp,
      maxHp: wbMaxHp,
      alive: wbAlive,
      slainBy: wbSlainBy,
      respawnAt: wbRespawnAt,
      rankings,
      myDamage: myEntry?.totalDamage ?? 0,
      myRank: myIdx >= 0 ? myIdx + 1 : null,
      canClaimReward,
      rewardClaimed,
    };
  };

  const pruneLivePlayers = (): void => {
    const cutoff = Date.now() - PRESENCE_TTL_MS;
    for (const [sid, p] of livePlayers) {
      if (p.updatedAt < cutoff) {
        livePlayers.delete(sid);
      }
    }
  };

  const server = http.createServer(async (req, res) => {
    const method = (req.method || 'GET').toUpperCase();
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = urlObj.pathname;

    // Allow same-origin & local Vite dev CORS cleanly
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          service: 'shadow-realm-arpg-server',
          usersCount: db.getUsersCount(),
        });
        return;
      }

      if (pathname === '/api/auth/register' && method === 'POST') {
        const body = await readJsonBody(req);
        const username = typeof body.username === 'string' ? body.username : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const result = db.registerUser(username, password);
        if (!result.ok) {
          sendJson(res, 400, { ok: false, error: result.error });
          return;
        }
        sendJson(res, 201, {
          ok: true,
          token: result.token,
          user: result.user,
          save: null,
        });
        return;
      }

      if (pathname === '/api/auth/login' && method === 'POST') {
        const body = await readJsonBody(req);
        const username = typeof body.username === 'string' ? body.username : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const result = db.loginUser(username, password);
        if (!result.ok) {
          sendJson(res, 401, { ok: false, error: result.error });
          return;
        }
        sendJson(res, 200, {
          ok: true,
          token: result.token,
          user: result.user,
          save: result.save
            ? { payload: result.save.payload, summary: result.save.summary, updatedAt: result.save.updatedAt }
            : null,
        });
        return;
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        db.logoutSession(getBearerToken(req));
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === '/api/auth/me' && method === 'GET') {
        const session = db.resolveSession(getBearerToken(req));
        if (!session) {
          sendJson(res, 401, { ok: false, error: '登录态已过期，请重新登录' });
          return;
        }
        const save = db.getSave(session.userId);
        sendJson(res, 200, {
          ok: true,
          user: { id: session.userId, username: session.username },
          save: save
            ? { payload: save.payload, summary: save.summary, updatedAt: save.updatedAt }
            : null,
        });
        return;
      }

      if (pathname === '/api/save' && method === 'GET') {
        const session = db.resolveSession(getBearerToken(req));
        if (!session) {
          sendJson(res, 401, { ok: false, error: '请先登录账号' });
          return;
        }
        const save = db.getSave(session.userId);
        sendJson(res, 200, {
          ok: true,
          save: save
            ? { payload: save.payload, summary: save.summary, updatedAt: save.updatedAt }
            : null,
        });
        return;
      }

      if (pathname === '/api/save' && method === 'PUT') {
        const session = db.resolveSession(getBearerToken(req));
        if (!session) {
          sendJson(res, 401, { ok: false, error: '请先登录账号再同步云存档' });
          return;
        }
        const body = await readJsonBody(req);
        const payload = body.payload as Partial<SavePayload> | undefined;
        const powerScore = typeof body.powerScore === 'number' ? body.powerScore : 0;
        if (!payload || payload.version !== 1 || !payload.player || typeof payload.player !== 'object') {
          sendJson(res, 400, { ok: false, error: '存档数据格式无效' });
          return;
        }
        const stored = db.putSave(
          session.userId,
          session.username,
          payload as SavePayload,
          powerScore,
        );
        sendJson(res, 200, {
          ok: true,
          updatedAt: stored.updatedAt,
          summary: stored.summary,
        });
        return;
      }

      if (pathname === '/api/save' && method === 'DELETE') {
        const session = db.resolveSession(getBearerToken(req));
        if (!session) {
          sendJson(res, 401, { ok: false, error: '请先登录账号' });
          return;
        }
        db.deleteSave(session.userId);
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === '/api/leaderboard' && method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          entries: db.getLeaderboard(20),
        });
        return;
      }

      const inspectMatch = pathname.match(/^\/api\/leaderboard\/([^/]+)\/inspect$/);
      if (inspectMatch && method === 'GET') {
        const targetUsername = decodeURIComponent(inspectMatch[1]);
        const profile = db.getInspectProfile(targetUsername);
        if (!profile) {
          sendJson(res, 404, { ok: false, error: '未找到该英雄的公开配装档案' });
          return;
        }
        sendJson(res, 200, {
          ok: true,
          profile,
        });
        return;
      }

      if (pathname === '/api/market' && method === 'GET') {
        const session = db.resolveSession(getBearerToken(req));
        const { listings, pendingGold } = db.getMarket(session?.userId ?? null);
        sendJson(res, 200, { ok: true, listings, pendingGold });
        return;
      }

      if (pathname === '/api/market/list' && method === 'POST') {
        const session = db.resolveSession(getBearerToken(req));
        if (!session) {
          sendJson(res, 401, { ok: false, error: '请先登录圣域通行证后再上架装备' });
          return;
        }
        const body = await readJsonBody(req);
        const item = body.item as Partial<EquipmentItem> | undefined;
        const price = typeof body.price === 'number' ? body.price : 0;
        const heroName = typeof body.heroName === 'string' ? body.heroName : session.username;
        if (!item || !item.id || !item.name || !item.slot || !item.baseStat) {
          sendJson(res, 400, { ok: false, error: '装备数据格式无效' });
          return;
        }
        const result = db.createMarketListing(
          session.userId,
          session.username,
          heroName,
          item as EquipmentItem,
          price,
        );
        if (!result.ok) {
          sendJson(res, 400, { ok: false, error: result.error });
          return;
        }
        sendJson(res, 201, { ok: true, listing: result.listing });
        return;
      }

      if (pathname === '/api/market/buy' && method === 'POST') {
        const session = db.resolveSession(getBearerToken(req));
        if (!session) {
          sendJson(res, 401, { ok: false, error: '请先登录圣域通行证后再购买装备' });
          return;
        }
        const body = await readJsonBody(req);
        const listingId = typeof body.listingId === 'string' ? body.listingId : '';
        const result = db.buyMarketListing(session.userId, listingId);
        if (!result.ok) {
          sendJson(res, 400, { ok: false, error: result.error });
          return;
        }
        sendJson(res, 200, { ok: true, listing: result.listing });
        return;
      }

      if (pathname === '/api/market/cancel' && method === 'POST') {
        const session = db.resolveSession(getBearerToken(req));
        if (!session) {
          sendJson(res, 401, { ok: false, error: '请先登录圣域通行证' });
          return;
        }
        const body = await readJsonBody(req);
        const listingId = typeof body.listingId === 'string' ? body.listingId : '';
        const result = db.cancelMarketListing(session.userId, listingId);
        if (!result.ok) {
          sendJson(res, 400, { ok: false, error: result.error });
          return;
        }
        sendJson(res, 200, { ok: true, listing: result.listing });
        return;
      }

      if (pathname === '/api/market/claim-gold' && method === 'POST') {
        const session = db.resolveSession(getBearerToken(req));
        if (!session) {
          sendJson(res, 401, { ok: false, error: '请先登录圣域通行证' });
          return;
        }
        const amount = db.claimMarketGold(session.userId);
        sendJson(res, 200, { ok: true, amount });
        return;
      }

      if (pathname === '/api/world/heartbeat' && method === 'POST') {
        pruneLivePlayers();
        const session = db.resolveSession(getBearerToken(req));
        const body = await readJsonBody(req);
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId.slice(0, 48) : '';
        if (sessionId) {
          const rawClass = body.classId;
          const classId: HeroClassId =
            rawClass === 'warrior' || rawClass === 'mage' || rawClass === 'summoner'
              ? rawClass
              : 'warrior';
          const rawZone = body.zone;
          const zone: ZoneId =
            rawZone === 'sanctuary' ||
            rawZone === 'darkwood' ||
            rawZone === 'bonegrave' ||
            rawZone === 'lavacavern'
              ? rawZone
              : 'sanctuary';
          const wingTierRaw = Number(body.wingTier ?? 0);
          const wingTier = (Math.max(0, Math.min(3, Math.floor(wingTierRaw))) as WingTier);
          livePlayers.set(sessionId, {
            sessionId,
            username: session?.username ?? null,
            heroName: String(body.heroName || '暗影行者').slice(0, 16),
            classId,
            level: Math.max(1, Math.min(30, Math.round(Number(body.level ?? 1)))),
            wingTier,
            activeTitle: (typeof body.activeTitle === 'string' ? body.activeTitle : null) as TitleId | null,
            zone,
            x: Number(body.x ?? 760),
            y: Number(body.y ?? 820),
            facing: Number(body.facing ?? 1.57),
            updatedAt: Date.now(),
          });
        }
        const players = Array.from(livePlayers.values());
        sendJson(res, 200, {
          ok: true,
          onlineCount: players.length,
          players,
          messages: worldMessages,
        });
        return;
      }

      if (pathname === '/api/world/chat' && method === 'POST') {
        const body = await readJsonBody(req);
        const text = typeof body.text === 'string' ? body.text.trim().slice(0, 120) : '';
        if (!text) {
          sendJson(res, 400, { ok: false, error: '发言内容不能为空' });
          return;
        }
        const kind = body.kind === 'broadcast' ? 'broadcast' : 'chat';
        const rawClass = body.classId;
        const classId: HeroClassId | undefined =
          rawClass === 'warrior' || rawClass === 'mage' || rawClass === 'summoner'
            ? rawClass
            : undefined;
        chatSeq += 1;
        const msg: WorldChatMessage = {
          id: `msg_${Date.now()}_${chatSeq}`,
          kind,
          senderName: String(body.senderName || '勇者').slice(0, 16),
          classId,
          text,
          createdAt: Date.now(),
        };
        worldMessages.push(msg);
        if (worldMessages.length > 40) {
          worldMessages.splice(0, worldMessages.length - 40);
        }
        sendJson(res, 201, { ok: true, message: msg, messages: worldMessages });
        return;
      }

      if (pathname === '/api/world/state' && method === 'GET') {
        pruneLivePlayers();
        const players = Array.from(livePlayers.values());
        sendJson(res, 200, {
          ok: true,
          onlineCount: players.length,
          players,
          messages: worldMessages,
        });
        return;
      }

      if (pathname === '/api/worldboss' && method === 'GET') {
        const session = db.resolveSession(getBearerToken(req));
        const qActor = urlObj.searchParams.get('actorId');
        const actorId = session?.userId ?? (qActor ? qActor.slice(0, 48) : null);
        sendJson(res, 200, { ok: true, boss: buildWorldBossView(actorId) });
        return;
      }

      if (pathname === '/api/worldboss/attack' && method === 'POST') {
        checkWorldBossRespawn();
        const session = db.resolveSession(getBearerToken(req));
        const body = await readJsonBody(req);
        const actorId =
          session?.userId ?? (typeof body.actorId === 'string' ? body.actorId.slice(0, 48) : '');
        if (!actorId) {
          sendJson(res, 400, { ok: false, error: '无效的勇者标识' });
          return;
        }
        if (!wbAlive) {
          sendJson(res, 400, {
            ok: false,
            error: '当前世界首领已被全服击杀！请领取讨伐宝箱并等待下一轮刷新。',
            boss: buildWorldBossView(actorId),
          });
          return;
        }
        const rawClass = body.classId;
        const classId: HeroClassId =
          rawClass === 'warrior' || rawClass === 'mage' || rawClass === 'summoner'
            ? rawClass
            : 'warrior';
        const heroName = String(body.heroName || session?.username || '暗影勇者').slice(0, 16);
        const powerScore = Math.max(200, Math.min(80_000, Math.round(Number(body.powerScore ?? 800))));
        const existing = wbParticipants.get(actorId);
        const now = Date.now();
        if (existing && now - existing.lastHitAt < 400) {
          sendJson(res, 429, {
            ok: false,
            error: '技能调息中，请稍候再发动连招！',
            boss: buildWorldBossView(actorId),
          });
          return;
        }

        const isCrit = Math.random() < 0.34;
        const variance = 0.88 + Math.random() * 0.28;
        const rawDmg = Math.max(
          450,
          Math.min(18_000, Math.round((480 + powerScore * 0.42) * variance * (isCrit ? 1.65 : 1))),
        );
        const dealt = Math.min(wbHp, rawDmg);
        wbHp = Math.max(0, wbHp - dealt);

        if (existing) {
          existing.heroName = heroName;
          existing.classId = classId;
          existing.totalDamage += dealt;
          existing.hits += 1;
          existing.lastHitAt = now;
        } else {
          wbParticipants.set(actorId, {
            actorId,
            heroName,
            classId,
            totalDamage: dealt,
            hits: 1,
            lastHitAt: now,
          });
        }

        let killingBlow = false;
        if (wbHp <= 0) {
          wbAlive = false;
          wbSlainBy = heroName;
          wbRespawnAt = now + WB_RESPAWN_MS;
          killingBlow = true;
          const tpl = WORLD_BOSS_ROSTER[(wbCycle - 1) % WORLD_BOSS_ROSTER.length];
          pushServerBroadcast(
            `【全服首领击杀】勇者「${heroName}」给予「${tpl.name}」致命一击！所有参战勇者快前往【魔龙】界面领取讨伐宝箱！`,
          );
        }

        sendJson(res, 200, {
          ok: true,
          damage: dealt,
          crit: isCrit,
          killingBlow,
          boss: buildWorldBossView(actorId),
        });
        return;
      }

      if (pathname === '/api/worldboss/claim' && method === 'POST') {
        checkWorldBossRespawn();
        const session = db.resolveSession(getBearerToken(req));
        const body = await readJsonBody(req);
        const actorId =
          session?.userId ?? (typeof body.actorId === 'string' ? body.actorId.slice(0, 48) : '');
        if (!actorId) {
          sendJson(res, 400, { ok: false, error: '无效的勇者标识' });
          return;
        }
        const view = buildWorldBossView(actorId);
        if (!view.canClaimReward) {
          sendJson(res, 400, {
            ok: false,
            error: view.rewardClaimed ? '本轮全服首领宝箱已领取过了！' : '尚未满足领奖条件（需参战并等待首领被击杀）。',
            boss: view,
          });
          return;
        }
        wbClaimedActors.add(actorId);
        const isTop3 = (view.myRank ?? 99) <= 3;
        const reward: {
          gold: number;
          feathers: number;
          mayaGems: number;
          gemKind: GemKind;
          rarity: ItemRarity;
          rank: number;
        } = {
          gold: isTop3 ? 1800 : 850,
          feathers: isTop3 ? 4 : 2,
          mayaGems: isTop3 ? 2 : 1,
          gemKind: isTop3 ? 'shadow_rune' : 'ruby',
          rarity: isTop3 ? 'legendary' : 'epic',
          rank: view.myRank ?? 1,
        };
        sendJson(res, 200, {
          ok: true,
          reward,
          boss: buildWorldBossView(actorId),
        });
        return;
      }

      if (pathname === '/api/guilds' && method === 'GET') {
        const session = db.resolveSession(getBearerToken(req));
        const { myGuild, guilds } = db.getGuilds(session?.userId ?? null);
        sendJson(res, 200, { ok: true, myGuild, guilds });
        return;
      }

      if (pathname === '/api/guilds/create' && method === 'POST') {
        const session = db.resolveSession(getBearerToken(req));
        if (!session) {
          sendJson(res, 401, { ok: false, error: '请先登录云端账号后再创立圣域行会' });
          return;
        }
        const body = await readJsonBody(req);
        const classId: HeroClassId =
          body.classId === 'warrior' || body.classId === 'mage' || body.classId === 'summoner'
            ? body.classId
            : 'summoner';
        const result = db.createGuild(
          session.userId,
          session.username,
          String(body.heroName || session.username),
          classId,
          Number(body.level || 1),
          String(body.name || ''),
          String(body.tag || ''),
          String(body.notice || ''),
        );
        if (!result.ok) {
          sendJson(res, 400, { ok: false, error: result.error });
          return;
        }
        pushServerBroadcast(
          `勇者「${String(body.heroName || session.username).slice(0, 16)}」创立了圣域行会「[${result.guild.tag}] ${result.guild.name}」，广纳天下英雄！`,
        );
        const { myGuild, guilds } = db.getGuilds(session.userId);
        sendJson(res, 201, { ok: true, guild: result.guild, myGuild, guilds });
        return;
      }

      if (pathname === '/api/guilds/join' && method === 'POST') {
        const session = db.resolveSession(getBearerToken(req));
        if (!session) {
          sendJson(res, 401, { ok: false, error: '请先登录云端账号后再加入行会' });
          return;
        }
        const body = await readJsonBody(req);
        const classId: HeroClassId =
          body.classId === 'warrior' || body.classId === 'mage' || body.classId === 'summoner'
            ? body.classId
            : 'summoner';
        const result = db.joinGuild(
          session.userId,
          session.username,
          String(body.heroName || session.username),
          classId,
          Number(body.level || 1),
          String(body.guildId || ''),
        );
        if (!result.ok) {
          sendJson(res, 400, { ok: false, error: result.error });
          return;
        }
        const { myGuild, guilds } = db.getGuilds(session.userId);
        sendJson(res, 200, { ok: true, guild: result.guild, myGuild, guilds });
        return;
      }

      if (pathname === '/api/guilds/leave' && method === 'POST') {
        const session = db.resolveSession(getBearerToken(req));
        if (!session) {
          sendJson(res, 401, { ok: false, error: '请先登录云端账号' });
          return;
        }
        const result = db.leaveGuild(session.userId);
        if (!result.ok) {
          sendJson(res, 400, { ok: false, error: result.error });
          return;
        }
        const { myGuild, guilds } = db.getGuilds(session.userId);
        sendJson(res, 200, {
          ok: true,
          guildName: result.guildName,
          disbanded: result.disbanded,
          myGuild,
          guilds,
        });
        return;
      }

      if (pathname === '/api/guilds/donate' && method === 'POST') {
        const session = db.resolveSession(getBearerToken(req));
        if (!session) {
          sendJson(res, 401, { ok: false, error: '请先登录云端账号后再行会捐献' });
          return;
        }
        const body = await readJsonBody(req);
        const classId: HeroClassId =
          body.classId === 'warrior' || body.classId === 'mage' || body.classId === 'summoner'
            ? body.classId
            : 'summoner';
        const result = db.donateGuild(
          session.userId,
          String(body.heroName || session.username),
          classId,
          Number(body.level || 1),
          100,
        );
        if (!result.ok) {
          sendJson(res, 400, { ok: false, error: result.error });
          return;
        }
        if (result.leveledUp) {
          pushServerBroadcast(
            `圣域行会「[${result.guild.tag}] ${result.guild.name}」在全员捐献下晋升至 Lv.${result.guild.level}，战旗属性进一步飙升！`,
          );
        }
        const { myGuild, guilds } = db.getGuilds(session.userId);
        sendJson(res, 200, {
          ok: true,
          guild: result.guild,
          leveledUp: result.leveledUp,
          myGuild,
          guilds,
        });
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { ok: false, error: '接口不存在' });
        return;
      }

      // Serve built frontend bundle when running production full-stack server
      if (method === 'GET' && serveStaticFile(res, distDir, pathname)) {
        return;
      }

      sendJson(res, 404, { ok: false, error: '资源未找到' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SERVER_ERROR';
      if (msg === 'PAYLOAD_TOO_LARGE') {
        sendJson(res, 413, { ok: false, error: '请求体过大' });
        return;
      }
      if (msg === 'INVALID_JSON') {
        sendJson(res, 400, { ok: false, error: '请求 JSON 格式错误' });
        return;
      }
      sendJson(res, 500, { ok: false, error: '服务器内部错误' });
    }
  });

  return { server, db };
}
