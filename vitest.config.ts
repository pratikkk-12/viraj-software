import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname), "server-only": path.resolve(__dirname, "tests/server-only-stub.ts") } },
  test: {
    // next.config's experimental.authInterrupts, so forbidden() works in tests as in the app.
    // DEMO_COMPANY: tests use the generic demo unless a test asks for another (e.g. the Viraj tests).
    env: { __NEXT_EXPERIMENTAL_AUTH_INTERRUPTS: "true", DEMO_COMPANY: "generic" },
    // Database test files share one test database, so test files run one at a time.
    fileParallelism: false,
    projects: [
      { extends: true, test: { name: "unit", include: ["lib/**/*.test.ts"] } },
      {
        extends: true,
        test: {
          name: "db",
          include: ["tests/**/*.db.test.ts"],
          globalSetup: ["tests/db-setup.ts"],
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
