export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

/** Lifetime of the magic sign-in link: expires the token (`AuthService`) and is stated to the user in the email. */
export const LOGIN_LINK_TTL_MINUTES = 15;

/** Session JWT signature algorithm (HMAC-SHA-256), pinned for signing and verification. */
export const SESSION_JWT_ALGORITHM = 'HS256';
