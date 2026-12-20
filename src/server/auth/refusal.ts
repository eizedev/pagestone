// Why the server refused a token, for the request's log line only (#552). The caller's answer is
// the same for every refusal, so it learns nothing about which check failed. A reason is one of a
// fixed list, never a value from the token: an issuer that is not configured is the caller's text.
import { errors } from "jose";

/** Why a request did not sign in, as the `authReason` field of its line names it. */
export type AuthReason =
  | "no_token"
  | "malformed"
  | "unknown_token"
  | "expired"
  | "unknown_issuer"
  | "audience"
  | "not_yet_valid"
  | "claims"
  | "algorithm"
  | "unknown_key"
  | "signature"
  | "invalid";

/** The reason of an issuer's token that failed a check of jose's `jwtVerify`, from its error. */
export function reasonOf(error: unknown): AuthReason {
  if (error instanceof errors.JWTExpired) return "expired";
  if (error instanceof errors.JWTClaimValidationFailed) {
    if (error.claim === "aud") return "audience";
    return error.claim === "nbf" ? "not_yet_valid" : "claims";
  }
  if (error instanceof errors.JOSEAlgNotAllowed) return "algorithm";
  if (
    error instanceof errors.JWKSNoMatchingKey ||
    error instanceof errors.JWKSMultipleMatchingKeys
  ) {
    return "unknown_key";
  }
  if (error instanceof errors.JWSSignatureVerificationFailed) return "signature";
  if (error instanceof errors.JWTInvalid || error instanceof errors.JWSInvalid) return "malformed";
  return "invalid";
}
