import { describe, expect, it } from "vitest";
import { confirmsHost, hostOf, LIVE_PUSH_VAR, livePushEnv, liveResetEnv, liveUrl, lookupProblem, pushOutcome, scrubSecrets, blobTokenProblem, BLOB_TOKEN_STEPS } from "./live-reset";

describe("db:reset:live confirmation", () => {
  const host = "ep-quiet-sky-123456.ap-southeast-1.aws.neon.tech";

  it("reads only the host name from a connection string", () => {
    expect(hostOf(`postgresql://user:secret@${host}/neondb?sslmode=require`)).toBe(host);
    expect(hostOf(undefined)).toBeNull();
    expect(hostOf("")).toBeNull();
    expect(hostOf("not a url")).toBeNull();
  });

  it("goes ahead only when the exact host name is typed", () => {
    expect(confirmsHost(host, host)).toBe(true);
    expect(confirmsHost(`  ${host.toUpperCase()}  `, host)).toBe(true);
  });

  it("stops on a wrong or empty answer", () => {
    expect(confirmsHost("", host)).toBe(false);
    expect(confirmsHost("   ", host)).toBe(false);
    expect(confirmsHost(null, host)).toBe(false);
    expect(confirmsHost("RESET", host)).toBe(false);
    expect(confirmsHost("yes", host)).toBe(false);
    expect(confirmsHost(host.slice(0, -1), host)).toBe(false);
    expect(confirmsHost(`${host}x`, host)).toBe(false);
    expect(confirmsHost("", "")).toBe(false);
    expect(confirmsHost("anything", null)).toBe(false);
  });

  it("uses only the live database strings, never the local ones", () => {
    const env = liveResetEnv(
      { PATH: "/bin", DATABASE_URL: "postgres://local/one", DATABASE_URL_UNPOOLED: "postgres://local/two", DEMO_COMPANY: "generic" },
      { DATABASE_URL_UNPOOLED: `postgres://u:p@${host}/db` },
    );
    expect(env.PATH).toBe("/bin");
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.DATABASE_URL_UNPOOLED).toBe(`postgres://u:p@${host}/db`);
    expect(env.DEMO_MODE).toBe("true");
    expect(env.DEMO_COMPANY).toBe("viraj");
  });

  it("keeps DEMO_MODE and DEMO_COMPANY from .env.neon when it sets them", () => {
    const env = liveResetEnv({}, { DATABASE_URL: "postgres://x", DEMO_MODE: "false", DEMO_COMPANY: "acdri" });
    expect(env.DEMO_MODE).toBe("false");
    expect(env.DEMO_COMPANY).toBe("acdri");
  });

  it("picks the direct live string first, then the pooled one", () => {
    expect(liveUrl({ DATABASE_URL_UNPOOLED: "postgres://direct", DATABASE_URL: "postgres://pooled" })).toBe("postgres://direct");
    expect(liveUrl({ DATABASE_URL: "postgres://pooled" })).toBe("postgres://pooled");
    expect(liveUrl({ DATABASE_URL_UNPOOLED: "", DATABASE_URL: "" })).toBeUndefined();
  });
});

describe("db:push:live settings", () => {
  const host = "ep-quiet-sky-123456.ap-southeast-1.aws.neon.tech";

  it("hands drizzle-kit only the live string, even with only DATABASE_URL in .env.neon", () => {
    const env = livePushEnv(
      { PATH: "/bin", DATABASE_URL: "postgres://local/one", DATABASE_URL_UNPOOLED: "postgres://local/two", [LIVE_PUSH_VAR]: "postgres://stale" },
      { DATABASE_URL: `postgres://u:p@${host}/db` },
    );
    expect(env[LIVE_PUSH_VAR]).toBe(`postgres://u:p@${host}/db`);
    expect(hostOf(env[LIVE_PUSH_VAR])).toBe(host);
    expect(env.DATABASE_URL_UNPOOLED).toBeUndefined();
    expect(env.PATH).toBe("/bin");
  });

  it("never carries an old live string over when .env.neon has none", () => {
    const env = livePushEnv({ [LIVE_PUSH_VAR]: "postgres://stale" }, {});
    expect(env[LIVE_PUSH_VAR]).toBeUndefined();
  });
});

describe("db:push:live messages", () => {
  const host = "ep-quiet-sky-123456.ap-southeast-1.aws.neon.tech";

  it("never prints a connection string or password", () => {
    const m = scrubSecrets(`connect failed for postgresql://neondb_owner:npg_Secret123@${host}/neondb?sslmode=require (password=abc)`);
    expect(m).not.toMatch(/npg_Secret123|abc\)|neondb_owner:/);
    expect(m).toContain("<database string>");
  });

  it("says when the router's DNS is the problem, and how to fix it", () => {
    const m = lookupProblem(host, true);
    expect(m).toContain(host);
    expect(m).toMatch(/router/);
    expect(m).toContain("1.1.1.1");
    expect(m).toContain("Nothing was changed");
    expect(lookupProblem(host, false)).toMatch(/\.env\.neon/);
  });

  it("treats any exit other than 0 as a stop, with the exit code", () => {
    expect(pushOutcome(0, null).ok).toBe(true);
    expect(pushOutcome(1, null)).toEqual({ ok: false, message: expect.stringContaining("exit code 1") });
    expect(pushOutcome(null, "SIGINT").ok).toBe(false);
    expect(pushOutcome(null, null, "spawn npx ENOENT").message).toContain("could not start");
  });
});

describe("db:reset:live file storage token", () => {
  const good = "vercel_blob_rw_AbC123xyz_0123456789abcdefGHIJ";

  it("needs a token that looks like Vercel's, with nothing around it", () => {
    expect(blobTokenProblem(good)).toBeNull();
    expect(blobTokenProblem(` ${good} `)).toBeNull();
    expect(blobTokenProblem(undefined)).toMatch(/no BLOB_READ_WRITE_TOKEN line/);
    expect(blobTokenProblem("")).toMatch(/no BLOB_READ_WRITE_TOKEN line/);
    expect(blobTokenProblem(`"${good}"`)).toMatch(/quotes or spaces/);
    expect(blobTokenProblem("abc123")).toMatch(/starts with vercel_blob_rw_/);
  });

  it("never prints the token, and says where to copy it from and which file it goes in", () => {
    for (const bad of [undefined, "abc", `"${good}"`]) expect(blobTokenProblem(bad)).not.toContain(good);
    expect(scrubSecrets(`Access denied for token ${good}`)).not.toContain(good);
    expect(BLOB_TOKEN_STEPS).toMatch(/Storage tab/);
    expect(BLOB_TOKEN_STEPS).toMatch(/\.env\.neon/);
    expect(BLOB_TOKEN_STEPS).not.toMatch(/vercel_blob_rw_\w/);
  });
});
