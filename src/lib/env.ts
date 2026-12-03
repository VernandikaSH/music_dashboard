import "server-only";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}. See .env.example.`);
  }
  return value;
}

export const env = {
  get listenbrainzUsername() {
    return required("LISTENBRAINZ_USERNAME").trim();
  },
  // Optional: with a token ListenBrainz allows more requests per minute.
  get listenbrainzToken(): string | null {
    return process.env.LISTENBRAINZ_TOKEN?.trim() || null;
  },
  get databaseUrl() {
    // Neon connection string: postgresql://user:password@host/db?sslmode=require
    return required("DATABASE_URL").trim();
  },
  get dashboardPassword() {
    return required("DASHBOARD_PASSWORD");
  },
  get sessionSecret() {
    const secret = required("SESSION_SECRET");
    if (secret.length < 32) {
      throw new Error("SESSION_SECRET must be at least 32 characters.");
    }
    return secret;
  },
  get cronSecret() {
    return required("CRON_SECRET");
  },
};
