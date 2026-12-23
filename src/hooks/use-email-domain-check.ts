import { useEffect, useState } from "react";
import { checkEmailDomain, type EmailDomainResult } from "@/lib/email-domain";

type DomainState = EmailDomainResult | { status: "checking" | "unavailable" };

export function useEmailDomainCheck(domain: string) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ domain: string; attempt: number; state: DomainState } | null>(null);

  useEffect(() => {
    if (!domain) return;
    let active = true;
    const controller = new AbortController();
    let timeout: number | undefined;
    const debounce = window.setTimeout(() => {
      timeout = window.setTimeout(() => controller.abort(), 6000);
      void checkEmailDomain(domain, controller.signal).then((state) => {
        if (active) setResult({ domain, attempt, state });
      }).catch(() => {
        if (active) setResult({ domain, attempt, state: { status: "unavailable" } });
      }).finally(() => window.clearTimeout(timeout));
    }, 450);

    return () => {
      active = false;
      window.clearTimeout(debounce);
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [domain, attempt]);

  const state: DomainState | { status: "idle" } = !domain ? { status: "idle" }
    : result?.domain === domain && result.attempt === attempt ? result.state : { status: "checking" };

  return { ...state, retry: () => setAttempt((value) => value + 1) };
}
