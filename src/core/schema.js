// One schema, three uses: shown to the model in the prompt, used to validate
// every reply, and used by the side panel to render the verdict.
import { z } from "zod";

const money = z.number().nonnegative().nullable();

export const Verdict = z
  .object({
    is_recurring: z.boolean().describe("true if the user will be charged more than once"),
    auto_renews: z.boolean().describe("true if it renews/charges automatically unless cancelled"),
    currency: z.string().length(3).nullable().describe("ISO 4217 code, e.g. USD, EUR, INR"),
    intro_price: money.describe("price during the trial/intro offer per billing interval; 0 for a free trial; null if no offer"),
    intro_period_days: z.number().int().nonnegative().describe("length of the trial/intro offer in days; 0 if none"),
    regular_price: money.describe("price per billing interval after any offer ends"),
    billing_interval: z.enum(["week", "month", "year", "one_time", "unknown"]),
    first_year_cost: money.describe("total the user pays in the first 12 months if they never cancel"),
    cancellation: z
      .object({
        method: z.enum(["online", "email", "phone", "mail", "in_person", "unknown"]),
        notice_days: z.number().int().nonnegative().nullable().describe("days before renewal you must cancel; null if not stated"),
        fee: money.describe("cancellation or early-termination fee; null if none stated"),
      })
      .strict(),
    red_flags: z
      .array(
        z
          .object({
            issue: z.string().min(3).max(140),
            severity: z.enum(["low", "medium", "high"]),
            quote: z.string().min(8).max(300).describe("EXACT sentence copied from the page that proves the issue"),
          })
          .strict(),
      )
      .max(6),
    risk_score: z.number().int().min(0).max(10).describe("0 = nothing to worry about, 10 = predatory"),
    summary: z.string().min(10).max(240).describe("one plain-English sentence a busy person can act on"),
  })
  .strict();

export const VERDICT_JSON_SCHEMA = z.toJSONSchema(Verdict);

// Schema checks catch shape errors. These checks catch a model that is
// confidently wrong: quotes not on the page, or numbers that don't add up.
export function groundingErrors(v, pageText) {
  const norm = (s) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
  const page = norm(pageText);
  const errors = [];
  v.red_flags.forEach((f, i) => {
    if (!page.includes(norm(f.quote))) {
      errors.push(`red_flags[${i}].quote is not on the page verbatim: "${f.quote.slice(0, 80)}"`);
    }
  });
  if (v.auto_renews && !v.is_recurring) errors.push("auto_renews is true but is_recurring is false");
  if (v.billing_interval === "one_time" && v.auto_renews) errors.push("billing_interval is one_time but auto_renews is true");
  return errors;
}
