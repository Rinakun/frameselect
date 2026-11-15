import Redis from "ioredis";

const globalForRedis = globalThis as unknown as { frameselectRedis?: Redis };

export function getRedis(): Redis {
  if (globalForRedis.frameselectRedis) return globalForRedis.frameselectRedis;
  const url = process.env.REDIS_URL;
  if (!url) throw new Error("REDIS_URL belum dikonfigurasi");
  const client = new Redis(url, { maxRetriesPerRequest: 2, enableReadyCheck: true, lazyConnect: true });
  if (process.env.NODE_ENV !== "production") globalForRedis.frameselectRedis = client;
  return client;
}

export async function fixedWindowLimit(key: string, limit: number, windowSeconds: number) {
  const redis = getRedis();
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, windowSeconds);
  const ttl = await redis.ttl(key);
  return { allowed: count <= limit, count, remaining: Math.max(0, limit - count), retryAfter: Math.max(1, ttl) };
}
