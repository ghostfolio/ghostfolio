import type { CookieOptions, Request, Response } from 'express';
import ms from 'ms';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const OAUTH_STATE_COOKIE_NAME = 'oauth_state';

const OAUTH_STATE_COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  path: '/api',
  sameSite: 'lax'
};

export function clearOAuthStateCookie(response: Response) {
  response.clearCookie(OAUTH_STATE_COOKIE_NAME, OAUTH_STATE_COOKIE_OPTIONS);
}

/**
 * Creates the state of an OAuth sign-in: a random secret goes into a cookie of
 * the browser which starts the sign-in, its hash is the state parameter. Only
 * this browser can complete the sign-in (RFC 6749, section 10.12).
 */
export function createOAuthState({
  callbackUrl,
  response
}: {
  callbackUrl: string;
  response?: Response;
}) {
  if (!response) {
    throw new Error('Missing response to set the OAuth state cookie');
  }

  const secret = randomBytes(32).toString('hex');

  response.cookie(OAUTH_STATE_COOKIE_NAME, secret, {
    ...OAUTH_STATE_COOKIE_OPTIONS,
    maxAge: ms('10 minutes'),
    // Browsers do not keep a secure cookie on plain HTTP
    secure: new URL(callbackUrl).protocol === 'https:'
  });

  return getOAuthStateHash(secret);
}

/**
 * Gets the state of the OAuth sign-in which the browser of the request has
 * started.
 */
export function getOAuthState(request: Request): string | undefined {
  const secret: unknown = request.cookies?.[OAUTH_STATE_COOKIE_NAME];

  if (typeof secret !== 'string' || !secret) {
    return undefined;
  }

  return getOAuthStateHash(secret);
}

export function isValidOAuthState({
  actualState,
  expectedState
}: {
  actualState: unknown;
  expectedState?: string;
}) {
  if (typeof actualState !== 'string' || !expectedState) {
    return false;
  }

  const actualStateBuffer = Buffer.from(actualState);
  const expectedStateBuffer = Buffer.from(expectedState);

  return (
    actualStateBuffer.length === expectedStateBuffer.length &&
    timingSafeEqual(actualStateBuffer, expectedStateBuffer)
  );
}

function getOAuthStateHash(secret: string) {
  return createHash('sha256').update(secret).digest('hex');
}
