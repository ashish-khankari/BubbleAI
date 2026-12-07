export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds?: number;
  limitType?: "hourly" | "daily";
  remainingHour: number;
  remainingDay: number;
}

export interface RateLimitConfig {
  maxPerHour: number;
  maxPerDay: number;
}

export interface RateLimitStore {
  checkAndConsume(installId: string, nowMs: number): Promise<RateLimitDecision>;
}

export const DEFAULT_RATE_LIMITS: RateLimitConfig = {
  maxPerHour: 30,
  maxPerDay: 200,
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const INSTALL_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;

export function isValidInstallId(value: string | undefined): value is string {
  return typeof value === "string" && INSTALL_ID_REGEX.test(value);
}

/**
 * Sliding-window per-install-ID rate limiter (30/hour, 200/day).
 * Framework-agnostic default store; swap with Firestore/Redis/Cloudflare KV
 * by implementing RateLimitStore.
 */
export class InMemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, number[]>();
  private readonly config: RateLimitConfig;
  private lastCleanupMs = 0;

  constructor(config: RateLimitConfig = DEFAULT_RATE_LIMITS) {
    this.config = config;
  }

  async checkAndConsume(
    installId: string,
    nowMs = Date.now()
  ): Promise<RateLimitDecision> {
    this.maybeCleanup(nowMs);

    const dayCutoff = nowMs - DAY_MS;
    const hourCutoff = nowMs - HOUR_MS;

    const existing = (this.buckets.get(installId) ?? []).filter(
      (ts) => ts > dayCutoff
    );
    const inLastHour = existing.filter((ts) => ts > hourCutoff);

    if (inLastHour.length >= this.config.maxPerHour) {
      const oldestHour = inLastHour[0] ?? nowMs;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldestHour + HOUR_MS - nowMs) / 1000)
      );
      this.buckets.set(installId, existing);
      return {
        allowed: false,
        retryAfterSeconds,
        limitType: "hourly",
        remainingHour: 0,
        remainingDay: Math.max(0, this.config.maxPerDay - existing.length),
      };
    }

    if (existing.length >= this.config.maxPerDay) {
      const oldestDay = existing[0] ?? nowMs;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldestDay + DAY_MS - nowMs) / 1000)
      );
      this.buckets.set(installId, existing);
      return {
        allowed: false,
        retryAfterSeconds,
        limitType: "daily",
        remainingHour: Math.max(0, this.config.maxPerHour - inLastHour.length),
        remainingDay: 0,
      };
    }

    existing.push(nowMs);
    this.buckets.set(installId, existing);

    return {
      allowed: true,
      remainingHour: Math.max(
        0,
        this.config.maxPerHour - (inLastHour.length + 1)
      ),
      remainingDay: Math.max(0, this.config.maxPerDay - existing.length),
    };
  }

  private maybeCleanup(nowMs: number): void {
    if (nowMs - this.lastCleanupMs < 10 * 60 * 1000) {
      return;
    }
    this.lastCleanupMs = nowMs;
    const dayCutoff = nowMs - DAY_MS;
    for (const [key, timestamps] of this.buckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > dayCutoff);
      if (fresh.length === 0) {
        this.buckets.delete(key);
      } else {
        this.buckets.set(key, fresh);
      }
    }
  }
}
