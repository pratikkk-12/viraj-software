import { describe, expect, it } from "vitest";
import { confirmsHost, hostOf, liveResetEnv } from "./live-reset";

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
});
