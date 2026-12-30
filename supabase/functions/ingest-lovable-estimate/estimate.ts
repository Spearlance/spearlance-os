type Fields = Record<string, string>;
const slug = (value = "") => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

// An LP identifies the intake system, not how a visitor arrived.
export function channel(fields: Fields) {
  const source = slug(fields.utm_source);
  const medium = slug(fields.utm_medium);
  if ([fields.gclid, fields.gbraid, fields.wbraid].some(v => v?.trim())) return "google_ads";
  if (["email", "e_mail", "newsletter"].includes(medium) || ["email","newsletter","mailchimp","klaviyo"].includes(source)) return "email";
  if (medium === "referral") return "referral";
  if (["sms","text"].includes(medium)) return "sms";
  if (["organic","organic_search","seo"].includes(medium)) return "organic";
  if (["social","organic_social","social_organic"].includes(medium)) return "organic_social";
  const paid = /^(cpc|ppc|paid|paid_search|paid_social|social_paid|paidsocial|paidsearch|sem|cpm|cpa|display|retargeting|paid_video)$/.test(medium);
  if (["google_ads","googleads","adwords"].includes(source) ||
      (paid && ["google","google_search","google_display","youtube"].includes(source))) return "google_ads";
  if (["microsoft_ads","bing_ads"].includes(source) ||
      (paid && ["bing","microsoft","msn"].includes(source))) return "microsoft_ads";
  if (["facebook_ads","instagram_ads","meta_ads","fb_ads"].includes(source) ||
      (paid && ["facebook","instagram","fb","ig","meta","facebook_com","instagram_com"].includes(source))) return "facebook_ads";
  if (["linkedin","tiktok","pinterest","reddit","snapchat","twitter","x"].includes(source) && paid) return source + "_ads";
  if (["direct","none"].includes(medium) || source === "direct") return "direct";
  // Do not present arbitrary customer-provided text, possibly contact data,
  // in a public channel breakdown. Keep the original UTMs on the private lead.
  if (paid) return medium.includes("social") ? "paid_social" : "other_paid";
  if (["facebook","instagram","google","bing","linkedin","tiktok","youtube"].includes(source)) return source;
  return "unattributed";
}

export function mapEstimate(input: unknown, now = Date.now()) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  if (raw.is_test || raw.test || raw.website) return null;
  const f: Fields = {};
  for (const key of ["submission_id","created_at","first_name","phone","email","project_type","project_notes",
      "project_zip","surface","page_variant","forward_status","utm_source","utm_medium","utm_campaign",
      "utm_term","utm_content","gclid","gbraid","wbraid","campaign_id","ad_group_id"]) {
    const value = raw[key] ?? "";
    if (typeof value !== "string" || value.length > (key === "project_notes" ? 2000 : 512)) return null;
    f[key] = value.trim();
  }
  const arrived = Date.parse(f.created_at);
  if (!Number.isFinite(arrived) || arrived < Date.UTC(2000,0,1) || arrived > now + 300000 ||
      !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(f.submission_id) ||
      !["forwarded","failed","pending"].includes(f.forward_status) ||
      !["vuba","resurfacing"].includes(f.page_variant) || !f.first_name || f.first_name.length > 80 ||
      !/^\+1\d{10}$/.test(f.phone) || !/^\d{5}$/.test(f.project_zip) || !f.project_type) return null;
  const message = [
    "Project: " + f.project_type, "ZIP: " + f.project_zip, f.project_notes,
    f.forward_status !== "forwarded" && "Check CRM delivery",
  ].filter(Boolean).join("\n");
  return {
    submission_id: f.submission_id, page_variant: f.page_variant,
    name: f.first_name, phone: f.phone, email: f.email || null, message,
    occurred_at: f.created_at, channel: channel(f), gclid: f.gclid || null,
    utm_source: f.utm_source || null, utm_medium: f.utm_medium || null,
    utm_campaign: f.utm_campaign || f.campaign_id || null, utm_term: f.utm_term || null,
    utm_content: f.utm_content || null,
  };
}

type Save = (hash: string, lead: NonNullable<ReturnType<typeof mapEstimate>>) => Promise<string>;
const reply = (status: number) => Response.json({ ok: status === 200 }, {status, headers: {"Cache-Control":"no-store"}});

export async function receive(req: Request, save: Save): Promise<Response> {
  if (req.method !== "POST") return reply(405);
  const token = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) return reply(401);
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return reply(415);
  const size = Number(req.headers.get("content-length"));
  if (!Number.isFinite(size) || size > 65536) return reply(413);
  let raw: unknown;
  try {
    const reader = req.body?.getReader();
    if (!reader) return reply(400);
    const decoder = new TextDecoder();
    let bytes = 0, body = "";
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 65536) { await reader.cancel(); return reply(413); }
      body += decoder.decode(value, {stream:true});
    }
    raw = JSON.parse(body + decoder.decode());
  } catch { return reply(400); }
  const lead = mapEstimate(raw);
  if (!lead) return reply(422);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  try {
    const action = await save(Array.from(hash, v => v.toString(16).padStart(2,"0")).join(""), lead);
    if (action === "unauthorized") return reply(401);
    return reply(action === "inserted" || action === "duplicate" ? 200 : 503);
  } catch { return reply(503); }
}
