const accountId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function pulseAccountId(value?: string | null) {
  return value && accountId.test(value) ? value.toLowerCase() : null;
}

// Never accept an arbitrary redirect destination from a login link.
export function afterLogin(search: string) {
  const params = new URLSearchParams(search);
  if (params.get("after") === "instantly") return "/sales?view=instantly";
  const id = pulseAccountId(params.get("client"));
  return params.get("after") === "pulse" && id ? "/pulse/" + id : "/";
}

export function pulseSlug(value?: string | null) {
  if (!value || !/^[a-z][a-z0-9-]{1,47}$/i.test(value) || pulseAccountId(value)) return null;
  return value.toLowerCase();
}
