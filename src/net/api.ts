import type {
  CloudSaveSummary,
  LeaderboardEntry,
  LeaderboardInspectProfile,
  SavePayload,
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
    const res = await globalThis.fetch(url, {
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
