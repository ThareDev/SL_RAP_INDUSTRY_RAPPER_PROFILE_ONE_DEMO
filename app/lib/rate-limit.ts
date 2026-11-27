import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

/**
 * Rate limiter.
 * - Production (Vercel/serverless): set UPSTASH_REDIS_REST_URL and
 *   UPSTASH_REDIS_REST_TOKEN so limits are shared across all instances.
 * - Without those env vars it falls back to in-memory limits, which only work
 *   per server instance (fine for local dev, weak on serverless).
 */
const redis =
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
    ? Redis.fromEnv()
    : null;

const memory = new Map<string, number[]>();

export function createLimiter(name: string, max: number, windowSeconds: number) {
  const upstash = redis
    ? new Ratelimit({
        redis,
        prefix: `rl:${name}`,
        limiter: Ratelimit.slidingWindow(max, `${windowSeconds} s`),
      })
    : null;

  /** Returns true if the request is allowed, false if the limit is exceeded. */
  return async function allow(key: string): Promise<boolean> {
    if (upstash) {
      const { success } = await upstash.limit(key);
      return success;
    }

    const now = Date.now();
    const windowMs = windowSeconds * 1000;
    const k = `${name}:${key}`;
    const hits = (memory.get(k) ?? []).filter((t) => now - t < windowMs);

    if (hits.length >= max) {
      memory.set(k, hits);
      return false;
    }

    hits.push(now);
    memory.set(k, hits);

    // Keep memory bounded
    if (memory.size > 5000) {
      for (const [mk, times] of memory) {
        if (now - times[times.length - 1] > 24 * 60 * 60 * 1000) memory.delete(mk);
      }
    }
    return true;
  };
}