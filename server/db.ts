import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CloudSaveSummary,
  EquipmentItem,
  GuildInfo,
  GuildMember,
  HeroClassId,
  LeaderboardEntry,
  LeaderboardInspectProfile,
  MarketListing,
  SavePayload,
} from '../src/shared/types.ts';

export interface StoredUser {
  id: string;
  username: string;
  usernameLower: string;
  passwordSalt: string;
  passwordHash: string;
  createdAt: number;
  lastLoginAt: number;
}

export interface StoredSession {
  token: string;
  userId: string;
  username: string;
  createdAt: number;
  expiresAt: number;
}

export interface StoredSaveRecord {
  userId: string;
  username: string;
  payload: SavePayload;
  summary: CloudSaveSummary;
  updatedAt: number;
}

export interface StoredGuild {
  id: string;
  name: string;
  nameLower: string;
  tag: string;
  notice: string;
  level: number;
  exp: number;
  createdAt: number;
  members: GuildMember[];
}

interface DatabaseSchema {
  version: 1;
  users: StoredUser[];
  sessions: StoredSession[];
  saves: Record<string, StoredSaveRecord>;
  marketListings: MarketListing[];
  marketGoldMailbox: Record<string, number>;
  guilds: StoredGuild[];
}

const GUILD_MAX_LEVEL = 10;
const GUILD_MAX_MEMBERS = 30;

function guildExpForLevel(level: number): number {
  return Math.max(1, level) * 300;
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashPassword(password, salt), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export class GameDatabase {
  private readonly dbFile: string;
  private data: DatabaseSchema;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.dbFile = path.join(dataDir, 'shadow-realm-db.json');
    this.data = this.loadFromDisk();
    this.pruneExpiredSessions();
  }

  private loadFromDisk(): DatabaseSchema {
    try {
      if (fs.existsSync(this.dbFile)) {
        const raw = fs.readFileSync(this.dbFile, 'utf8');
        const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
        if (parsed.version === 1 && Array.isArray(parsed.users) && Array.isArray(parsed.sessions) && parsed.saves) {
          return {
            version: 1,
            users: parsed.users,
            sessions: parsed.sessions,
            saves: parsed.saves,
            marketListings: Array.isArray(parsed.marketListings) ? parsed.marketListings : [],
            marketGoldMailbox:
              parsed.marketGoldMailbox && typeof parsed.marketGoldMailbox === 'object'
                ? parsed.marketGoldMailbox
                : {},
            guilds: Array.isArray(parsed.guilds) ? parsed.guilds : [],
          };
        }
      }
    } catch {
      // Fall back to empty database if corrupted
    }
    return {
      version: 1,
      users: [],
      sessions: [],
      saves: {},
      marketListings: [],
      marketGoldMailbox: {},
      guilds: [],
    };
  }

  private flushToDisk(): void {
    const tmp = `${this.dbFile}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.dbFile);
  }

  private pruneExpiredSessions(): void {
    const now = Date.now();
    const before = this.data.sessions.length;
    this.data.sessions = this.data.sessions.filter((s) => s.expiresAt > now);
    if (this.data.sessions.length !== before) {
      this.flushToDisk();
    }
  }

  public getUsersCount(): number {
    return this.data.users.length;
  }

  public registerUser(usernameRaw: string, password: string): { ok: true; user: { id: string; username: string }; token: string } | { ok: false; error: string } {
    const username = usernameRaw.trim();
    if (username.length < 3 || username.length > 16) {
      return { ok: false, error: '账号长度需在 3～16 个字符之间' };
    }
    if (!/^[\u4e00-\u9fa5a-zA-Z0-9_-]+$/.test(username)) {
      return { ok: false, error: '账号仅支持中文、字母、数字、下划线或短横线' };
    }
    if (password.length < 6 || password.length > 64) {
      return { ok: false, error: '密码长度需在 6～64 个字符之间' };
    }

    const lower = username.toLowerCase();
    if (this.data.users.some((u) => u.usernameLower === lower)) {
      return { ok: false, error: '该账号已被注册，请更换账号名或直接登录' };
    }

    const now = Date.now();
    const salt = crypto.randomBytes(16).toString('hex');
    const user: StoredUser = {
      id: `usr_${crypto.randomBytes(8).toString('hex')}`,
      username,
      usernameLower: lower,
      passwordSalt: salt,
      passwordHash: hashPassword(password, salt),
      createdAt: now,
      lastLoginAt: now,
    };

    const token = crypto.randomBytes(32).toString('hex');
    this.data.users.push(user);
    this.data.sessions.push({
      token,
      userId: user.id,
      username: user.username,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    });
    this.flushToDisk();

    return { ok: true, user: { id: user.id, username: user.username }, token };
  }

  public loginUser(usernameRaw: string, password: string): { ok: true; user: { id: string; username: string }; token: string; save: StoredSaveRecord | null } | { ok: false; error: string } {
    const lower = usernameRaw.trim().toLowerCase();
    const user = this.data.users.find((u) => u.usernameLower === lower);
    if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      return { ok: false, error: '账号或密码错误，请检查后重试' };
    }

    const now = Date.now();
    user.lastLoginAt = now;
    const token = crypto.randomBytes(32).toString('hex');
    this.data.sessions.push({
      token,
      userId: user.id,
      username: user.username,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    });
    // Keep at most 5 active sessions per user
    const userSessions = this.data.sessions.filter((s) => s.userId === user.id);
    if (userSessions.length > 5) {
      const oldest = new Set(userSessions.slice(0, userSessions.length - 5).map((s) => s.token));
      this.data.sessions = this.data.sessions.filter((s) => !oldest.has(s.token));
    }
    this.flushToDisk();

    return {
      ok: true,
      user: { id: user.id, username: user.username },
      token,
      save: this.data.saves[user.id] ?? null,
    };
  }

  public resolveSession(token: string | null): { userId: string; username: string } | null {
    if (!token) return null;
    const now = Date.now();
    const sess = this.data.sessions.find((s) => s.token === token && s.expiresAt > now);
    if (!sess) return null;
    return { userId: sess.userId, username: sess.username };
  }

  public logoutSession(token: string | null): void {
    if (!token) return;
    const before = this.data.sessions.length;
    this.data.sessions = this.data.sessions.filter((s) => s.token !== token);
    if (this.data.sessions.length !== before) {
      this.flushToDisk();
    }
  }

  public getSave(userId: string): StoredSaveRecord | null {
    return this.data.saves[userId] ?? null;
  }

  public putSave(
    userId: string,
    username: string,
    payload: SavePayload,
    powerScore: number,
  ): StoredSaveRecord {
    const now = Date.now();
    // Pick the strongest hero across the account's multi-character roster for leaderboard display
    let bestPlayer = payload.player;
    let bestPower = Math.max(0, Math.round(powerScore || 0));
    if (payload.roster && typeof payload.roster === 'object') {
      for (const slot of Object.values(payload.roster)) {
        if (!slot?.payload?.player) continue;
        const slotRift = slot.payload.player.highestRiftTier || 0;
        const bestRift = bestPlayer.highestRiftTier || 0;
        const slotPower = Math.max(0, Math.round(slot.powerScore || 0));
        if (
          slotRift > bestRift ||
          (slotRift === bestRift && slotPower > bestPower) ||
          (slotRift === bestRift && slotPower === bestPower && (slot.payload.player.level || 1) > (bestPlayer.level || 1))
        ) {
          bestPlayer = slot.payload.player;
          bestPower = slotPower;
        }
      }
    }

    const validClass: HeroClassId =
      bestPlayer.classId === 'warrior' ||
      bestPlayer.classId === 'mage' ||
      bestPlayer.classId === 'summoner'
        ? bestPlayer.classId
        : 'summoner';

    const summary: CloudSaveSummary = {
      heroName: String(bestPlayer.name || username).slice(0, 16),
      classId: validClass,
      level: Math.max(1, Math.min(30, Math.round(bestPlayer.level || 1))),
      powerScore: bestPower,
      highestRiftTier: Math.max(0, Math.round(bestPlayer.highestRiftTier || 0)),
      kills: Math.max(0, Math.round(bestPlayer.kills || 0)),
      updatedAt: now,
    };

    const record: StoredSaveRecord = {
      userId,
      username,
      payload,
      summary,
      updatedAt: now,
    };
    this.data.saves[userId] = record;
    this.flushToDisk();
    return record;
  }

  public getInspectProfile(usernameRaw: string): LeaderboardInspectProfile | null {
    const lower = usernameRaw.trim().toLowerCase();
    const rec = Object.values(this.data.saves).find(
      (s) => s.username.toLowerCase() === lower,
    );
    if (!rec) return null;

    // Inspect the account's strongest hero matching the leaderboard entry
    let bestPlayer = rec.payload.player;
    let bestPower = rec.summary.powerScore;
    if (rec.payload.roster && typeof rec.payload.roster === 'object') {
      for (const slot of Object.values(rec.payload.roster)) {
        if (!slot?.payload?.player) continue;
        const sp = slot.payload.player;
        const slotPower = Math.max(0, Math.round(slot.powerScore || 0));
        if (
          sp.name === rec.summary.heroName &&
          sp.classId === rec.summary.classId &&
          slotPower === rec.summary.powerScore
        ) {
          bestPlayer = sp;
          bestPower = slotPower;
          break;
        }
      }
    }

    const validClass: HeroClassId =
      bestPlayer.classId === 'warrior' ||
      bestPlayer.classId === 'mage' ||
      bestPlayer.classId === 'summoner'
        ? bestPlayer.classId
        : 'summoner';

    return {
      username: rec.username,
      heroName: String(bestPlayer.name || rec.username).slice(0, 16),
      classId: validClass,
      level: Math.max(1, Math.round(bestPlayer.level || 1)),
      powerScore: bestPower,
      highestRiftTier: Math.max(0, Math.round(bestPlayer.highestRiftTier || 0)),
      kills: Math.max(0, Math.round(bestPlayer.kills || 0)),
      bossKills: Math.max(0, Math.round(bestPlayer.bossKills || 0)),
      activeTitle: bestPlayer.activeTitle ?? null,
      equipment: bestPlayer.equipment ?? {},
      skillTree: bestPlayer.skillTree ?? {},
      talents: bestPlayer.talents ?? {},
      updatedAt: rec.updatedAt,
    };
  }

  public deleteSave(userId: string): void {
    if (this.data.saves[userId]) {
      delete this.data.saves[userId];
      this.flushToDisk();
    }
  }

  public getLeaderboard(limit = 20): LeaderboardEntry[] {
    const records = Object.values(this.data.saves);
    records.sort((a, b) => {
      if (b.summary.highestRiftTier !== a.summary.highestRiftTier) {
        return b.summary.highestRiftTier - a.summary.highestRiftTier;
      }
      if (b.summary.powerScore !== a.summary.powerScore) {
        return b.summary.powerScore - a.summary.powerScore;
      }
      return b.summary.level - a.summary.level;
    });

    return records.slice(0, limit).map((rec, idx) => ({
      rank: idx + 1,
      username: rec.username,
      heroName: rec.summary.heroName,
      classId: rec.summary.classId,
      level: rec.summary.level,
      powerScore: rec.summary.powerScore,
      highestRiftTier: rec.summary.highestRiftTier,
      updatedAt: rec.updatedAt,
    }));
  }

  public getMarket(userId: string | null): { listings: MarketListing[]; pendingGold: number } {
    const listings = [...this.data.marketListings].sort((a, b) => b.createdAt - a.createdAt);
    const pendingGold = userId ? Math.max(0, Math.round(this.data.marketGoldMailbox[userId] ?? 0)) : 0;
    return { listings, pendingGold };
  }

  public createMarketListing(
    userId: string,
    username: string,
    heroName: string,
    item: EquipmentItem,
    priceRaw: number,
  ): { ok: true; listing: MarketListing } | { ok: false; error: string } {
    const price = Math.round(priceRaw);
    if (!Number.isFinite(price) || price < 50 || price > 999999) {
      return { ok: false, error: '一口价需在 50 ～ 999,999 金币之间' };
    }
    const ownCount = this.data.marketListings.filter((l) => l.sellerUserId === userId).length;
    if (ownCount >= 8) {
      return { ok: false, error: '每个账号最多同时寄售 8 件装备' };
    }
    const cleanItem: EquipmentItem = { ...item, locked: false };
    const listing: MarketListing = {
      id: `mkt_${crypto.randomBytes(6).toString('hex')}`,
      sellerUserId: userId,
      sellerUsername: username,
      sellerHeroName: String(heroName || username).slice(0, 16),
      item: cleanItem,
      price,
      createdAt: Date.now(),
    };
    this.data.marketListings.unshift(listing);
    this.flushToDisk();
    return { ok: true, listing };
  }

  public buyMarketListing(
    buyerUserId: string,
    listingId: string,
  ): { ok: true; listing: MarketListing } | { ok: false; error: string } {
    const idx = this.data.marketListings.findIndex((l) => l.id === listingId);
    if (idx === -1) {
      return { ok: false, error: '该装备已被其他勇者抢购或已下架' };
    }
    const listing = this.data.marketListings[idx];
    if (listing.sellerUserId === buyerUserId) {
      return { ok: false, error: '不能购买自己上架的装备，请使用「下架取回」' };
    }
    this.data.marketListings.splice(idx, 1);
    const prev = this.data.marketGoldMailbox[listing.sellerUserId] ?? 0;
    this.data.marketGoldMailbox[listing.sellerUserId] = prev + listing.price;
    this.flushToDisk();
    return { ok: true, listing };
  }

  public cancelMarketListing(
    sellerUserId: string,
    listingId: string,
  ): { ok: true; listing: MarketListing } | { ok: false; error: string } {
    const idx = this.data.marketListings.findIndex((l) => l.id === listingId);
    if (idx === -1) {
      return { ok: false, error: '未找到该寄售商品，可能已被其他玩家购走' };
    }
    const listing = this.data.marketListings[idx];
    if (listing.sellerUserId !== sellerUserId) {
      return { ok: false, error: '无权下架他人寄售的装备' };
    }
    this.data.marketListings.splice(idx, 1);
    this.flushToDisk();
    return { ok: true, listing };
  }

  public claimMarketGold(userId: string): number {
    const amount = Math.max(0, Math.round(this.data.marketGoldMailbox[userId] ?? 0));
    if (amount > 0) {
      delete this.data.marketGoldMailbox[userId];
      this.flushToDisk();
    }
    return amount;
  }

  private toGuildInfo(g: StoredGuild): GuildInfo {
    const sortedMembers = [...g.members].sort((a, b) => {
      if (a.role !== b.role) return a.role === 'leader' ? -1 : 1;
      return b.contribution - a.contribution || a.joinedAt - b.joinedAt;
    });
    const leader = sortedMembers.find((m) => m.role === 'leader') ?? sortedMembers[0];
    return {
      id: g.id,
      name: g.name,
      tag: g.tag,
      notice: g.notice,
      level: g.level,
      exp: g.exp,
      expToNext: guildExpForLevel(g.level),
      leaderUsername: leader?.username ?? '未知',
      memberCount: sortedMembers.length,
      maxMembers: GUILD_MAX_MEMBERS,
      members: sortedMembers,
      createdAt: g.createdAt,
    };
  }

  public getGuilds(userId: string | null): { myGuild: GuildInfo | null; guilds: GuildInfo[] } {
    const sorted = [...this.data.guilds].sort((a, b) => {
      if (b.level !== a.level) return b.level - a.level;
      if (b.exp !== a.exp) return b.exp - a.exp;
      return b.members.length - a.members.length;
    });
    const infos = sorted.map((g) => this.toGuildInfo(g));
    const myGuild = userId
      ? infos.find((g) => g.members.some((m) => m.userId === userId)) ?? null
      : null;
    return { myGuild, guilds: infos };
  }

  public createGuild(
    userId: string,
    username: string,
    heroName: string,
    classId: HeroClassId,
    heroLevel: number,
    nameRaw: string,
    tagRaw: string,
    noticeRaw: string,
  ): { ok: true; guild: GuildInfo } | { ok: false; error: string } {
    if (this.data.guilds.some((g) => g.members.some((m) => m.userId === userId))) {
      return { ok: false, error: '你已加入其他圣域战盟，请先退出后再创立新战盟' };
    }
    const name = nameRaw.trim().slice(0, 12);
    if (name.length < 2) {
      return { ok: false, error: '行会名称长度需在 2～12 个字符之间' };
    }
    const tag = tagRaw.trim().slice(0, 4);
    if (tag.length < 1) {
      return { ok: false, error: '行会徽章简称需在 1～4 个字符之间' };
    }
    const nameLower = name.toLowerCase();
    if (this.data.guilds.some((g) => g.nameLower === nameLower)) {
      return { ok: false, error: '该行会名称已被其他战盟抢注，请更换名称' };
    }
    const notice = (noticeRaw.trim() || '欢迎圣域勇者加入，共讨赤月魔龙！').slice(0, 80);
    const now = Date.now();
    const guild: StoredGuild = {
      id: `gld_${crypto.randomBytes(6).toString('hex')}`,
      name,
      nameLower,
      tag,
      notice,
      level: 1,
      exp: 0,
      createdAt: now,
      members: [
        {
          userId,
          username,
          heroName: String(heroName || username).slice(0, 16),
          classId,
          level: Math.max(1, Math.min(30, Math.round(heroLevel || 1))),
          role: 'leader',
          contribution: 0,
          joinedAt: now,
        },
      ],
    };
    this.data.guilds.push(guild);
    this.flushToDisk();
    return { ok: true, guild: this.toGuildInfo(guild) };
  }

  public joinGuild(
    userId: string,
    username: string,
    heroName: string,
    classId: HeroClassId,
    heroLevel: number,
    guildId: string,
  ): { ok: true; guild: GuildInfo } | { ok: false; error: string } {
    if (this.data.guilds.some((g) => g.members.some((m) => m.userId === userId))) {
      return { ok: false, error: '你已身处圣域战盟中，无法重复加入' };
    }
    const guild = this.data.guilds.find((g) => g.id === guildId);
    if (!guild) {
      return { ok: false, error: '目标战盟不存在或已解散' };
    }
    if (guild.members.length >= GUILD_MAX_MEMBERS) {
      return { ok: false, error: '该战盟成员已满员（30/30）' };
    }
    guild.members.push({
      userId,
      username,
      heroName: String(heroName || username).slice(0, 16),
      classId,
      level: Math.max(1, Math.min(30, Math.round(heroLevel || 1))),
      role: 'member',
      contribution: 0,
      joinedAt: Date.now(),
    });
    this.flushToDisk();
    return { ok: true, guild: this.toGuildInfo(guild) };
  }

  public leaveGuild(userId: string): { ok: true; guildName: string; disbanded: boolean } | { ok: false; error: string } {
    const gIdx = this.data.guilds.findIndex((g) => g.members.some((m) => m.userId === userId));
    if (gIdx === -1) {
      return { ok: false, error: '你尚未加入任何行会' };
    }
    const guild = this.data.guilds[gIdx];
    const mIdx = guild.members.findIndex((m) => m.userId === userId);
    const wasLeader = guild.members[mIdx]?.role === 'leader';
    guild.members.splice(mIdx, 1);

    let disbanded = false;
    if (guild.members.length === 0) {
      this.data.guilds.splice(gIdx, 1);
      disbanded = true;
    } else if (wasLeader) {
      const successor = [...guild.members].sort(
        (a, b) => b.contribution - a.contribution || a.joinedAt - b.joinedAt,
      )[0];
      if (successor) successor.role = 'leader';
    }
    this.flushToDisk();
    return { ok: true, guildName: guild.name, disbanded };
  }

  public donateGuild(
    userId: string,
    heroName: string,
    classId: HeroClassId,
    heroLevel: number,
    expGain = 100,
  ): { ok: true; guild: GuildInfo; leveledUp: boolean } | { ok: false; error: string } {
    const guild = this.data.guilds.find((g) => g.members.some((m) => m.userId === userId));
    if (!guild) {
      return { ok: false, error: '你尚未加入任何行会，无法捐献' };
    }
    const member = guild.members.find((m) => m.userId === userId);
    if (!member) {
      return { ok: false, error: '行会成员记录异常' };
    }
    member.heroName = String(heroName || member.username).slice(0, 16);
    member.classId = classId;
    member.level = Math.max(1, Math.min(30, Math.round(heroLevel || member.level)));
    member.contribution += expGain;

    let leveledUp = false;
    if (guild.level < GUILD_MAX_LEVEL) {
      guild.exp += expGain;
      while (guild.level < GUILD_MAX_LEVEL && guild.exp >= guildExpForLevel(guild.level)) {
        guild.exp -= guildExpForLevel(guild.level);
        guild.level += 1;
        leveledUp = true;
      }
      if (guild.level >= GUILD_MAX_LEVEL) {
        guild.exp = 0;
      }
    }
    this.flushToDisk();
    return { ok: true, guild: this.toGuildInfo(guild), leveledUp };
  }
}
