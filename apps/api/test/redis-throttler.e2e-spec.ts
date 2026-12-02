import { setTimeout as sleep } from 'node:timers/promises';
import { Redis } from 'ioredis';
import { uuidv7 } from '@restopilot/shared';
import { RedisThrottlerStorage } from '../src/infra/throttler/redis-throttler.storage.js';

/**
 * Runs the rate limiter's Lua script against a real Redis: every API instance
 * shares these counters, so the window, block and reset rules must hold there.
 */
describe('RedisThrottlerStorage (e2e)', () => {
  let redis: Redis;
  let storage: RedisThrottlerStorage;
  const prefix = `throttle-test-${uuidv7().slice(-12)}`;

  beforeAll(() => {
    redis = new Redis(process.env.REDIS_URL!, { maxRetriesPerRequest: null });
    storage = new RedisThrottlerStorage(redis, prefix);
  });

  afterAll(async () => {
    const keys = await redis.keys(`${prefix}:*`);
    if (keys.length) await redis.del(...keys);
    await redis.quit();
  });

  it('counts hits inside the window and reports the TTL in seconds', async () => {
    const first = await storage.increment('ip-a', 60_000, 3, 0, 'default');
    expect(first).toEqual({
      totalHits: 1,
      timeToExpire: 60,
      isBlocked: false,
      timeToBlockExpire: 0,
    });

    const second = await storage.increment('ip-a', 60_000, 3, 0, 'default');
    expect(second.totalHits).toBe(2);
    expect(second.isBlocked).toBe(false);
    expect(second.timeToExpire).toBeGreaterThan(0);
    expect(second.timeToExpire).toBeLessThanOrEqual(60);
  });

  it('blocks once the limit is exceeded and stops counting while blocked', async () => {
    for (let i = 1; i <= 3; i++) {
      expect((await storage.increment('ip-b', 60_000, 3, 30_000, 'default')).isBlocked).toBe(false);
    }

    const over = await storage.increment('ip-b', 60_000, 3, 30_000, 'default');
    expect(over).toMatchObject({ totalHits: 4, isBlocked: true, timeToBlockExpire: 30 });

    const again = await storage.increment('ip-b', 60_000, 3, 30_000, 'default');
    expect(again.isBlocked).toBe(true);
    expect(again.totalHits).toBe(4);
    expect(again.timeToBlockExpire).toBeGreaterThan(0);
    expect(again.timeToBlockExpire).toBeLessThanOrEqual(30);
  });

  it('falls back to the window length when no block duration is set', async () => {
    await storage.increment('ip-c', 45_000, 1, 0, 'default');
    const over = await storage.increment('ip-c', 45_000, 1, 0, 'default');
    expect(over).toMatchObject({ isBlocked: true, timeToBlockExpire: 45 });
  });

  it('keeps separate counters per key and per throttler', async () => {
    await storage.increment('ip-d', 60_000, 1, 0, 'default');
    expect((await storage.increment('ip-d', 60_000, 1, 0, 'default')).isBlocked).toBe(true);

    expect(await storage.increment('ip-e', 60_000, 1, 0, 'default')).toMatchObject({
      totalHits: 1,
      isBlocked: false,
    });
    expect(await storage.increment('ip-d', 60_000, 1, 0, 'burst')).toMatchObject({
      totalHits: 1,
      isBlocked: false,
    });
  });

  it('starts a fresh window after the block and the window expire', async () => {
    await storage.increment('ip-f', 300, 1, 300, 'default');
    expect((await storage.increment('ip-f', 300, 1, 300, 'default')).isBlocked).toBe(true);

    await sleep(450);

    expect(await storage.increment('ip-f', 300, 1, 300, 'default')).toMatchObject({
      totalHits: 1,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
  });
});
