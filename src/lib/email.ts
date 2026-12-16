import { z } from "zod";

// Checks address syntax, not whether a mailbox exists or who owns it.
export const emailAddressSchema = z.string().trim().max(254, "Email addresses must be 254 characters or fewer.")
  .email("Enter a valid email address, such as name@example.com.");

export function normalizeEmailAddress(email: string) {
  const result = emailAddressSchema.safeParse(email);
  if (!result.success) throw new Error(result.error.issues[0].message);
  return result.data;
}
