import { afterEach, describe, expect, it, vi } from "vitest";
import type { Resolver } from "node:dns/promises";
import { checkEmailDomain } from "@/lib/email-domain";
import { handleEmailDomainRequest, inspectEmailDomain } from "../../server/email-domain";

const failure = (code: string) => Object.assign(new Error(code), { code });
const dns = () => ({
  resolveMx: vi.fn().mockResolvedValue([]),
  resolve4: vi.fn().mockResolvedValue([]),
  resolve6: vi.fn().mockResolvedValue([]),
});
const inspect = (resolver: ReturnType<typeof dns>) => inspectEmailDomain("example.com", resolver as unknown as Resolver);

afterEach(() => vi.unstubAllGlobals());

describe("email domain mail records", () => {
  it("accepts an explicit MX route", async () => {
    const resolver = dns();
    resolver.resolveMx.mockResolvedValue([{ priority: 10, exchange: "mail.example.com" }]);
    expect(await inspect(resolver)).toEqual({ status: "valid" });
    expect(resolver.resolve4).not.toHaveBeenCalled();
  });

  it.each(["", "."])("rejects null MX %s without falling back to website addresses", async (exchange) => {
    const resolver = dns();
    resolver.resolveMx.mockResolvedValue([{ priority: 0, exchange }]);
    expect(await inspect(resolver)).toEqual({ status: "invalid", reason: "no-mail" });
    expect(resolver.resolve4).not.toHaveBeenCalled();
  });

  it("rejects nonexistent domains", async () => {
    const resolver = dns();
    resolver.resolveMx.mockRejectedValue(failure("ENOTFOUND"));
    expect(await inspect(resolver)).toEqual({ status: "invalid", reason: "not-found" });
  });

  it("accepts an implicit IPv6 mail route when MX is absent", async () => {
    const resolver = dns();
    resolver.resolveMx.mockRejectedValue(failure("ENODATA"));
    resolver.resolve4.mockRejectedValue(failure("ENODATA"));
    resolver.resolve6.mockResolvedValue(["2001:db8::1"]);
    expect(await inspect(resolver)).toEqual({ status: "valid" });
  });

  it("rejects domains without mail or address records", async () => {
    expect(await inspect(dns())).toEqual({ status: "invalid", reason: "no-mail" });
  });

  it("keeps lookup failures distinct from invalid domains", async () => {
    const resolver = dns();
    resolver.resolveMx.mockRejectedValue(failure("ETIMEOUT"));
    await expect(inspect(resolver)).rejects.toThrow("ETIMEOUT");
    resolver.resolveMx.mockResolvedValue([]);
    resolver.resolve4.mockRejectedValue(failure("ESERVFAIL"));
    await expect(inspect(resolver)).rejects.toThrow("DNS lookup unavailable");
  });

  it.each(["", "localhost", "127.0.0.1", "a@b.com", "https://gmail.com", "a..com", "-bad.com"])(
    "rejects invalid endpoint input %s", async (domain) => {
      const response = await handleEmailDomainRequest(new Request(`http://localhost/api/email-domain?${new URLSearchParams({ domain })}`));
      expect(response.status).toBe(400);
    },
  );

  it("allows only GET", async () => {
    const response = await handleEmailDomainRequest(new Request("http://localhost/api/email-domain", { method: "POST" }));
    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("GET");
  });

  it("sends only the domain to the app API, without cookies or referrer", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ status: "valid" }));
    vi.stubGlobal("fetch", fetchMock);
    const signal = new AbortController().signal;
    expect(await checkEmailDomain("gmail.com", signal)).toEqual({ status: "valid" });
    expect(fetchMock).toHaveBeenCalledWith("/api/email-domain?domain=gmail.com", {
      signal, credentials: "omit", referrerPolicy: "no-referrer",
    });
  });

  it.each([Response.json({ error: "unavailable" }, { status: 503 }), Response.json({ unexpected: true })])(
    "does not accept server errors or malformed replies", async (response) => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
      await expect(checkEmailDomain("gmail.com", new AbortController().signal)).rejects.toThrow();
    },
  );
});
