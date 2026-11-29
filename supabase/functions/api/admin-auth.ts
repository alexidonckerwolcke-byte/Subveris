export function isAdminRequest(req: Request, expectedSecret: string | null | undefined): boolean {
  const expected = expectedSecret?.trim() ?? "";
  const provided = req.headers.get("x-api-key")?.trim() ?? "";
  if (!expected || !provided) return false;

  const expectedBytes = new TextEncoder().encode(expected);
  const providedBytes = new TextEncoder().encode(provided);
  if (expectedBytes.length !== providedBytes.length) return false;

  let difference = 0;
  for (let index = 0; index < expectedBytes.length; index += 1) {
    difference |= expectedBytes[index] ^ providedBytes[index];
  }
  return difference === 0;
}
