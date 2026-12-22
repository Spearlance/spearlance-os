import { eveChannel } from "eve/channels/eve";
import { permits } from "../lib/access";

export default eveChannel({
  auth: async request => {
    if (!(await permits(request, process.env))) return null;
    return {
      attributes: { mode: request.headers.get("x-sales-eve-mode") ?? "" }, authenticator: "sales-worker",
      principalId: "sales-research-dev", principalType: "service",
    };
  },
});
