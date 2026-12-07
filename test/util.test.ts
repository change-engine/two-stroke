import { SignJWT, exportJWK, generateKeyPair } from "jose";
import { jwkVerifyMulti, pbkdfVerify } from "../src/util";

// Hashes of "secret" in the v01 layout, from Python's hashlib, all with the salt 00 ff 80 01 10 20 40 7f c8 00 00 09 0a 0d fa fb
const hashes = {
  // 01 86 a0
  100_000: "djAxAP+AARAgQH/IAAAJCg36+wGGoG4yQZsfAwaMqCcWN/aXLSBl6x3xm3M5/5ZaaIZ0DWSv",
  // 00 10 00, which read as 256 when each byte was turned to hex unpadded
  4096: "djAxAP+AARAgQH/IAAAJCg36+wAQAJsqF5U4TxUNdjko2rIOTPB8xHt2sD7am24raFT2Tt0P",
  // 01 00 01, which read as 257 the same way
  65_537: "djAxAP+AARAgQH/IAAAJCg36+wEAAcvjjXMtf63E0lP8NJzoE0sj3FC+wSBl7qk7buDJ9ZR1",
};

describe("pbkdfVerify", () => {
  it.each(Object.entries(hashes))("accepts the password at %s iterations", async (_, hash) => {
    await expect(pbkdfVerify(hash, "secret")).resolves.toBe(true);
  });

  it.each(Object.entries(hashes))("rejects a wrong password at %s iterations", async (_, hash) => {
    await expect(pbkdfVerify(hash, "Secret")).resolves.toBe(false);
  });

  it("rejects a hash whose key has been changed", async () => {
    const tampered = `${hashes[100_000].slice(0, -2)}vw`;

    await expect(pbkdfVerify(tampered, "secret")).resolves.toBe(false);
  });

  it.each([
    ["shorter", hashes[100_000].slice(0, -4)],
    ["longer", `${hashes[100_000]}AAAA`],
    [
      "with 0 iterations",
      "djAxAP+AARAgQH/IAAAJCg36+wAAAG4yQZsfAwaMqCcWN/aXLSBl6x3xm3M5/5ZaaIZ0DWSv",
    ],
  ])("throws on a hash %s", async (_, hash) => {
    await expect(pbkdfVerify(hash, "secret")).rejects.toThrow("Malformed PBKDF2 hash");
  });
});

describe("jwkVerifyMulti", () => {
  const ISSUER = "https://issuer.example",
    AUDIENCE = "https://audience.example",
    signed = async (alg: string, kid: string) => {
      const { publicKey, privateKey } = await generateKeyPair(alg, { extractable: true }),
        jwk = { ...(await exportJWK(publicKey)), kid, alg, use: "sig" },
        token = await new SignJWT({ role: "dashboard" })
          .setProtectedHeader({ alg, kid })
          .setIssuer(ISSUER)
          .setAudience(AUDIENCE)
          .setIssuedAt()
          .setExpirationTime("5m")
          .sign(privateKey);
      return { jwk, token };
    };

  it.each(["ES256", "ES384", "ML-DSA-87"])(
    "accepts a %s token from a local key set",
    async (alg) => {
      const { jwk, token } = await signed(alg, "c66c3682-c581-4586-b376-355355e6f2f8");

      await expect(
        jwkVerifyMulti(token, { [ISSUER]: { keys: [jwk] } }, [AUDIENCE]),
      ).resolves.toMatchObject({ role: "dashboard", iss: ISSUER });
    },
  );

  it("rejects an EdDSA token, even from a key in the set", async () => {
    const { jwk, token } = await signed("EdDSA", "listed");

    await expect(jwkVerifyMulti(token, { [ISSUER]: { keys: [jwk] } }, [AUDIENCE])).rejects.toThrow(
      '"alg" (Algorithm) Header Parameter value not allowed',
    );
  });

  it("rejects an ES384 token whose key is not in the set", async () => {
    const listed = await signed("ES384", "listed"),
      unlisted = await signed("ES384", "listed");

    await expect(
      jwkVerifyMulti(unlisted.token, { [ISSUER]: { keys: [listed.jwk] } }, [AUDIENCE]),
    ).rejects.toThrow("signature verification failed");
  });
});
