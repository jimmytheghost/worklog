import { createHash } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

const issuer = "https://studio-api-prod.suno.com/api/v2/external/oauth";
const keys = createRemoteJWKSet(new URL(issuer + "/.well-known/jwks.json"));

// Only an issuer-signed, audience- and client-bound subject can join ledgers.
// Names and handles are changeable. No identifier or token enters a feed.
export async function sunoIdentity(token: string, clientId: string, now: Date, getKey: JWTVerifyGetKey = keys) {
  const { payload } = await jwtVerify(token, getKey, {
    issuer, audience: "api.suno.com", algorithms: ["RS256"], currentDate: now,
    requiredClaims: ["sub", "exp", "client_id"],
  });
  if (!payload.sub?.trim() || payload.client_id !== clientId) throw new Error("Suno account mismatch");
  return createHash("sha256").update("worklog-suno-v1:" + payload.sub).digest("hex");
}
