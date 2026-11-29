const verifiedUserIdCache = new WeakMap<Request, Promise<string | null>>();

export function extractVerifiedBearerUserId(
  req: Request,
  authClient: { auth: { getUser: (token: string) => Promise<{ data?: { user?: { id?: string } }; error?: unknown }> } },
): Promise<string | null> {
  const cached = verifiedUserIdCache.get(req);
  if (cached) return cached;

  const verification = (async () => {
    const authorization = req.headers.get("authorization") || "";
    if (!authorization.startsWith("Bearer ")) return null;

    const token = authorization.slice(7).trim();
    if (!token) return null;

    try {
      const { data, error } = await authClient.auth.getUser(token);
      if (error) return null;
      const userId = data?.user?.id;
      return typeof userId === "string" && userId.length > 0 ? userId : null;
    } catch {
      return null;
    }
  })();

  verifiedUserIdCache.set(req, verification);
  return verification;
}
