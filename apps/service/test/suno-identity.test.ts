import { generateKeyPair, SignJWT } from "jose";
import { expect, it } from "vitest";
import { sunoIdentity } from "../src/suno-identity.js";

it("verifies Suno's signed subject across clients and rejects wrong clients, keys, audience and expiry", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const other = await generateKeyPair("RS256");
  const now = new Date("2026-12-01T00:00:00Z");
  const mint = (client_id: string, aud = "api.suno.com", sub = "synthetic-subject") =>
    new SignJWT({client_id}).setProtectedHeader({alg:"RS256"}).setSubject(sub).setAudience([aud])
      .setIssuer("https://studio-api-prod.suno.com/api/v2/external/oauth")
      .setExpirationTime(now.getTime()/1000 + 60).sign(privateKey);
  const token = await mint("one");
  const getKey = async () => publicKey;
  const first = await sunoIdentity(token, "one", now, getKey);
  expect(first).toMatch(/^[a-f0-9]{64}$/);
  expect(await sunoIdentity(await mint("two"), "two", now, getKey)).toBe(first);
  expect(await sunoIdentity(await mint("two", undefined, "different"), "two", now, getKey)).not.toBe(first);
  await expect(sunoIdentity(token, "two", now, getKey)).rejects.toThrow();
  await expect(sunoIdentity(token, "one", now, async () => other.publicKey)).rejects.toThrow();
  await expect(sunoIdentity(await mint("one", "wrong"), "one", now, getKey)).rejects.toThrow();
  await expect(sunoIdentity(token, "one", new Date(now.getTime()+61000), getKey)).rejects.toThrow();
});
