import type { Request } from 'express';
import type { StateStore } from 'passport-oauth2';

import {
  createOAuthState,
  getOAuthState,
  isValidOAuthState
} from './oauth-state.helper';

/**
 * State store for the Google authentication: binds the state to the browser
 * which starts the sign-in with a cookie, without a server-side session.
 *
 * Passport calls the methods with the metadata of the request. The callbacks
 * are optional only for the `StateStore` type of passport-oauth2, which
 * declares the methods with and without the metadata as overloads.
 */
export class GoogleStateStore implements StateStore {
  private readonly callbackUrl: string;

  public constructor({ callbackUrl }: { callbackUrl: string }) {
    this.callbackUrl = callbackUrl;
  }

  /**
   * Store request state.
   */
  public store(
    request: Request,
    _meta: unknown,
    callback?: (error: Error | null, state?: string) => void
  ) {
    try {
      const state = createOAuthState({
        callbackUrl: this.callbackUrl,
        response: request.res
      });

      callback?.(null, state);
    } catch (error) {
      callback?.(error as Error);
    }
  }

  /**
   * Verify request state.
   */
  public verify(
    request: Request,
    state: string,
    _meta: unknown,
    callback?: (
      error: Error | null,
      ok: boolean,
      info?: { message: string }
    ) => void
  ) {
    if (
      isValidOAuthState({
        actualState: state,
        expectedState: getOAuthState(request)
      })
    ) {
      callback?.(null, true);
    } else {
      callback?.(null, false, { message: 'Invalid OAuth state parameter' });
    }
  }
}
