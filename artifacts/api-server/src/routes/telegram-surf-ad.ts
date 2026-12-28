import { createHash } from "node:crypto";
import { Router, type IRouter, type Request, type Response } from "express";
import { getAdminClient } from "../lib/supabaseAdmin.js";
import { logger } from "../lib/logger.js";
import { normalizeSurfAdDestination } from "../lib/telegram-surf-ad-url.js";

const router: IRouter = Router();
const TOKEN = /^[0-9a-f]{64}$/;

function requestToken(value: unknown): string | null {
  return typeof value === "string" && TOKEN.test(value) ? value : null;
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function startVisit(token: string, mode: "iframe" | "new_tab") {
  const { data, error } = await getAdminClient().rpc("start_telegram_surf_ad_visit", {
    p_token_hash: tokenHash(token),
    p_expected_mode: mode,
  });
  if (error) throw error;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Surf Ad visit authorization returned invalid data.");
  }
  const result = data as Record<string, unknown>;
  if (result.success !== true || typeof result.destination_url !== "string") {
    throw new Error("Surf Ad visit is no longer available.");
  }
  const destinationUrl = await normalizeSurfAdDestination(result.destination_url);
  return {
    destinationUrl,
    sessionId: typeof result.session_id === "string" ? result.session_id : null,
    viewingDurationSeconds: Number(result.viewing_duration_seconds),
  };
}

router.post("/surf-ad/viewer", async (req: Request, res: Response) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  const token = requestToken(req.body?.token);
  if (!token) {
    res.status(400).json({ error: "Invalid or missing Surf Ad visit token." });
    return;
  }
  try {
    const visit = await startVisit(token, "iframe");
    res.json({
      destinationUrl: visit.destinationUrl,
      sessionId: visit.sessionId,
      viewingDurationSeconds: visit.viewingDurationSeconds,
    });
  } catch (error) {
    logger.warn({ err: error }, "Surf Ad iframe visit could not be started");
    res.status(410).json({ error: "This Surf Ad visit has expired or is no longer available." });
  }
});

router.get("/surf-ad/redirect", async (req: Request, res: Response) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  const token = requestToken(req.query["token"]);
  if (!token) {
    res.status(400).send("Invalid or missing Surf Ad visit token.");
    return;
  }
  try {
    const visit = await startVisit(token, "new_tab");
    res.redirect(302, visit.destinationUrl);
  } catch (error) {
    logger.warn({ err: error }, "Surf Ad external visit could not be started");
    res.status(410).send("This Surf Ad visit has expired or is no longer available.");
  }
});

export default router;
