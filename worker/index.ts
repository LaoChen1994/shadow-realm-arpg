import type {
  CloudSaveSummary,
  EquipmentItem,
  GemKind,
  GuildInfo,
  GuildMember,
  HeroClassId,
  ItemRarity,
  LeaderboardEntry,
  LeaderboardInspectProfile,
  MarketListing,
  OnlineHeroPresence,
  SavePayload,
  TitleId,
  WingTier,
  WorldBossDamageRank,
  WorldBossState,
  WorldChatMessage,
  ZoneId,
} from '../src/shared/types.ts';

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean }>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

interface AssetFetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface Env {
  ASSETS: AssetFetcher;
  DB: D1Database;
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const GUILD_MAX_LEVEL = 10;
const GUILD_MAX_MEMBERS = 30;
const WB_MAX_HP = 120_000;
const WB_RESPAWN_MS = 45_000;

const WORLD_BOSS_ROSTER = [
  { name: '灭世冰霜魔龙·辛达苟萨', title: '全服跨服讨伐首领', level: 30 },
  { name: '赤月毁灭泰坦·巴尔', title: '全服深渊降临首领', level: 30 },
  { name: '虚空暗影古神·克苏恩', title: '全服星界裂隙首领', level: 30 },
] as const;

// In-memory presence & world boss state (0 D1 row writes per 1.2s poll!)
const livePlayers = new Map<string, OnlineHeroPresence>();
const memChat: WorldChatMessage[] = [
  {
    id: 'msg_welcome',
    kind: 'broadcast',
    senderName: '圣域公告',
    text: '欢迎来到《暗影纪元：遗忘圣域》！所有账号云存档、排行榜、拍卖行与行会均已接入全服云端。',
    createdAt: Date.now(),
  },
];
let wbCycle = 1;
let wbHp = WB_MAX_HP;
let wbAlive = true;
let wbSlainBy: string | null = null;
let wbRespawnAt: number | null = null;
const wbParticipants = new Map<
  string,
  { actorId: string; heroName: string; classId: HeroClassId; totalDamage: number; hits: number; lastHitAt: number }
>();
const wbClaimedActors = new Set<string>();

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}

function bytesToHex(buf: Uint8Array): string {
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomHex(byteLen = 16): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(salt), iterations: 60_000, hash: 'SHA-256' },
    key,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function getBearerToken(request: Request): string | null {
  const auth = request.headers.get('authorization');
  if (!auth) return null;
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const raw = await request.text();
    if (!raw.trim()) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function resolveSession(
  db: D1Database,
  token: string | null,
): Promise<{ userId: string; username: string } | null> {
  if (!token) return null;
  const row = await db
    .prepare('SELECT user_id, username, expires_at FROM sessions WHERE token = ?1')
    .bind(token)
    .first<{ user_id: string; username: string; expires_at: number }>();
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    await db.prepare('DELETE FROM sessions WHERE token = ?1').bind(token).run();
    return null;
  }
  return { userId: row.user_id, username: row.username };
}

function normalizeSummary(payload: SavePayload, incoming?: Partial<CloudSaveSummary>): CloudSaveSummary {
  const p = payload.player;
  const rawClass = incoming?.classId ?? p.classId;
  const classId: HeroClassId =
    rawClass === 'warrior' || rawClass === 'mage' || rawClass === 'summoner' ? rawClass : 'warrior';
  return {
    heroName: String(incoming?.heroName || p.name || '暗影行者').slice(0, 16),
    classId,
    level: Math.max(1, Math.min(30, Math.round(Number(incoming?.level ?? p.level ?? 1)))),
    powerScore: Math.max(0, Math.round(Number(incoming?.powerScore ?? 0))),
    highestRiftTier: Math.max(0, Math.round(Number(incoming?.highestRiftTier ?? p.highestRiftTier ?? 0))),
    kills: Math.max(0, Math.round(Number(incoming?.kills ?? p.kills ?? 0))),
    updatedAt: Date.now(),
  };
}

function guildExpForLevel(level: number): number {
  return Math.max(1, level) * 300;
}

function buildGuildInfo(row: {
  id: string;
  name: string;
  tag: string;
  notice: string;
  level: number;
  exp: number;
  members_json: string;
  created_at: number;
}): GuildInfo {
  const members: GuildMember[] = JSON.parse(row.members_json || '[]');
  const leader = members.find((m) => m.role === 'leader') ?? members[0];
  return {
    id: row.id,
    name: row.name,
    tag: row.tag,
    notice: row.notice,
    level: row.level,
    exp: row.exp,
    expToNext: guildExpForLevel(row.level),
    leaderUsername: leader?.username ?? '未知会长',
    memberCount: members.length,
    maxMembers: GUILD_MAX_MEMBERS,
    members,
    createdAt: row.created_at,
  };
}

function checkWorldBossRespawn(): void {
  if (!wbAlive && wbRespawnAt !== null && Date.now() >= wbRespawnAt) {
    wbCycle += 1;
    wbHp = WB_MAX_HP;
    wbAlive = true;
    wbSlainBy = null;
    wbRespawnAt = null;
    wbParticipants.clear();
    wbClaimedActors.clear();
  }
}

function buildWorldBossView(actorId: string | null): WorldBossState {
  checkWorldBossRespawn();
  const tpl = WORLD_BOSS_ROSTER[(wbCycle - 1) % WORLD_BOSS_ROSTER.length];
  const sorted = Array.from(wbParticipants.values()).sort((a, b) => b.totalDamage - a.totalDamage);
  const rankings: WorldBossDamageRank[] = sorted.slice(0, 10).map((p, idx) => ({
    rank: idx + 1,
    actorId: p.actorId,
    heroName: p.heroName,
    classId: p.classId,
    totalDamage: p.totalDamage,
    hits: p.hits,
  }));
  const myIdx = actorId ? sorted.findIndex((p) => p.actorId === actorId) : -1;
  const myEntry = myIdx >= 0 ? sorted[myIdx] : null;
  const rewardClaimed = actorId ? wbClaimedActors.has(actorId) : false;
  return {
    cycle: wbCycle,
    name: tpl.name,
    title: tpl.title,
    level: tpl.level,
    hp: wbHp,
    maxHp: WB_MAX_HP,
    alive: wbAlive,
    slainBy: wbSlainBy,
    respawnAt: wbRespawnAt,
    rankings,
    myDamage: myEntry?.totalDamage ?? 0,
    myRank: myIdx >= 0 ? myIdx + 1 : null,
    canClaimReward: !wbAlive && Boolean(myEntry) && !rewardClaimed,
    rewardClaimed,
  };
}

function pushBroadcast(text: string): void {
  memChat.push({
    id: `msg_${Date.now()}_${randomHex(3)}`,
    kind: 'broadcast',
    senderName: '圣域广播',
    text,
    createdAt: Date.now(),
  });
  if (memChat.length > 40) memChat.splice(0, memChat.length - 40);
}

function pruneLivePlayers(): void {
  const cutoff = Date.now() - 18_000;
  for (const [id, p] of livePlayers.entries()) {
    if (p.updatedAt < cutoff) livePlayers.delete(id);
  }
}

async function handleApi(request: Request, env: Env, pathname: string, url: URL): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return jsonResp({ ok: true }, 200);

  const db = env.DB;

  if (pathname === '/api/health' && method === 'GET') {
    return jsonResp({ ok: true, mode: 'cloudflare-d1', now: Date.now() });
  }

  // ── AUTH ──
  if (pathname === '/api/auth/register' && method === 'POST') {
    const body = await readJson(request);
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    if (username.length < 3 || username.length > 20 || !/^[a-zA-Z0-9_\u4e00-\u9fa5]+$/.test(username)) {
      return jsonResp({ ok: false, error: '用户名需为 3~20 位中英文、数字或下划线' }, 400);
    }
    if (password.length < 6 || password.length > 64) {
      return jsonResp({ ok: false, error: '密码长度需在 6~64 位之间' }, 400);
    }
    const lower = username.toLowerCase();
    const exists = await db
      .prepare('SELECT id FROM users WHERE username_lower = ?1')
      .bind(lower)
      .first();
    if (exists) {
      return jsonResp({ ok: false, error: '该圣域账号已被注册，请换一个用户名或直接登录' }, 400);
    }
    const now = Date.now();
    const userId = `u_${randomHex(8)}`;
    const salt = randomHex(16);
    const hash = await hashPassword(password, salt);
    await db
      .prepare(
        'INSERT INTO users (id, username, username_lower, password_salt, password_hash, created_at, last_login_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)',
      )
      .bind(userId, username, lower, salt, hash, now, now)
      .run();
    const token = randomHex(24);
    await db
      .prepare('INSERT INTO sessions (token, user_id, username, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)')
      .bind(token, userId, username, now, now + SESSION_TTL_MS)
      .run();
    return jsonResp({ ok: true, token, user: { id: userId, username }, save: null }, 201);
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readJson(request);
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const user = await db
      .prepare('SELECT id, username, password_salt, password_hash FROM users WHERE username_lower = ?1')
      .bind(username.toLowerCase())
      .first<{ id: string; username: string; password_salt: string; password_hash: string }>();
    if (!user) {
      return jsonResp({ ok: false, error: '账号或密码不正确' }, 401);
    }
    const actualHash = await hashPassword(password, user.password_salt);
    if (!timingSafeHexEqual(actualHash, user.password_hash)) {
      return jsonResp({ ok: false, error: '账号或密码不正确' }, 401);
    }
    const now = Date.now();
    await db.prepare('UPDATE users SET last_login_at = ?1 WHERE id = ?2').bind(now, user.id).run();
    const token = randomHex(24);
    await db
      .prepare('INSERT INTO sessions (token, user_id, username, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)')
      .bind(token, user.id, user.username, now, now + SESSION_TTL_MS)
      .run();
    const saveRow = await db
      .prepare('SELECT payload_json, summary_json, updated_at FROM saves WHERE user_id = ?1')
      .bind(user.id)
      .first<{ payload_json: string; summary_json: string; updated_at: number }>();
    return jsonResp({
      ok: true,
      token,
      user: { id: user.id, username: user.username },
      save: saveRow
        ? {
            payload: JSON.parse(saveRow.payload_json),
            summary: JSON.parse(saveRow.summary_json),
            updatedAt: saveRow.updated_at,
          }
        : null,
    });
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const token = getBearerToken(request);
    if (token) {
      await db.prepare('DELETE FROM sessions WHERE token = ?1').bind(token).run();
    }
    return jsonResp({ ok: true });
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    const session = await resolveSession(db, getBearerToken(request));
    if (!session) {
      return jsonResp({ ok: false, error: '登录态已过期，请重新登录' }, 401);
    }
    const saveRow = await db
      .prepare('SELECT payload_json, summary_json, updated_at FROM saves WHERE user_id = ?1')
      .bind(session.userId)
      .first<{ payload_json: string; summary_json: string; updated_at: number }>();
    return jsonResp({
      ok: true,
      user: { id: session.userId, username: session.username },
      save: saveRow
        ? {
            payload: JSON.parse(saveRow.payload_json),
            summary: JSON.parse(saveRow.summary_json),
            updatedAt: saveRow.updated_at,
          }
        : null,
    });
  }

  // ── CLOUD SAVE ──
  if (pathname === '/api/save' && method === 'GET') {
    const session = await resolveSession(db, getBearerToken(request));
    if (!session) return jsonResp({ ok: false, error: '请先登录账号' }, 401);
    const saveRow = await db
      .prepare('SELECT payload_json, summary_json, updated_at FROM saves WHERE user_id = ?1')
      .bind(session.userId)
      .first<{ payload_json: string; summary_json: string; updated_at: number }>();
    return jsonResp({
      ok: true,
      save: saveRow
        ? {
            payload: JSON.parse(saveRow.payload_json),
            summary: JSON.parse(saveRow.summary_json),
            updatedAt: saveRow.updated_at,
          }
        : null,
    });
  }

  if (pathname === '/api/save' && method === 'PUT') {
    const session = await resolveSession(db, getBearerToken(request));
    if (!session) return jsonResp({ ok: false, error: '请先登录账号再同步云存档' }, 401);
    const body = await readJson(request);
    const payload = body.payload as SavePayload | undefined;
    if (!payload || payload.version !== 1 || !payload.player) {
      return jsonResp({ ok: false, error: '存档数据格式无效' }, 400);
    }
    const summary = normalizeSummary(payload, body.summary as Partial<CloudSaveSummary> | undefined);
    const now = summary.updatedAt;
    await db
      .prepare(
        `INSERT INTO saves (user_id, username, hero_name, class_id, level, power_score, highest_rift_tier, kills, payload_json, summary_json, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT(user_id) DO UPDATE SET
           username = excluded.username,
           hero_name = excluded.hero_name,
           class_id = excluded.class_id,
           level = excluded.level,
           power_score = excluded.power_score,
           highest_rift_tier = excluded.highest_rift_tier,
           kills = excluded.kills,
           payload_json = excluded.payload_json,
           summary_json = excluded.summary_json,
           updated_at = excluded.updated_at`,
      )
      .bind(
        session.userId,
        session.username,
        summary.heroName,
        summary.classId,
        summary.level,
        summary.powerScore,
        summary.highestRiftTier,
        summary.kills,
        JSON.stringify(payload),
        JSON.stringify(summary),
        now,
      )
      .run();
    return jsonResp({ ok: true, updatedAt: now, summary });
  }

  if (pathname === '/api/save' && method === 'DELETE') {
    const session = await resolveSession(db, getBearerToken(request));
    if (!session) return jsonResp({ ok: false, error: '请先登录账号' }, 401);
    await db.prepare('DELETE FROM saves WHERE user_id = ?1').bind(session.userId).run();
    return jsonResp({ ok: true });
  }

  // ── LEADERBOARD ──
  if (pathname === '/api/leaderboard' && method === 'GET') {
    const rows = await db
      .prepare(
        'SELECT username, hero_name, class_id, level, power_score, highest_rift_tier, updated_at FROM saves ORDER BY power_score DESC, updated_at DESC LIMIT 30',
      )
      .all<{
        username: string;
        hero_name: string;
        class_id: HeroClassId;
        level: number;
        power_score: number;
        highest_rift_tier: number;
        updated_at: number;
      }>();
    const entries: LeaderboardEntry[] = (rows.results ?? []).map((r, i) => ({
      rank: i + 1,
      username: r.username,
      heroName: r.hero_name,
      classId: r.class_id,
      level: r.level,
      powerScore: r.power_score,
      highestRiftTier: r.highest_rift_tier,
      updatedAt: r.updated_at,
    }));
    return jsonResp({ ok: true, entries });
  }

  const inspectMatch = pathname.match(/^\/api\/leaderboard\/([^/]+)\/inspect$/);
  if (inspectMatch && method === 'GET') {
    const targetUsername = decodeURIComponent(inspectMatch[1]);
    const row = await db
      .prepare('SELECT username, payload_json, summary_json, updated_at FROM saves WHERE LOWER(username) = LOWER(?1) LIMIT 1')
      .bind(targetUsername)
      .first<{ username: string; payload_json: string; summary_json: string; updated_at: number }>();
    if (!row) return jsonResp({ ok: false, error: '未找到该英雄的公开配装档案' }, 404);
    const payload = JSON.parse(row.payload_json) as SavePayload;
    const summary = JSON.parse(row.summary_json) as CloudSaveSummary;
    const profile: LeaderboardInspectProfile = {
      username: row.username,
      heroName: summary.heroName,
      classId: summary.classId,
      level: summary.level,
      powerScore: summary.powerScore,
      highestRiftTier: summary.highestRiftTier,
      kills: payload.player.kills ?? 0,
      bossKills: payload.player.bossKills ?? 0,
      activeTitle: payload.player.activeTitle ?? null,
      equipment: payload.player.equipment ?? {},
      skillTree: payload.player.skillTree ?? {},
      talents: payload.player.talents ?? {},
      updatedAt: row.updated_at,
    };
    return jsonResp({ ok: true, profile });
  }

  // ── AUCTION MARKET ──
  if (pathname === '/api/market' && method === 'GET') {
    const session = await resolveSession(db, getBearerToken(request));
    const rows = await db
      .prepare('SELECT * FROM market_listings ORDER BY created_at DESC LIMIT 60')
      .all<{
        id: string;
        seller_user_id: string;
        seller_username: string;
        seller_hero_name: string;
        item_json: string;
        price: number;
        created_at: number;
      }>();
    const listings: MarketListing[] = (rows.results ?? []).map((r) => ({
      id: r.id,
      sellerUserId: r.seller_user_id,
      sellerUsername: r.seller_username,
      sellerHeroName: r.seller_hero_name,
      item: JSON.parse(r.item_json),
      price: r.price,
      createdAt: r.created_at,
    }));
    let pendingGold = 0;
    if (session) {
      const box = await db
        .prepare('SELECT pending_gold FROM market_mailbox WHERE user_id = ?1')
        .bind(session.userId)
        .first<{ pending_gold: number }>();
      pendingGold = box?.pending_gold ?? 0;
    }
    return jsonResp({ ok: true, listings, pendingGold });
  }

  if (pathname === '/api/market/list' && method === 'POST') {
    const session = await resolveSession(db, getBearerToken(request));
    if (!session) return jsonResp({ ok: false, error: '请先登录圣域通行证后再上架装备' }, 401);
    const body = await readJson(request);
    const item = body.item as EquipmentItem | undefined;
    const price = Math.max(50, Math.min(9_999_999, Math.round(Number(body.price ?? 0))));
    if (!item || !item.id || !item.name || !item.slot) {
      return jsonResp({ ok: false, error: '装备数据格式无效' }, 400);
    }
    const listing: MarketListing = {
      id: `mkt_${randomHex(8)}`,
      sellerUserId: session.userId,
      sellerUsername: session.username,
      sellerHeroName: String(body.heroName || session.username).slice(0, 16),
      item,
      price,
      createdAt: Date.now(),
    };
    await db
      .prepare(
        'INSERT INTO market_listings (id, seller_user_id, seller_username, seller_hero_name, item_json, price, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)',
      )
      .bind(
        listing.id,
        listing.sellerUserId,
        listing.sellerUsername,
        listing.sellerHeroName,
        JSON.stringify(listing.item),
        listing.price,
        listing.createdAt,
      )
      .run();
    return jsonResp({ ok: true, listing }, 201);
  }

  if (pathname === '/api/market/buy' && method === 'POST') {
    const session = await resolveSession(db, getBearerToken(request));
    if (!session) return jsonResp({ ok: false, error: '请先登录圣域通行证后再购买装备' }, 401);
    const body = await readJson(request);
    const listingId = String(body.listingId || '');
    const row = await db
      .prepare('SELECT * FROM market_listings WHERE id = ?1')
      .bind(listingId)
      .first<{
        id: string;
        seller_user_id: string;
        seller_username: string;
        seller_hero_name: string;
        item_json: string;
        price: number;
        created_at: number;
      }>();
    if (!row) return jsonResp({ ok: false, error: '该商品已被其他勇者抢先拍走或下架' }, 400);
    if (row.seller_user_id === session.userId) {
      return jsonResp({ ok: false, error: '不能购买自己上架的装备，请直接点击撤回' }, 400);
    }
    await db.prepare('DELETE FROM market_listings WHERE id = ?1').bind(listingId).run();
    await db
      .prepare(
        'INSERT INTO market_mailbox (user_id, pending_gold) VALUES (?1, ?2) ON CONFLICT(user_id) DO UPDATE SET pending_gold = pending_gold + excluded.pending_gold',
      )
      .bind(row.seller_user_id, row.price)
      .run();
    const listing: MarketListing = {
      id: row.id,
      sellerUserId: row.seller_user_id,
      sellerUsername: row.seller_username,
      sellerHeroName: row.seller_hero_name,
      item: JSON.parse(row.item_json),
      price: row.price,
      createdAt: row.created_at,
    };
    return jsonResp({ ok: true, listing });
  }

  if (pathname === '/api/market/cancel' && method === 'POST') {
    const session = await resolveSession(db, getBearerToken(request));
    if (!session) return jsonResp({ ok: false, error: '请先登录圣域通行证' }, 401);
    const body = await readJson(request);
    const listingId = String(body.listingId || '');
    const row = await db
      .prepare('SELECT * FROM market_listings WHERE id = ?1 AND seller_user_id = ?2')
      .bind(listingId, session.userId)
      .first<{
        id: string;
        seller_user_id: string;
        seller_username: string;
        seller_hero_name: string;
        item_json: string;
        price: number;
        created_at: number;
      }>();
    if (!row) return jsonResp({ ok: false, error: '未找到可撤回的上架商品' }, 400);
    await db.prepare('DELETE FROM market_listings WHERE id = ?1').bind(listingId).run();
    return jsonResp({
      ok: true,
      listing: {
        id: row.id,
        sellerUserId: row.seller_user_id,
        sellerUsername: row.seller_username,
        sellerHeroName: row.seller_hero_name,
        item: JSON.parse(row.item_json),
        price: row.price,
        createdAt: row.created_at,
      },
    });
  }

  if (pathname === '/api/market/claim-gold' && method === 'POST') {
    const session = await resolveSession(db, getBearerToken(request));
    if (!session) return jsonResp({ ok: false, error: '请先登录圣域通行证' }, 401);
    const box = await db
      .prepare('SELECT pending_gold FROM market_mailbox WHERE user_id = ?1')
      .bind(session.userId)
      .first<{ pending_gold: number }>();
    const amount = box?.pending_gold ?? 0;
    if (amount > 0) {
      await db.prepare('UPDATE market_mailbox SET pending_gold = 0 WHERE user_id = ?1').bind(session.userId).run();
    }
    return jsonResp({ ok: true, amount });
  }

  // ── WORLD PRESENCE & CHAT (In-Memory Heartbeat = 0 D1 writes!) ──
  if (pathname === '/api/world/heartbeat' && method === 'POST') {
    pruneLivePlayers();
    const session = await resolveSession(db, getBearerToken(request));
    const body = await readJson(request);
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId.slice(0, 48) : '';
    if (sessionId) {
      const rawClass = body.classId;
      const classId: HeroClassId =
        rawClass === 'warrior' || rawClass === 'mage' || rawClass === 'summoner' ? rawClass : 'warrior';
      const rawZone = body.zone;
      const zone: ZoneId =
        rawZone === 'sanctuary' || rawZone === 'darkwood' || rawZone === 'bonegrave' || rawZone === 'lavacavern'
          ? rawZone
          : 'sanctuary';
      const wingTier = Math.max(0, Math.min(3, Math.floor(Number(body.wingTier ?? 0)))) as WingTier;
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
    return jsonResp({ ok: true, onlineCount: Math.max(1, players.length), players, messages: memChat });
  }

  if (pathname === '/api/world/chat' && method === 'POST') {
    const body = await readJson(request);
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 120) : '';
    if (!text) return jsonResp({ ok: false, error: '发言内容不能为空' }, 400);
    const rawClass = body.classId;
    const classId: HeroClassId | undefined =
      rawClass === 'warrior' || rawClass === 'mage' || rawClass === 'summoner' ? rawClass : undefined;
    const msg: WorldChatMessage = {
      id: `msg_${Date.now()}_${randomHex(3)}`,
      kind: body.kind === 'broadcast' ? 'broadcast' : 'chat',
      senderName: String(body.senderName || '勇者').slice(0, 16),
      classId,
      text,
      createdAt: Date.now(),
    };
    memChat.push(msg);
    if (memChat.length > 40) memChat.splice(0, memChat.length - 40);
    return jsonResp({ ok: true, message: msg, messages: memChat }, 201);
  }

  // ── WORLD BOSS ──
  if (pathname === '/api/worldboss' && method === 'GET') {
    const session = await resolveSession(db, getBearerToken(request));
    const qActor = url.searchParams.get('actorId');
    const actorId = session?.userId ?? (qActor ? qActor.slice(0, 48) : null);
    return jsonResp({ ok: true, boss: buildWorldBossView(actorId) });
  }

  if (pathname === '/api/worldboss/attack' && method === 'POST') {
    checkWorldBossRespawn();
    const session = await resolveSession(db, getBearerToken(request));
    const body = await readJson(request);
    const actorId = session?.userId ?? (typeof body.actorId === 'string' ? body.actorId.slice(0, 48) : '');
    if (!actorId) return jsonResp({ ok: false, error: '无效的勇者标识' }, 400);
    if (!wbAlive) {
      return jsonResp(
        { ok: false, error: '当前世界首领已被全服击杀！请领取讨伐宝箱并等待下一轮刷新。', boss: buildWorldBossView(actorId) },
        400,
      );
    }
    const rawClass = body.classId;
    const classId: HeroClassId =
      rawClass === 'warrior' || rawClass === 'mage' || rawClass === 'summoner' ? rawClass : 'warrior';
    const heroName = String(body.heroName || session?.username || '暗影勇者').slice(0, 16);
    const powerScore = Math.max(200, Math.min(80_000, Math.round(Number(body.powerScore ?? 800))));
    const existing = wbParticipants.get(actorId);
    const now = Date.now();
    if (existing && now - existing.lastHitAt < 400) {
      return jsonResp({ ok: false, error: '技能调息中，请稍候再发动连招！', boss: buildWorldBossView(actorId) }, 429);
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
      wbParticipants.set(actorId, { actorId, heroName, classId, totalDamage: dealt, hits: 1, lastHitAt: now });
    }
    let killingBlow = false;
    if (wbHp <= 0) {
      wbAlive = false;
      wbSlainBy = heroName;
      wbRespawnAt = now + WB_RESPAWN_MS;
      killingBlow = true;
      const tpl = WORLD_BOSS_ROSTER[(wbCycle - 1) % WORLD_BOSS_ROSTER.length];
      pushBroadcast(`【全服首领击杀】勇者「${heroName}」给予「${tpl.name}」致命一击！`);
    }
    return jsonResp({ ok: true, damage: dealt, crit: isCrit, killingBlow, boss: buildWorldBossView(actorId) });
  }

  if (pathname === '/api/worldboss/claim' && method === 'POST') {
    checkWorldBossRespawn();
    const session = await resolveSession(db, getBearerToken(request));
    const body = await readJson(request);
    const actorId = session?.userId ?? (typeof body.actorId === 'string' ? body.actorId.slice(0, 48) : '');
    if (!actorId) return jsonResp({ ok: false, error: '无效的勇者标识' }, 400);
    const view = buildWorldBossView(actorId);
    if (!view.canClaimReward) {
      return jsonResp(
        {
          ok: false,
          error: view.rewardClaimed ? '本轮全服首领宝箱已领取过了！' : '尚未满足领奖条件（需参战并等待首领被击杀）。',
          boss: view,
        },
        400,
      );
    }
    wbClaimedActors.add(actorId);
    const isTop3 = (view.myRank ?? 99) <= 3;
    const reward: { gold: number; feathers: number; mayaGems: number; gemKind: GemKind; rarity: ItemRarity; rank: number } = {
      gold: isTop3 ? 1800 : 850,
      feathers: isTop3 ? 4 : 2,
      mayaGems: isTop3 ? 2 : 1,
      gemKind: isTop3 ? 'shadow_rune' : 'ruby',
      rarity: isTop3 ? 'legendary' : 'epic',
      rank: view.myRank ?? 1,
    };
    return jsonResp({ ok: true, reward, boss: buildWorldBossView(actorId) });
  }

  // ── GUILDS ──
  const listAllGuilds = async (userId: string | null) => {
    const rows = await db
      .prepare('SELECT * FROM guilds ORDER BY level DESC, exp DESC LIMIT 30')
      .all<{
        id: string;
        name: string;
        tag: string;
        notice: string;
        level: number;
        exp: number;
        members_json: string;
        created_at: number;
      }>();
    const guilds = (rows.results ?? []).map(buildGuildInfo);
    const myGuild = userId ? guilds.find((g) => g.members.some((m) => m.userId === userId)) ?? null : null;
    return { myGuild, guilds };
  };

  if (pathname === '/api/guilds' && method === 'GET') {
    const session = await resolveSession(db, getBearerToken(request));
    const { myGuild, guilds } = await listAllGuilds(session?.userId ?? null);
    return jsonResp({ ok: true, myGuild, guilds });
  }

  if (pathname === '/api/guilds/create' && method === 'POST') {
    const session = await resolveSession(db, getBearerToken(request));
    if (!session) return jsonResp({ ok: false, error: '请先登录云端账号后再创立圣域行会' }, 401);
    const body = await readJson(request);
    const name = String(body.name || '').trim().slice(0, 14);
    const tag = String(body.tag || '').trim().toUpperCase().slice(0, 4);
    const notice = String(body.notice || '欢迎加入圣域行会，共讨深渊魔龙！').trim().slice(0, 60);
    if (name.length < 2) return jsonResp({ ok: false, error: '行会名称至少需要 2 个字符' }, 400);
    if (tag.length < 1) return jsonResp({ ok: false, error: '行会简称徽记至少需要 1 个字符' }, 400);

    const existingAll = await listAllGuilds(session.userId);
    if (existingAll.myGuild) return jsonResp({ ok: false, error: '你已加入其他行会，请先退出后再创立新行会' }, 400);

    const dup = await db
      .prepare('SELECT id FROM guilds WHERE name_lower = ?1')
      .bind(name.toLowerCase())
      .first();
    if (dup) return jsonResp({ ok: false, error: '该行会名称已被占用' }, 400);

    const classId: HeroClassId =
      body.classId === 'warrior' || body.classId === 'mage' || body.classId === 'summoner' ? body.classId : 'summoner';
    const now = Date.now();
    const id = `gld_${randomHex(6)}`;
    const members: GuildMember[] = [
      {
        userId: session.userId,
        username: session.username,
        heroName: String(body.heroName || session.username).slice(0, 16),
        classId,
        level: Math.max(1, Math.min(30, Math.round(Number(body.level ?? 1)))),
        role: 'leader',
        contribution: 100,
        joinedAt: now,
      },
    ];
    await db
      .prepare(
        'INSERT INTO guilds (id, name, name_lower, tag, notice, level, exp, members_json, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 1, 0, ?6, ?7)',
      )
      .bind(id, name, name.toLowerCase(), tag, notice, JSON.stringify(members), now)
      .run();
    const { myGuild, guilds } = await listAllGuilds(session.userId);
    return jsonResp({ ok: true, guild: myGuild, myGuild, guilds }, 201);
  }

  if (pathname === '/api/guilds/join' && method === 'POST') {
    const session = await resolveSession(db, getBearerToken(request));
    if (!session) return jsonResp({ ok: false, error: '请先登录云端账号后再加入行会' }, 401);
    const body = await readJson(request);
    const guildId = String(body.guildId || '');
    const existingAll = await listAllGuilds(session.userId);
    if (existingAll.myGuild) return jsonResp({ ok: false, error: '你已在行会中，请先退出当前行会' }, 400);
    const target = existingAll.guilds.find((g) => g.id === guildId);
    if (!target) return jsonResp({ ok: false, error: '目标行会不存在' }, 400);
    if (target.members.length >= GUILD_MAX_MEMBERS) return jsonResp({ ok: false, error: '该行会人数已满' }, 400);
    const classId: HeroClassId =
      body.classId === 'warrior' || body.classId === 'mage' || body.classId === 'summoner' ? body.classId : 'summoner';
    const nextMembers: GuildMember[] = [
      ...target.members,
      {
        userId: session.userId,
        username: session.username,
        heroName: String(body.heroName || session.username).slice(0, 16),
        classId,
        level: Math.max(1, Math.min(30, Math.round(Number(body.level ?? 1)))),
        role: 'member',
        contribution: 0,
        joinedAt: Date.now(),
      },
    ];
    await db
      .prepare('UPDATE guilds SET members_json = ?1 WHERE id = ?2')
      .bind(JSON.stringify(nextMembers), guildId)
      .run();
    const { myGuild, guilds } = await listAllGuilds(session.userId);
    return jsonResp({ ok: true, guild: myGuild, myGuild, guilds });
  }

  if (pathname === '/api/guilds/leave' && method === 'POST') {
    const session = await resolveSession(db, getBearerToken(request));
    if (!session) return jsonResp({ ok: false, error: '请先登录账号' }, 401);
    const existingAll = await listAllGuilds(session.userId);
    if (!existingAll.myGuild) return jsonResp({ ok: false, error: '你当前未加入任何行会' }, 400);
    const nextMembers = existingAll.myGuild.members.filter((m) => m.userId !== session.userId);
    if (nextMembers.length === 0) {
      await db.prepare('DELETE FROM guilds WHERE id = ?1').bind(existingAll.myGuild.id).run();
    } else {
      if (!nextMembers.some((m) => m.role === 'leader')) nextMembers[0].role = 'leader';
      await db
        .prepare('UPDATE guilds SET members_json = ?1 WHERE id = ?2')
        .bind(JSON.stringify(nextMembers), existingAll.myGuild.id)
        .run();
    }
    const { myGuild, guilds } = await listAllGuilds(session.userId);
    return jsonResp({ ok: true, myGuild, guilds });
  }

  if (pathname === '/api/guilds/donate' && method === 'POST') {
    const session = await resolveSession(db, getBearerToken(request));
    if (!session) return jsonResp({ ok: false, error: '请先登录账号' }, 401);
    const existingAll = await listAllGuilds(session.userId);
    const g = existingAll.myGuild;
    if (!g) return jsonResp({ ok: false, error: '你尚未加入行会' }, 400);
    let level = g.level;
    let exp = g.exp + 120;
    let leveledUp = false;
    while (level < GUILD_MAX_LEVEL && exp >= guildExpForLevel(level)) {
      exp -= guildExpForLevel(level);
      level += 1;
      leveledUp = true;
    }
    const nextMembers = g.members.map((m) =>
      m.userId === session.userId ? { ...m, contribution: m.contribution + 120 } : m,
    );
    await db
      .prepare('UPDATE guilds SET level = ?1, exp = ?2, members_json = ?3 WHERE id = ?4')
      .bind(level, exp, JSON.stringify(nextMembers), g.id)
      .run();
    const { myGuild, guilds } = await listAllGuilds(session.userId);
    return jsonResp({ ok: true, leveledUp, guild: myGuild, myGuild, guilds });
  }

  return jsonResp({ ok: false, error: 'API endpoint not found' }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    if (pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, pathname, url);
      } catch (err) {
        return jsonResp(
          { ok: false, error: err instanceof Error ? err.message : 'Internal server error' },
          500,
        );
      }
    }
    return env.ASSETS.fetch(request);
  },
};
