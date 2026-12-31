import type {
  CloudSaveSummary,
  EquipmentItem,
  GemKind,
  GuildInfo,
  HeroClassId,
  ItemRarity,
  LeaderboardEntry,
  LeaderboardInspectProfile,
  MarketListing,
  OnlineHeroPresence,
  SavePayload,
  TitleId,
  WingTier,
  WorldBossState,
  WorldChatMessage,
  ZoneId,
} from '../shared/types.ts';

const TOKEN_STORAGE_KEY = 'shadow_realm_auth_token_v1';

export interface CloudSaveEnvelope {
  payload: SavePayload;
  summary: CloudSaveSummary;
  updatedAt: number;
}

export interface AuthResponse {
  ok: boolean;
  error?: string;
  token?: string;
  user?: { id: string; username: string };
  save?: CloudSaveEnvelope | null;
}

export function getStoredAuthToken(): string | null {
  try {
    return globalThis.localStorage?.getItem(TOKEN_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

export function setStoredAuthToken(token: string | null): void {
  try {
    if (!globalThis.localStorage) return;
    if (token) {
      globalThis.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      globalThis.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function resolveApiUrl(url: string): string {
  // Resolve leading /api/... relative to current base path so sub-path deploys
  // (e.g. https://game.pidanzz.com/shadow-realm/) call /shadow-realm/api/... cleanly.
  if (typeof window !== 'undefined' && url.startsWith('/api/')) {
    return `.${url}`;
  }
  return url;
}

async function apiFetch<T>(
  url: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<{ ok: boolean; status: number; data: T | null; networkError?: boolean }> {
  if (typeof globalThis.fetch !== 'function') {
    return { ok: false, status: 0, data: null, networkError: true };
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const token = options.token !== undefined ? options.token : getStoredAuthToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  try {
    const res = await globalThis.fetch(resolveApiUrl(url), {
      ...options,
      headers: {
        ...headers,
        ...(options.headers as Record<string, string> | undefined),
      },
    });
    const text = await res.text();
    let parsed: T | null = null;
    try {
      parsed = text ? (JSON.parse(text) as T) : null;
    } catch {
      parsed = null;
    }
    return { ok: res.ok, status: res.status, data: parsed };
  } catch {
    return { ok: false, status: 0, data: null, networkError: true };
  }
}

export async function apiRegister(username: string, password: string): Promise<AuthResponse> {
  const res = await apiFetch<AuthResponse>('/api/auth/register', {
    method: 'POST',
    token: null,
    body: JSON.stringify({ username, password }),
  });
  if (res.networkError) {
    return { ok: false, error: '无法连接云端服务器，请先启动后端服务（pnpm start 或 pnpm dev:server）' };
  }
  if (!res.ok || !res.data?.ok || !res.data.token) {
    return { ok: false, error: res.data?.error || '注册失败，请稍后重试' };
  }
  setStoredAuthToken(res.data.token);
  return res.data;
}

export async function apiLogin(username: string, password: string): Promise<AuthResponse> {
  const res = await apiFetch<AuthResponse>('/api/auth/login', {
    method: 'POST',
    token: null,
    body: JSON.stringify({ username, password }),
  });
  if (res.networkError) {
    return { ok: false, error: '无法连接云端服务器，请先启动后端服务（pnpm start 或 pnpm dev:server）' };
  }
  if (!res.ok || !res.data?.ok || !res.data.token) {
    return { ok: false, error: res.data?.error || '账号或密码错误' };
  }
  setStoredAuthToken(res.data.token);
  return res.data;
}

export async function apiFetchMe(): Promise<{
  reachable: boolean;
  authenticated: boolean;
  user?: { id: string; username: string };
  save?: CloudSaveEnvelope | null;
}> {
  const token = getStoredAuthToken();
  if (!token) {
    // Lightweight health ping so UI knows whether backend server is online
    const health = await apiFetch<{ ok: boolean }>('/api/health', { method: 'GET', token: null });
    return { reachable: Boolean(!health.networkError && health.ok), authenticated: false };
  }
  const res = await apiFetch<AuthResponse>('/api/auth/me', { method: 'GET', token });
  if (res.networkError) {
    return { reachable: false, authenticated: false };
  }
  if (!res.ok || !res.data?.ok || !res.data.user) {
    setStoredAuthToken(null);
    return { reachable: true, authenticated: false };
  }
  return {
    reachable: true,
    authenticated: true,
    user: res.data.user,
    save: res.data.save ?? null,
  };
}

export async function apiLogout(): Promise<void> {
  const token = getStoredAuthToken();
  setStoredAuthToken(null);
  if (token) {
    await apiFetch('/api/auth/logout', { method: 'POST', token });
  }
}

export async function apiPushSave(
  payload: SavePayload,
  powerScore: number,
  keepalive = false,
): Promise<{ ok: boolean; updatedAt?: number; summary?: CloudSaveSummary }> {
  const token = getStoredAuthToken();
  if (!token) return { ok: false };
  const res = await apiFetch<{ ok: boolean; updatedAt?: number; summary?: CloudSaveSummary }>('/api/save', {
    method: 'PUT',
    token,
    keepalive,
    body: JSON.stringify({ payload, powerScore }),
  });
  if (!res.ok || !res.data?.ok) return { ok: false };
  return res.data;
}

export async function apiDeleteCloudSave(): Promise<boolean> {
  const token = getStoredAuthToken();
  if (!token) return false;
  const res = await apiFetch<{ ok: boolean }>('/api/save', { method: 'DELETE', token });
  return Boolean(res.ok && res.data?.ok);
}

export async function apiFetchLeaderboard(): Promise<LeaderboardEntry[]> {
  const res = await apiFetch<{ ok: boolean; entries?: LeaderboardEntry[] }>('/api/leaderboard', {
    method: 'GET',
    token: null,
  });
  if (!res.ok || !res.data?.ok || !Array.isArray(res.data.entries)) {
    return [];
  }
  return res.data.entries;
}

export async function apiInspectLeaderboardHero(
  username: string,
): Promise<LeaderboardInspectProfile | null> {
  const res = await apiFetch<{ ok: boolean; profile?: LeaderboardInspectProfile }>(
    `/api/leaderboard/${encodeURIComponent(username)}/inspect`,
    { method: 'GET', token: null },
  );
  if (!res.ok || !res.data?.ok || !res.data.profile) {
    return null;
  }
  return res.data.profile;
}

export async function apiFetchMarket(): Promise<{ listings: MarketListing[]; pendingGold: number }> {
  const res = await apiFetch<{ ok: boolean; listings?: MarketListing[]; pendingGold?: number }>(
    '/api/market',
    { method: 'GET' },
  );
  if (!res.ok || !res.data?.ok) {
    return { listings: [], pendingGold: 0 };
  }
  return {
    listings: Array.isArray(res.data.listings) ? res.data.listings : [],
    pendingGold: typeof res.data.pendingGold === 'number' ? res.data.pendingGold : 0,
  };
}

export async function apiCreateMarketListing(
  item: EquipmentItem,
  price: number,
  heroName: string,
): Promise<{ ok: boolean; listing?: MarketListing; error?: string }> {
  const res = await apiFetch<{ ok: boolean; listing?: MarketListing; error?: string }>(
    '/api/market/list',
    {
      method: 'POST',
      body: JSON.stringify({ item, price, heroName }),
    },
  );
  if (res.networkError) {
    return { ok: false, error: '未连接云端后端服务器，无法使用全服拍卖行' };
  }
  if (!res.ok || !res.data?.ok || !res.data.listing) {
    return { ok: false, error: res.data?.error || '上架失败，请稍后重试' };
  }
  return { ok: true, listing: res.data.listing };
}

export async function apiBuyMarketListing(
  listingId: string,
): Promise<{ ok: boolean; listing?: MarketListing; error?: string }> {
  const res = await apiFetch<{ ok: boolean; listing?: MarketListing; error?: string }>(
    '/api/market/buy',
    {
      method: 'POST',
      body: JSON.stringify({ listingId }),
    },
  );
  if (res.networkError) {
    return { ok: false, error: '未连接云端后端服务器' };
  }
  if (!res.ok || !res.data?.ok || !res.data.listing) {
    return { ok: false, error: res.data?.error || '购买失败，可能已被抢购' };
  }
  return { ok: true, listing: res.data.listing };
}

export async function apiCancelMarketListing(
  listingId: string,
): Promise<{ ok: boolean; listing?: MarketListing; error?: string }> {
  const res = await apiFetch<{ ok: boolean; listing?: MarketListing; error?: string }>(
    '/api/market/cancel',
    {
      method: 'POST',
      body: JSON.stringify({ listingId }),
    },
  );
  if (res.networkError) {
    return { ok: false, error: '未连接云端后端服务器' };
  }
  if (!res.ok || !res.data?.ok || !res.data.listing) {
    return { ok: false, error: res.data?.error || '下架失败' };
  }
  return { ok: true, listing: res.data.listing };
}

export async function apiClaimMarketGold(): Promise<{ ok: boolean; amount: number; error?: string }> {
  const res = await apiFetch<{ ok: boolean; amount?: number; error?: string }>(
    '/api/market/claim-gold',
    { method: 'POST' },
  );
  if (res.networkError || !res.ok || !res.data?.ok) {
    return { ok: false, amount: 0, error: res.data?.error || '领取收益失败' };
  }
  return { ok: true, amount: res.data.amount ?? 0 };
}

export async function apiWorldHeartbeat(payload: {
  sessionId: string;
  heroName: string;
  classId: HeroClassId;
  level: number;
  wingTier: WingTier;
  activeTitle: TitleId | null;
  zone: ZoneId;
  x: number;
  y: number;
  facing: number;
}): Promise<{ ok: boolean; onlineCount: number; players: OnlineHeroPresence[]; messages: WorldChatMessage[] }> {
  const res = await apiFetch<{
    ok: boolean;
    onlineCount?: number;
    players?: OnlineHeroPresence[];
    messages?: WorldChatMessage[];
  }>('/api/world/heartbeat', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok || !res.data?.ok) {
    return { ok: false, onlineCount: 0, players: [], messages: [] };
  }
  return {
    ok: true,
    onlineCount: res.data.onlineCount ?? 0,
    players: Array.isArray(res.data.players) ? res.data.players : [],
    messages: Array.isArray(res.data.messages) ? res.data.messages : [],
  };
}

export async function apiSendWorldChat(payload: {
  kind: 'chat' | 'broadcast';
  senderName: string;
  classId?: HeroClassId;
  text: string;
}): Promise<{ ok: boolean; messages?: WorldChatMessage[] }> {
  const res = await apiFetch<{ ok: boolean; messages?: WorldChatMessage[] }>('/api/world/chat', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok || !res.data?.ok) {
    return { ok: false };
  }
  return { ok: true, messages: res.data.messages };
}

export async function apiFetchWorldBoss(actorId: string): Promise<WorldBossState | null> {
  const res = await apiFetch<{ ok: boolean; boss?: WorldBossState }>(
    `/api/worldboss?actorId=${encodeURIComponent(actorId)}`,
    { method: 'GET' },
  );
  if (!res.ok || !res.data?.ok || !res.data.boss) return null;
  return res.data.boss;
}

export async function apiAttackWorldBoss(payload: {
  actorId: string;
  heroName: string;
  classId: HeroClassId;
  powerScore: number;
}): Promise<{
  ok: boolean;
  damage?: number;
  crit?: boolean;
  killingBlow?: boolean;
  boss?: WorldBossState;
  error?: string;
}> {
  const res = await apiFetch<{
    ok: boolean;
    damage?: number;
    crit?: boolean;
    killingBlow?: boolean;
    boss?: WorldBossState;
    error?: string;
  }>('/api/worldboss/attack', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.networkError) {
    return { ok: false, error: '未连接云端后端服务器，无法参与全服魔龙讨伐' };
  }
  if (!res.ok || !res.data?.ok) {
    return { ok: false, boss: res.data?.boss, error: res.data?.error || '攻击失败' };
  }
  return res.data;
}

export async function apiClaimWorldBossReward(actorId: string): Promise<{
  ok: boolean;
  reward?: {
    gold: number;
    feathers: number;
    mayaGems: number;
    gemKind: GemKind;
    rarity: ItemRarity;
    rank: number;
  };
  boss?: WorldBossState;
  error?: string;
}> {
  const res = await apiFetch<{
    ok: boolean;
    reward?: {
      gold: number;
      feathers: number;
      mayaGems: number;
      gemKind: GemKind;
      rarity: ItemRarity;
      rank: number;
    };
    boss?: WorldBossState;
    error?: string;
  }>('/api/worldboss/claim', {
    method: 'POST',
    body: JSON.stringify({ actorId }),
  });
  if (res.networkError || !res.ok || !res.data?.ok) {
    return { ok: false, boss: res.data?.boss, error: res.data?.error || '领取宝箱失败' };
  }
  return res.data;
}

export async function apiFetchGuilds(): Promise<{ ok: boolean; myGuild: GuildInfo | null; guilds: GuildInfo[] }> {
  const res = await apiFetch<{ ok: boolean; myGuild?: GuildInfo | null; guilds?: GuildInfo[] }>(
    '/api/guilds',
    { method: 'GET' },
  );
  if (!res.ok || !res.data?.ok) {
    return { ok: false, myGuild: null, guilds: [] };
  }
  return {
    ok: true,
    myGuild: res.data.myGuild ?? null,
    guilds: Array.isArray(res.data.guilds) ? res.data.guilds : [],
  };
}

export async function apiCreateGuild(payload: {
  name: string;
  tag: string;
  notice: string;
  heroName: string;
  classId: HeroClassId;
  level: number;
}): Promise<{ ok: boolean; guild?: GuildInfo; myGuild?: GuildInfo | null; guilds?: GuildInfo[]; error?: string }> {
  const res = await apiFetch<{
    ok: boolean;
    guild?: GuildInfo;
    myGuild?: GuildInfo | null;
    guilds?: GuildInfo[];
    error?: string;
  }>('/api/guilds/create', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.networkError) {
    return { ok: false, error: '未连接云端后端服务器，无法创立圣域行会' };
  }
  if (!res.ok || !res.data?.ok) {
    return { ok: false, error: res.data?.error || '创立行会失败' };
  }
  return res.data;
}

export async function apiJoinGuild(payload: {
  guildId: string;
  heroName: string;
  classId: HeroClassId;
  level: number;
}): Promise<{ ok: boolean; guild?: GuildInfo; myGuild?: GuildInfo | null; guilds?: GuildInfo[]; error?: string }> {
  const res = await apiFetch<{
    ok: boolean;
    guild?: GuildInfo;
    myGuild?: GuildInfo | null;
    guilds?: GuildInfo[];
    error?: string;
  }>('/api/guilds/join', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.networkError || !res.ok || !res.data?.ok) {
    return { ok: false, error: res.data?.error || '加入行会失败' };
  }
  return res.data;
}

export async function apiLeaveGuild(): Promise<{
  ok: boolean;
  guildName?: string;
  disbanded?: boolean;
  myGuild?: GuildInfo | null;
  guilds?: GuildInfo[];
  error?: string;
}> {
  const res = await apiFetch<{
    ok: boolean;
    guildName?: string;
    disbanded?: boolean;
    myGuild?: GuildInfo | null;
    guilds?: GuildInfo[];
    error?: string;
  }>('/api/guilds/leave', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  if (res.networkError || !res.ok || !res.data?.ok) {
    return { ok: false, error: res.data?.error || '退出行会失败' };
  }
  return res.data;
}

export async function apiDonateGuild(payload: {
  heroName: string;
  classId: HeroClassId;
  level: number;
}): Promise<{
  ok: boolean;
  guild?: GuildInfo;
  leveledUp?: boolean;
  myGuild?: GuildInfo | null;
  guilds?: GuildInfo[];
  error?: string;
}> {
  const res = await apiFetch<{
    ok: boolean;
    guild?: GuildInfo;
    leveledUp?: boolean;
    myGuild?: GuildInfo | null;
    guilds?: GuildInfo[];
    error?: string;
  }>('/api/guilds/donate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.networkError || !res.ok || !res.data?.ok) {
    return { ok: false, error: res.data?.error || '行会捐献失败' };
  }
  return res.data;
}
