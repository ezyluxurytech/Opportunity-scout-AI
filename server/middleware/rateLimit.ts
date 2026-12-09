import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from './auth.js';

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  keyGenerator?: (req: AuthenticatedRequest) => string;
  errorMessage?: (retryAfterSec: number) => string;
}

interface BucketEntry {
  timestamps: number[];
}

/**
 * Memory-bounded sliding-window rate limiter for Express routes.
 * Keys authenticated routes by user ID first (falling back to client IP)
 * to prevent abusive API quota exhaustion.
 */
export function createRateLimiter(options: RateLimitOptions) {
  const buckets = new Map<string, BucketEntry>();
  const MAX_BUCKETS = 10_000;

  function pruneExpired(now: number) {
    if (buckets.size < MAX_BUCKETS) return;
    for (const [key, entry] of buckets.entries()) {
      const valid = entry.timestamps.filter((t) => now - t < options.windowMs);
      if (valid.length === 0) {
        buckets.delete(key);
      } else {
        entry.timestamps = valid;
      }
    }
  }

  return function rateLimitMiddleware(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): void {
    const now = Date.now();
    pruneExpired(now);

    const rawKey = options.keyGenerator
      ? options.keyGenerator(req)
      : req.authUser?.id || req.ip || 'anonymous';
    const bucketKey = `${options.keyPrefix}:${rawKey}`;

    const entry = buckets.get(bucketKey) ?? { timestamps: [] };
    entry.timestamps = entry.timestamps.filter((t) => now - t < options.windowMs);

    if (entry.timestamps.length >= options.maxRequests) {
      const oldest = entry.timestamps[0];
      const retryAfterSec = Math.max(1, Math.ceil((options.windowMs - (now - oldest)) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.setHeader('RateLimit-Limit', String(options.maxRequests));
      res.setHeader('RateLimit-Remaining', '0');
      res.status(429).json({
        error: options.errorMessage
          ? options.errorMessage(retryAfterSec)
          : `Too many AI requests. Please wait ${retryAfterSec} seconds before trying again.`,
      });
      return;
    }

    entry.timestamps.push(now);
    buckets.set(bucketKey, entry);

    res.setHeader('RateLimit-Limit', String(options.maxRequests));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, options.maxRequests - entry.timestamps.length)));
    next();
  };
}
