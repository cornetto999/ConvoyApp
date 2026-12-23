import { z } from "zod";

const resultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("valid") }),
  z.object({ status: z.literal("invalid"), reason: z.enum(["not-found", "no-mail"]) }),
]);

export type EmailDomainResult = z.infer<typeof resultSchema>;

// Send only the domain. The server checks DNS without contacting the inbox.
export async function checkEmailDomain(domain: string, signal: AbortSignal): Promise<EmailDomainResult> {
  const query = new URLSearchParams({ domain });
  const response = await fetch(`/api/email-domain?${query}`, {
    signal, credentials: "omit", referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error("DNS lookup unavailable");
  return resultSchema.parse(await response.json());
}
