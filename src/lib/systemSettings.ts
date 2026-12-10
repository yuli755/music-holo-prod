import { eq } from "drizzle-orm";
import { db } from "@/db";
import { systemSettings } from "@/db/schema";

const REGISTRATION_KEY = "public_registration_enabled";

export async function isPublicRegistrationEnabled(): Promise<boolean> {
  const [row] = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, REGISTRATION_KEY)).limit(1);
  if (typeof row?.value === "object" && row.value && "enabled" in row.value) return Boolean((row.value as { enabled?: unknown }).enabled);
  return process.env.DISABLE_PUBLIC_REGISTER !== "true";
}

export async function setPublicRegistrationEnabled(enabled: boolean): Promise<void> {
  await db.insert(systemSettings).values({ key: REGISTRATION_KEY, value: { enabled }, updatedAt: new Date() }).onConflictDoUpdate({ target: systemSettings.key, set: { value: { enabled }, updatedAt: new Date() } });
}
