import { beforeEach, describe, expect, it, vi } from "vitest";

const order: string[] = [];

vi.mock("next/cache", () => ({ io: vi.fn(async () => void order.push("io")) }));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => (order.push("cookies"), { getAll: () => [], set: () => undefined })) }));
vi.mock("@supabase/ssr", () => ({ createServerClient: vi.fn(() => (order.push("client"), {})) }));

import { createClient } from "./server";

beforeEach(() => {
  order.length = 0;
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_x");
});

describe("createClient (regression: Date.now() read while prerendering)", () => {
  it("marks the work as request-time with io() before reading cookies or building the client", async () => {
    // The Supabase client reads the clock to check token expiry. With Cache Components that read must come
    // after io(), or Next rejects the route: 'unstable value Date.now() while prerendering'.
    await createClient();
    expect(order).toEqual(["io", "cookies", "client"]);
  });

  it("refuses to run unconfigured, without touching request data", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    await expect(createClient()).rejects.toThrow(/not configured/i);
    expect(order).toEqual([]);
  });
});
