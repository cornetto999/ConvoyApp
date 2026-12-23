import { Resolver } from "node:dns/promises";

type DnsResolver = Pick<Resolver, "resolveMx" | "resolve4" | "resolve6">;
const errorCode = (error: unknown) => (error as NodeJS.ErrnoException)?.code;

export async function inspectEmailDomain(domain: string, resolver: DnsResolver) {
  let records: Awaited<ReturnType<Resolver["resolveMx"]>>;
  try {
    records = await resolver.resolveMx(domain);
  } catch (error) {
    if (errorCode(error) === "ENOTFOUND") return { status: "invalid", reason: "not-found" };
    if (errorCode(error) !== "ENODATA") throw error;
    records = [];
  }
  if (records.length) {
    // A null MX explicitly announces that this domain accepts no mail.
    return records.some(({ exchange }) => exchange === "" || exchange === ".")
      ? { status: "invalid", reason: "no-mail" } : { status: "valid" };
  }
  // SMTP permits an implicit mail route via A/AAAA when there is no MX.
  const addresses = await Promise.allSettled([resolver.resolve4(domain), resolver.resolve6(domain)]);
  if (addresses.some((result) => result.status === "fulfilled" && result.value.length > 0)) {
    return { status: "valid" };
  }
  if (addresses.some((result) => result.status === "rejected"
    && !["ENODATA", "ENOTFOUND"].includes(errorCode(result.reason) ?? ""))) {
    throw new Error("DNS lookup unavailable");
  }
  return { status: "invalid", reason: "no-mail" };
}

export async function handleEmailDomainRequest(request: Request) {
  if (request.method !== "GET") {
    return Response.json({ error: "Method not allowed" }, { status: 405, headers: { Allow: "GET" } });
  }
  const domain = new URL(request.url).searchParams.get("domain")?.toLowerCase() ?? "";
  const labels = domain.split(".");
  if (domain.length > 253 || labels.length < 2
    || labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
    || !/[a-z]/.test(labels[labels.length - 1])) {
    return Response.json({ error: "Invalid domain" }, { status: 400 });
  }
  const resolver = new Resolver({ timeout: 1500, tries: 1 });
  const timeout = setTimeout(() => resolver.cancel(), 4500);
  try {
    const result = await inspectEmailDomain(domain, resolver);
    return Response.json(result, { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } });
  } catch {
    return Response.json({ error: "DNS lookup unavailable" }, {
      status: 503, headers: { "Cache-Control": "no-store" },
    });
  } finally {
    clearTimeout(timeout);
    resolver.cancel();
  }
}
