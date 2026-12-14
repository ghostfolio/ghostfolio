import { Logger } from '@nestjs/common';
import type { Request } from 'express';
import type { StateStore } from 'passport-oauth2';

import { OAuthStateStoreMeta } from './interfaces/interfaces';
import {
  createOAuthState,
  getOAuthState,
  isValidOAuthState
} from './oauth-state.helper';

/**
 * State store for the Google authentication: binds the state to the browser
 * which starts the sign-in with a cookie, without a server-side session.
 *
 * Passport calls the methods with the metadata of the request. The metadata
 * is `unknown` and the callbacks are optional only for the `StateStore` type
 * of passport-oauth2, which declares the methods with and without the metadata
 * as overloads.
 */
export class GoogleStateStore implements StateStore {
  private readonly logger = new Logger(GoogleStateStore.name);

  /**
   * Store request state.
   */
  public store(
    request: Request,
    meta: unknown,
    callback?: (error: Error | null, state?: string) => void
  ) {
    try {
      const state = createOAuthState({
        callbackUrl: (meta as OAuthStateStoreMeta).callbackURL,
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
      this.logger.warn(
        'The OAuth state cookie is missing or does not match. Start the sign-in on the host name of the callback URL.'
      );

      callback?.(null, false, { message: 'Invalid OAuth state parameter' });
    }
  }
}
