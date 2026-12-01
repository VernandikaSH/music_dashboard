import "server-only";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}. See .env.example.`);
  }
  return value;
}

export const env = {
  get lastfmApiKey() {
    return required("LASTFM_API_KEY");
  },
  get lastfmUsername() {
    return required("LASTFM_USERNAME");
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
