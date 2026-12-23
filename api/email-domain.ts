import { handleEmailDomainRequest } from "../server/email-domain";

export async function GET(request: Request) {
  return handleEmailDomainRequest(request);
}
