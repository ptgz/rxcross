import { describe, expect, it } from "vitest";
import { createRateLimiter, getClientIp } from "@/lib/rate-limit";

describe("rate-limit", () => {
  describe("getClientIp", () => {
    it("prefers x-real-ip over x-forwarded-for", () => {
      const headers = new Headers({
        "x-forwarded-for": "203.0.113.10, 198.51.100.2",
        "x-real-ip": "192.0.2.1",
      });
      expect(getClientIp(headers)).toBe("192.0.2.1");
    });

    it("falls back to the rightmost non-empty IP in x-forwarded-for to resist leftmost spoofing", () => {
      const headers = new Headers({
        "x-real-ip": "   ",
        "x-forwarded-for": "198.51.100.99, 203.0.113.42,  ",
      });
      expect(getClientIp(headers)).toBe("203.0.113.42");
    });

    it("handles a single x-forwarded-for entry when x-real-ip is absent", () => {
      const headers = new Headers({
        "x-forwarded-for": "198.51.100.2",
      });
      expect(getClientIp(headers)).toBe("198.51.100.2");
    });

    it("returns 'unknown' when no IP headers are present", () => {
      expect(getClientIp(new Headers())).toBe("unknown");
    });
  });

  describe("createRateLimiter", () => {
    it("allows requests under the limit and decrements remaining count", () => {
      const limiter = createRateLimiter({ limit: 3, windowMs: 60_000 });
      const t0 = 1_000_000;

      expect(limiter.check("1.2.3.4", t0)).toEqual({
        allowed: true,
        remaining: 2,
        retryAfterSeconds: 0,
      });
      expect(limiter.check("1.2.3.4", t0 + 1_000)).toEqual({
        allowed: true,
        remaining: 1,
        retryAfterSeconds: 0,
      });
      expect(limiter.check("1.2.3.4", t0 + 2_000)).toEqual({
        allowed: true,
        remaining: 0,
        retryAfterSeconds: 0,
      });
    });

    it("blocks requests once the limit is exceeded and reports retryAfterSeconds", () => {
      const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 });
      const t0 = 1_000_000;

      expect(limiter.check("1.2.3.4", t0).allowed).toBe(true);
      expect(limiter.check("1.2.3.4", t0 + 5_000).allowed).toBe(true);

      const blocked = limiter.check("1.2.3.4", t0 + 15_000);
      expect(blocked).toEqual({
        allowed: false,
        remaining: 0,
        retryAfterSeconds: 45,
      });

      // Distinct IP remains unaffected
      expect(limiter.check("5.6.7.8", t0 + 15_000)).toEqual({
        allowed: true,
        remaining: 1,
        retryAfterSeconds: 0,
      });
    });

    it("resets the quota after the window expires", () => {
      const limiter = createRateLimiter({ limit: 2, windowMs: 10_000 });
      const t0 = 500_000;

      expect(limiter.check("1.2.3.4", t0).allowed).toBe(true);
      expect(limiter.check("1.2.3.4", t0 + 1_000).allowed).toBe(true);
      expect(limiter.check("1.2.3.4", t0 + 2_000).allowed).toBe(false);

      // Once the 10s window elapses, requests are allowed again
      expect(limiter.check("1.2.3.4", t0 + 10_000)).toEqual({
        allowed: true,
        remaining: 1,
        retryAfterSeconds: 0,
      });
    });
  });
});
