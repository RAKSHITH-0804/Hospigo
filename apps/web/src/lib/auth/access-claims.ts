/**
 * Reads claims out of the staff access token WITHOUT verifying it.
 *
 * Used only for the stale-tab branch guard (compare page branch vs cookie) and to
 * skip that guard for HQ sessions (no branch). Never trusted for access: the API
 * verifies the token and decides.
 */
function readAccessPayload(token: string): Record<string, unknown> | null {
  const payload = token.split('.')[1];
  if (!payload) {
    return null;
  }
  try {
    const json: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (json && typeof json === 'object' && !Array.isArray(json)) {
      return json as Record<string, unknown>;
    }
  } catch {
    // Not a JWT we can read.
  }
  return null;
}

export function readBranchIdFromAccessToken(token: string): string | undefined {
  const json = readAccessPayload(token);
  const branchId = json?.branchId;
  if (typeof branchId === 'string' && branchId.length > 0) {
    return branchId;
  }
  return undefined;
}

/** HQ access tokens have no branch; the stale-tab guard must not block their writes. */
export function isHqAccessTokenUnverified(token: string): boolean {
  const tokenType = readAccessPayload(token)?.tokenType;
  return tokenType === 'HQ' || tokenType === 'CHANGE_PASSWORD_HQ';
}
