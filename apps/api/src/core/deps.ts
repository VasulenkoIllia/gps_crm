import type { Logger } from "pino";
import type { AppConfig } from "./config.js";
import type { DbClient } from "./db/client.js";
import type { Mailer } from "./email/mailer.js";
import type { FileStorage } from "./files/file-storage.js";
import type { JobQueue } from "./jobs/job.js";

// What a module's service needs from the app, built once in main.ts and passed down
export interface AppDeps {
  db: DbClient;
  config: AppConfig;
  mailer: Mailer;
  jobs: JobQueue;
  files: FileStorage;
  logger: Pick<Logger, "info" | "warn" | "error">;
}

export const API_PREFIX = "/api/v1";
// The working name until the client names the system (К11)
export const APP_TITLE = "GPS Облік";
// Routes that take a credential, public or not. Fair for an office behind one address, and it caps the hashing a flood
// can cause. The per-account pause of П5 is the real brake.
export const CREDENTIAL_RATE_LIMIT = { max: 20, timeWindow: "1 minute" };
// A file is held in memory while it is checked, and the container is one: a person never uploads this many contracts
export const UPLOAD_RATE_LIMIT = { max: 30, timeWindow: "1 minute" };
// Files of an object go one request each, 20 from one form and more from the next one, from an office behind one
// address. Memory is kept by FILES_READ_AT_ONCE (core/http/file-upload.ts), not by this count (objects.md П28)
export const OBJECT_UPLOAD_RATE_LIMIT = { max: 120, timeWindow: "1 minute" };
