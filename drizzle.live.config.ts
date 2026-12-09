import { defineConfig } from "drizzle-kit";

// Only for npm run db:push:live (scripts/push-live.ts), which asks you to confirm the host first.
// Reads no env file and only LIVE_PUSH_DATABASE_URL, which no env file sets, so .env.local can't
// send this push to another database.
const url = process.env.LIVE_PUSH_DATABASE_URL;
if (!url) throw new Error("Run npm run db:push:live instead. This file works only from that command.");

export default defineConfig({
  schema: "./db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url },
});
