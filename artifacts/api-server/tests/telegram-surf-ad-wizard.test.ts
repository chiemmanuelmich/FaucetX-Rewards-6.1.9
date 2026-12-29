import assert from "node:assert/strict";
import test from "node:test";
import {
  formatSurfAdBudgetMinimum,
  parseSurfAdBudget,
  surfAdUserError,
} from "../src/lib/telegram-surf-ad-budget.ts";
import {
  geographyChoiceStep,
  nextSurfAdWizardStep,
  SURF_AD_WIZARD_STEPS,
} from "../src/lib/telegram-surf-ad-wizard-steps.ts";

test("Surf Ad wizard transitions preserve the canonical sequence and geography choices", () => {
  assert.deepEqual(SURF_AD_WIZARD_STEPS, [
    "title", "description", "destination_url", "viewing_mode", "cpc_usd",
    "budget_usd", "geography", "countries", "vpn_exclusion",
    "completion_limit", "viewing_duration", "end_date", "review",
  ]);
  assert.equal(nextSurfAdWizardStep("budget_usd"), "geography");
  assert.equal(geographyChoiceStep("worldwide"), "vpn_exclusion");
  assert.equal(geographyChoiceStep("specific"), "countries");
  assert.equal(nextSurfAdWizardStep("countries"), "vpn_exclusion");
  assert.equal(nextSurfAdWizardStep("end_date"), "review");
});

test("Surf Ad budget parsing compares the configured minimum at eight-decimal precision", () => {
  assert.equal(parseSurfAdBudget("0.149", "0.15000000"), null);
  assert.equal(parseSurfAdBudget("0.150", "0.15000000"), "0.150");
  assert.equal(parseSurfAdBudget("0.799", "0.15000000"), "0.799");
  assert.equal(parseSurfAdBudget("0.15000001", "0.15000000"), "0.15000001");
  assert.equal(parseSurfAdBudget("0.150000001", "0.15000000"), null);
});

test("Surf Ad minimum prompt preserves significant digits without misleading rounding", () => {
  assert.equal(formatSurfAdBudgetMinimum("0.15000000"), "0.15");
  assert.equal(formatSurfAdBudgetMinimum("0.14999999"), "0.14999999");
  assert.equal(formatSurfAdBudgetMinimum("0.00000001"), "0.00000001");
});

test("Surf Ad submission reports insufficient Advertising Balance clearly", () => {
  assert.match(
    surfAdUserError(new Error("Surf Ad submit failed: Advertising Balance is insufficient for this campaign budget")),
    /Insufficient Advertising Balance/,
  );
});

test("Surf Ad wizard step mismatch is reported clearly", () => {
  assert.match(
    surfAdUserError(new Error("Surf Ad save_telegram_surf_ad_wizard failed: Service authentication or Surf Ad wizard data is invalid")),
    /workflow is out of sync/,
  );
});
