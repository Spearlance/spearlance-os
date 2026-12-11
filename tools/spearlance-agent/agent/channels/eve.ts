import { timingSafeEqual } from "node:crypto";
import { type AuthFn, extractBearerToken, localDev } from "eve/channels/auth";
import { eveChannel } from "eve/channels/eve";

// Proof of concept access: one shared bearer secret for the built server, and
// open localhost for `eve dev`. A real deployment replaces this with staff
// sign-in (SpearlanceOS / Supabase Auth JWT) so every turn has a named caller.
function pocBearer(): AuthFn<Request> {
  return async (request) => {
    const expected = process.env.POC_BEARER;
    const given = extractBearerToken(request.headers.get("authorization"));
    if (!expected || !given) return null;
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    return { attributes: {}, authenticator: "poc-bearer", principalId: "poc-operator", principalType: "user" };
  };
}

export default eveChannel({ auth: [pocBearer(), localDev()] });
