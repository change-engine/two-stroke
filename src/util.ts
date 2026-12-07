import {
  type FlattenedJWSInput,
  type JSONWebKeySet,
  type JWSHeaderParameters,
  createLocalJWKSet,
  createRemoteJWKSet,
  decodeJwt,
  jwtVerify,
} from "jose";

// Workers adds timingSafeEqual to Web Crypto, which the DOM lib's SubtleCrypto does not have. A
// global `interface SubtleCrypto` augmentation would reach apps that already merge one into the
// Workers `class SubtleCrypto`, and a second merge is a duplicate identifier (TS2300). Widen the
// type at the call instead, so nothing is added to the global scope.
type SubtleCryptoWithTimingSafeEqual = typeof crypto.subtle & {
  timingSafeEqual: (a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView) => boolean;
};

// The hash, in base64, is 54 bytes: a 3-byte version ("v01"), a 16-byte salt, the iterations as 3
// big-endian bytes, then the 32-byte PBKDF2-HMAC-SHA256 key.
export async function pbkdfVerify(key: string, password: string) {
  const hash = Uint8Array.from(atob(key), (ch) => ch.charCodeAt(0));
  const iterations = hash.length === 54 ? new DataView(hash.buffer).getUint32(18) & 0xff_ff_ff : 0;
  if (iterations === 0) throw new Error("Malformed PBKDF2 hash");
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: hash.subarray(3, 19), iterations },
    await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, [
      "deriveBits",
    ]),
    256,
  );
  return (crypto.subtle as SubtleCryptoWithTimingSafeEqual).timingSafeEqual(
    derived,
    hash.subarray(22),
  );
}

export async function jwkVerifyMulti<J>(
  token: string,
  issuers: Record<string, JSONWebKeySet | true>,
  audiences: string[],
) {
  const unverifiedClaims = decodeJwt(token);
  if (!unverifiedClaims.iss) throw new Error("Invalid");
  const issuer = issuers[unverifiedClaims.iss];
  if (!issuer) throw new Error("Invalid");

  let JWKS: (
    protectedHeader?: JWSHeaderParameters,
    token?: FlattenedJWSInput,
  ) => Promise<CryptoKey>;

  if (issuer === true) {
    // OIDC
    const oidcRequest = await fetch(
      `${unverifiedClaims.iss}${unverifiedClaims.iss.endsWith("/") ? "" : "/"}.well-known/openid-configuration`,
    );
    const oidc = await oidcRequest.json<{ jwks_uri: string }>();
    JWKS = createRemoteJWKSet(new URL(oidc.jwks_uri));
  } else {
    JWKS = createLocalJWKSet(issuer);
  }

  const claims = (
    await jwtVerify<J>(token ?? "", JWKS, {
      // RS256 for OIDC issuers such as Auth0, and ES256 for issuers that still sign with it.
      // ES384 and ML-DSA-87 (FIPS 204) are CNSA's signatures: ECDSA on P-384 from 1.0, and the
      // quantum-resistant ML-DSA from 2.0. EdDSA is absent because it was never deployed.
      algorithms: ["RS256", "ES256", "ES384", "ML-DSA-87"],
      audience: audiences,
    })
  ).payload;
  if (!claims) {
    throw new Error("Invalid");
  }
  return claims;
}
