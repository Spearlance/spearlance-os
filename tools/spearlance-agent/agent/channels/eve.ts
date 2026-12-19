import { timingSafeEqual } from "node:crypto";
import { type AuthFn, extractBearerToken } from "eve/channels/auth";
import { eveChannel } from "eve/channels/eve";
import { principal } from "../lib/app-scope";
import { fulfillmentTarget } from "../lib/environment";

// Only the relay may assert a user and scope. The stable principal also
// separates Eve's native session membership across users and accounts.
const relay: AuthFn<Request> = async (request) => {
  const expected = process.env.POC_BEARER;
  const given = extractBearerToken(request.headers.get("authorization"));
  if (!expected || !given) return null;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const user = request.headers.get("x-eve-user");
  const scope = request.headers.get("x-eve-scope");
  if (!user || !scope || request.headers.get("x-eve-project") !== fulfillmentTarget().ref) return null;
  try {
    const decision = request.headers.get("x-eve-decision");
    return { attributes: { user, scope, ...(decision ? { decision } : {}) }, authenticator: "spearlance-relay",
      principalId: principal(user, scope), principalType: "user" };
  } catch { return null; }
};

export default eveChannel({ auth: [relay] });
