import Redis from "ioredis";

const globalForRedis = globalThis as unknown as { frameselectRedis?: Redis };

/**
 * One shared client per process, in every environment. Creating a client per call leaks a
 * TCP connection each time (nothing calls quit()), which exhausts Redis maxclients and takes
 * PIN login down for every tenant.
 */
export function getRedis(): Redis {
  if (globalForRedis.frameselectRedis) return globalForRedis.frameselectRedis;
  const url = process.env.REDIS_URL;
  if (!url) throw new Error("REDIS_URL belum dikonfigurasi");
  globalForRedis.frameselectRedis = new Redis(url, { maxRetriesPerRequest: 2, enableReadyCheck: true, lazyConnect: true });
  return globalForRedis.frameselectRedis;
}

// INCR and EXPIRE in one atomic step. Also repairs a counter that somehow lost its TTL,
// which would otherwise lock the key out forever.
export const FIXED_WINDOW_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
local ttl = redis.call('TTL', KEYS[1])
if ttl < 0 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {count, ttl}`;

export async function fixedWindowLimit(key: string, limit: number, windowSeconds: number) {
  const [count, ttl] = (await getRedis().eval(FIXED_WINDOW_SCRIPT, 1, key, windowSeconds)) as [number, number];
  return { allowed: count <= limit, count, remaining: Math.max(0, limit - count), retryAfter: Math.max(1, ttl) };
}

/** True only for the first caller in a window (SET NX EX): used to record an alert once. */
export async function firstInWindow(key: string, windowSeconds: number): Promise<boolean> {
  return (await getRedis().set(key, "1", "EX", windowSeconds, "NX")) === "OK";
}
