import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createGameServer } from '../server/app.ts';
import { GameEngine } from '../src/core/engine.ts';

interface StartedTestServer {
  baseUrl: string;
  dataDir: string;
  close: () => Promise<void>;
}

const activeServers: StartedTestServer[] = [];

async function startTestServer(
  existingDataDir?: string,
  extra?: { worldBossMaxHp?: number },
): Promise<StartedTestServer> {
  const dataDir =
    existingDataDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-realm-server-test-'));
  const { server } = createGameServer({ dataDir, worldBossMaxHp: extra?.worldBossMaxHp });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const entry: StartedTestServer = {
    baseUrl,
    dataDir,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
  activeServers.push(entry);
  return entry;
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const s = activeServers.pop();
    if (s) {
      await s.close().catch(() => {});
    }
  }
});

function buildSampleSave(heroName: string, classId: 'warrior' | 'mage' | 'summoner', level: number, highestRiftTier = 0) {
  const engine = new GameEngine();
  engine.startNewGame(classId, heroName);
  const st = engine.getState();
  st.player.level = level;
  st.player.gold = 1234 + level * 100;
  st.player.highestRiftTier = highestRiftTier;
  const {
    stats: _s,
    hitFlash: _hf,
    attackAnim: _aa,
    whirlwindTimer: _ww,
    invulnTimer: _inv,
    vx: _vx,
    vy: _vy,
    ...persistedPlayer
  } = st.player;
  return {
    version: 1 as const,
    savedAt: Date.now(),
    player: persistedPlayer,
    quests: st.quests,
    story: st.story,
  };
}

describe('Shadow Realm Backend Account & Cloud Save Server', () => {
  it('registers, hashes passwords securely, rejects duplicates and wrong passwords, and persists across restarts', async () => {
    const srv1 = await startTestServer();

    // 1. Health endpoint
    const healthRes = await fetch(`${srv1.baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as { ok: boolean; usersCount: number };
    expect(healthJson.ok).toBe(true);
    expect(healthJson.usersCount).toBe(0);

    // 2. Reject invalid credentials
    const badShort = await fetch(`${srv1.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ab', password: '123' }),
    });
    expect(badShort.status).toBe(400);

    // 3. Register valid account
    const regRes = await fetch(`${srv1.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ShadowKnight_01', password: 'SuperSecretPassword!' }),
    });
    expect(regRes.status).toBe(201);
    const regJson = (await regRes.json()) as {
      ok: boolean;
      token: string;
      user: { id: string; username: string };
    };
    expect(regJson.ok).toBe(true);
    expect(regJson.token).toBeTruthy();
    expect(regJson.user.username).toBe('ShadowKnight_01');

    // 4. Verify plaintext password is NEVER stored on disk
    const dbRaw = fs.readFileSync(path.join(srv1.dataDir, 'shadow-realm-db.json'), 'utf8');
    expect(dbRaw).not.toContain('SuperSecretPassword!');

    // 5. Reject duplicate username (case-insensitive)
    const dupRes = await fetch(`${srv1.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'shadowknight_01', password: 'AnotherPassword123' }),
    });
    expect(dupRes.status).toBe(400);

    // 6. Reject wrong password on login
    const wrongPw = await fetch(`${srv1.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ShadowKnight_01', password: 'WrongPassword!' }),
    });
    expect(wrongPw.status).toBe(401);

    // 7. Push cloud save
    const samplePayload = buildSampleSave('幽冥领主', 'summoner', 12, 4);
    const putRes = await fetch(`${srv1.baseUrl}/api/save`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regJson.token}`,
      },
      body: JSON.stringify({ payload: samplePayload, powerScore: 1580 }),
    });
    expect(putRes.status).toBe(200);
    const putJson = (await putRes.json()) as { ok: boolean; summary: { level: number; powerScore: number } };
    expect(putJson.ok).toBe(true);
    expect(putJson.summary.level).toBe(12);
    expect(putJson.summary.powerScore).toBe(1580);

    // 8. Restart server pointing at the same dataDir — verify full persistence!
    await srv1.close();
    const srv2 = await startTestServer(srv1.dataDir);

    const meRes = await fetch(`${srv2.baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${regJson.token}` },
    });
    expect(meRes.status).toBe(200);
    const meJson = (await meRes.json()) as {
      ok: boolean;
      user: { username: string };
      save: { payload: { player: { name: string; classId: string; level: number; gold: number } } };
    };
    expect(meJson.ok).toBe(true);
    expect(meJson.user.username).toBe('ShadowKnight_01');
    expect(meJson.save.payload.player.name).toBe('幽冥领主');
    expect(meJson.save.payload.player.classId).toBe('summoner');
    expect(meJson.save.payload.player.level).toBe(12);
    expect(meJson.save.payload.player.gold).toBe(2434);

    // 9. Logout invalidates token
    const outRes = await fetch(`${srv2.baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${regJson.token}` },
    });
    expect(outRes.status).toBe(200);

    const meAfterLogout = await fetch(`${srv2.baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${regJson.token}` },
    });
    expect(meAfterLogout.status).toBe(401);

    // 10. Re-login restores access & delete save works
    const loginRes = await fetch(`${srv2.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ShadowKnight_01', password: 'SuperSecretPassword!' }),
    });
    expect(loginRes.status).toBe(200);
    const loginJson = (await loginRes.json()) as { ok: boolean; token: string; save: { summary: { level: number } } };
    expect(loginJson.ok).toBe(true);
    expect(loginJson.save.summary.level).toBe(12);

    const delRes = await fetch(`${srv2.baseUrl}/api/save`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${loginJson.token}` },
    });
    expect(delRes.status).toBe(200);

    const getAfterDel = await fetch(`${srv2.baseUrl}/api/save`, {
      headers: { Authorization: `Bearer ${loginJson.token}` },
    });
    const getAfterDelJson = (await getAfterDel.json()) as { ok: boolean; save: unknown };
    expect(getAfterDelJson.save).toBeNull();
  });

  it('sorts global leaderboard by powerScore, level, and highestRiftTier', async () => {
    const srv = await startTestServer();

    const users = [
      { username: 'alpha_mage', pw: 'pass1234', hero: '烈焰主宰', cls: 'mage' as const, lv: 10, power: 920, rift: 2 },
      { username: 'omega_war', pw: 'pass1234', hero: '赤月狂神', cls: 'warrior' as const, lv: 18, power: 2650, rift: 7 },
      { username: 'beta_sum', pw: 'pass1234', hero: '暗影君王', cls: 'summoner' as const, lv: 14, power: 1840, rift: 5 },
    ];

    for (const u of users) {
      const r = await fetch(`${srv.baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: u.username, password: u.pw }),
      });
      const rj = (await r.json()) as { token: string };
      await fetch(`${srv.baseUrl}/api/save`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${rj.token}`,
        },
        body: JSON.stringify({
          payload: buildSampleSave(u.hero, u.cls, u.lv, u.rift),
          powerScore: u.power,
        }),
      });
    }

    const lbRes = await fetch(`${srv.baseUrl}/api/leaderboard`);
    expect(lbRes.status).toBe(200);
    const lbJson = (await lbRes.json()) as {
      ok: boolean;
      entries: Array<{ rank: number; username: string; powerScore: number; highestRiftTier: number }>;
    };
    expect(lbJson.ok).toBe(true);
    expect(lbJson.entries.map((e) => e.username)).toEqual(['omega_war', 'beta_sum', 'alpha_mage']);
    expect(lbJson.entries.map((e) => e.rank)).toEqual([1, 2, 3]);
    expect(lbJson.entries[0].highestRiftTier).toBe(7);

    // Inspect champion build endpoint returns equipment & skill tree
    const inspectRes = await fetch(`${srv.baseUrl}/api/leaderboard/omega_war/inspect`);
    expect(inspectRes.status).toBe(200);
    const inspectJson = (await inspectRes.json()) as {
      ok: boolean;
      profile: {
        username: string;
        heroName: string;
        classId: string;
        level: number;
        powerScore: number;
        equipment: Record<string, unknown>;
      };
    };
    expect(inspectJson.ok).toBe(true);
    expect(inspectJson.profile.username).toBe('omega_war');
    expect(inspectJson.profile.heroName).toBe('赤月狂神');
    expect(inspectJson.profile.classId).toBe('warrior');
    expect(inspectJson.profile.powerScore).toBe(2650);
    expect(Object.keys(inspectJson.profile.equipment).length).toBeGreaterThan(0);

    // Missing user returns 404
    const missingRes = await fetch(`${srv.baseUrl}/api/leaderboard/no_such_hero/inspect`);
    expect(missingRes.status).toBe(404);
  });

  it('runs full Auction House lifecycle: list, prevent self-buy, buy by 2nd player, prevent double-buy, claim gold proceeds', async () => {
    const srv = await startTestServer();

    const regSeller = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'seller_pro', password: 'password123' }),
    });
    const seller = (await regSeller.json()) as { token: string };

    const regBuyer = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'buyer_rich', password: 'password123' }),
    });
    const buyer = (await regBuyer.json()) as { token: string };

    const item = {
      id: 'ah_leg_sword_1',
      name: '拍卖传奇斩龙刃',
      slot: 'weapon',
      rarity: 'legendary',
      level: 15,
      enhanceLevel: 5,
      baseStat: { stat: 'atk', label: '攻击力', value: 190 },
      affixes: [{ stat: 'critRate', label: '暴击率', value: 12, isPercent: true }],
      powerScore: 1120,
      sellPrice: 600,
      iconKey: 'weapon_legendary',
    };

    // 1. Seller lists item for 2500 gold
    const listRes = await fetch(`${srv.baseUrl}/api/market/list`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${seller.token}` },
      body: JSON.stringify({ item, price: 2500, heroName: '赤月铁商' }),
    });
    expect(listRes.status).toBe(201);
    const listJson = (await listRes.json()) as { ok: boolean; listing: { id: string; price: number } };
    expect(listJson.ok).toBe(true);
    const listingId = listJson.listing.id;

    // 2. Seller cannot buy own listing
    const selfBuy = await fetch(`${srv.baseUrl}/api/market/buy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${seller.token}` },
      body: JSON.stringify({ listingId }),
    });
    expect(selfBuy.status).toBe(400);

    // 3. Buyer purchases listing atomically
    const buyRes = await fetch(`${srv.baseUrl}/api/market/buy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyer.token}` },
      body: JSON.stringify({ listingId }),
    });
    expect(buyRes.status).toBe(200);
    const buyJson = (await buyRes.json()) as { ok: boolean; listing: { item: { name: string } } };
    expect(buyJson.listing.item.name).toBe('拍卖传奇斩龙刃');

    // 4. Double-buy rejected cleanly
    const dupBuy = await fetch(`${srv.baseUrl}/api/market/buy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyer.token}` },
      body: JSON.stringify({ listingId }),
    });
    expect(dupBuy.status).toBe(400);

    // 5. Seller checks mailbox & claims 2500 gold
    const mktRes = await fetch(`${srv.baseUrl}/api/market`, {
      headers: { Authorization: `Bearer ${seller.token}` },
    });
    const mktJson = (await mktRes.json()) as { ok: boolean; pendingGold: number; listings: unknown[] };
    expect(mktJson.pendingGold).toBe(2500);
    expect(mktJson.listings.length).toBe(0);

    const claimRes = await fetch(`${srv.baseUrl}/api/market/claim-gold`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${seller.token}` },
    });
    const claimJson = (await claimRes.json()) as { ok: boolean; amount: number };
    expect(claimJson.ok).toBe(true);
    expect(claimJson.amount).toBe(2500);

    // Second claim yields 0
    const claimAgain = await fetch(`${srv.baseUrl}/api/market/claim-gold`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${seller.token}` },
    });
    const claimAgainJson = (await claimAgain.json()) as { amount: number };
    expect(claimAgainJson.amount).toBe(0);
  });

  it('tracks live online heroes in Sanctuary and relays world chat & global broadcasts', async () => {
    const srv = await startTestServer();

    const hb1 = await fetch(`${srv.baseUrl}/api/world/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'ses_alpha',
        heroName: '赤月战神',
        classId: 'warrior',
        level: 18,
        wingTier: 3,
        zone: 'sanctuary',
        x: 720,
        y: 800,
        facing: 1.5,
      }),
    });
    expect(hb1.status).toBe(200);

    const hb2 = await fetch(`${srv.baseUrl}/api/world/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'ses_beta',
        heroName: '冥界君王',
        classId: 'summoner',
        level: 15,
        wingTier: 2,
        zone: 'sanctuary',
        x: 820,
        y: 810,
        facing: -1.5,
      }),
    });
    const hb2Json = (await hb2.json()) as {
      ok: boolean;
      onlineCount: number;
      players: Array<{ sessionId: string; heroName: string; wingTier: number }>;
    };
    expect(hb2Json.ok).toBe(true);
    expect(hb2Json.onlineCount).toBe(2);
    expect(hb2Json.players.map((p) => p.heroName).sort()).toEqual(['冥界君王', '赤月战神']);

    const chatRes = await fetch(`${srv.baseUrl}/api/world/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'chat',
        senderName: '赤月战神',
        classId: 'warrior',
        text: '勇者庇护城集合冲秘境！',
      }),
    });
    expect(chatRes.status).toBe(201);
    const chatJson = (await chatRes.json()) as { ok: boolean; messages: Array<{ text: string }> };
    expect(chatJson.messages.some((m) => m.text === '勇者庇护城集合冲秘境！')).toBe(true);
  });

  it('runs shared World Boss Raid: co-op multi-player damage, killing blow broadcast, and atomic reward claim', async () => {
    const srv = await startTestServer(undefined, { worldBossMaxHp: 2200 });

    // Raider 1 strikes
    const hit1 = await fetch(`${srv.baseUrl}/api/worldboss/attack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        actorId: 'raider_1',
        heroName: '赤月剑皇',
        classId: 'warrior',
        powerScore: 1400,
      }),
    });
    expect(hit1.status).toBe(200);
    const h1 = (await hit1.json()) as { ok: boolean; damage: number; boss: { hp: number; alive: boolean } };
    expect(h1.ok).toBe(true);
    expect(h1.damage).toBeGreaterThan(0);

    // Raider 2 finishes boss if still alive
    const hit2 = await fetch(`${srv.baseUrl}/api/worldboss/attack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        actorId: 'raider_2',
        heroName: '冰焰主宰',
        classId: 'mage',
        powerScore: 8000,
      }),
    });
    const h2 = (await hit2.json()) as {
      ok: boolean;
      killingBlow: boolean;
      boss: { alive: boolean; hp: number; rankings: Array<{ heroName: string }> };
    };
    expect(h2.ok).toBe(true);
    expect(h2.boss.alive).toBe(false);
    expect(h2.boss.hp).toBe(0);
    expect(h2.boss.rankings.length).toBe(2);

    // Raider 1 claims reward once; second claim rejected!
    const claim1 = await fetch(`${srv.baseUrl}/api/worldboss/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actorId: 'raider_1' }),
    });
    expect(claim1.status).toBe(200);
    const c1 = (await claim1.json()) as { ok: boolean; reward: { gold: number; rarity: string } };
    expect(c1.ok).toBe(true);
    expect(c1.reward.gold).toBeGreaterThanOrEqual(850);

    const claimDup = await fetch(`${srv.baseUrl}/api/worldboss/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actorId: 'raider_1' }),
    });
    expect(claimDup.status).toBe(400);
  });

  it('persists Guild lifecycle: create, join, donate to level up, and leadership transfer on leave', async () => {
    const srv = await startTestServer();

    const r1 = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'guild_leader', password: 'Password1!' }),
    });
    const leader = (await r1.json()) as { token: string };

    const r2 = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'guild_member', password: 'Password2!' }),
    });
    const member = (await r2.json()) as { token: string };

    // 1. Leader creates guild
    const createRes = await fetch(`${srv.baseUrl}/api/guilds/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${leader.token}` },
      body: JSON.stringify({
        name: '赤月战盟',
        tag: '赤月',
        notice: '共伐赤月魔龙，勇闯恶魔广场！',
        heroName: '赤月盟主',
        classId: 'warrior',
        level: 18,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { ok: boolean; guild: { id: string; level: number; tag: string } };
    expect(created.ok).toBe(true);
    expect(created.guild.level).toBe(1);
    expect(created.guild.tag).toBe('赤月');

    // 2. Member joins guild
    const joinRes = await fetch(`${srv.baseUrl}/api/guilds/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${member.token}` },
      body: JSON.stringify({
        guildId: created.guild.id,
        heroName: '暗影死灵',
        classId: 'summoner',
        level: 15,
      }),
    });
    expect(joinRes.status).toBe(200);
    const joined = (await joinRes.json()) as { ok: boolean; guild: { memberCount: number } };
    expect(joined.guild.memberCount).toBe(2);

    // 3. Donate 3 times (3 * 100 = 300 EXP -> levels up from Lv.1 to Lv.2!)
    type DonateRes = { ok: boolean; leveledUp: boolean; guild: { level: number; exp: number } };
    let lastDonate: DonateRes | null = null;
    for (let i = 0; i < 3; i += 1) {
      const dRes = await fetch(`${srv.baseUrl}/api/guilds/donate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${member.token}` },
        body: JSON.stringify({ heroName: '暗影死灵', classId: 'summoner', level: 15 }),
      });
      expect(dRes.status).toBe(200);
      lastDonate = (await dRes.json()) as DonateRes;
    }
    expect(lastDonate?.leveledUp).toBe(true);
    expect(lastDonate?.guild.level).toBe(2);

    // 4. Leader leaves -> leadership transfers cleanly to guild_member!
    const leaveRes = await fetch(`${srv.baseUrl}/api/guilds/leave`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${leader.token}` },
      body: JSON.stringify({}),
    });
    expect(leaveRes.status).toBe(200);
    const left = (await leaveRes.json()) as { ok: boolean; disbanded: boolean; guilds: Array<{ leaderUsername: string; memberCount: number }> };
    expect(left.disbanded).toBe(false);
    expect(left.guilds[0].leaderUsername).toBe('guild_member');
    expect(left.guilds[0].memberCount).toBe(1);
  });
});
