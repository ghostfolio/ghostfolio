import type { Request } from 'express';
import ms from 'ms';
import type {
  SessionStore,
  SessionStoreCallback,
  SessionStoreContext,
  SessionVerifyCallback
} from 'passport-openidconnect';

import {
  createOAuthState,
  getOAuthState,
  isValidOAuthState
} from './oauth-state.helper';

/**
 * Custom state store for OIDC authentication that doesn't rely on express-session.
 * This store manages OAuth2 state parameters in memory with automatic cleanup.
 * A cookie binds the state to the browser which starts the sign-in.
 */
export class OidcStateStore implements SessionStore {
  private readonly STATE_EXPIRY_MS = ms('10 minutes');

  private readonly callbackUrl: string;

  private stateMap = new Map<
    string,
    {
      appState?: unknown;
      ctx: SessionStoreContext;
      meta?: unknown;
      timestamp: number;
    }
  >();

  public constructor({ callbackUrl }: { callbackUrl: string }) {
    this.callbackUrl = callbackUrl;
  }

  /**
   * Store request state.
   */
  public store(
    request: Request,
    ctx: SessionStoreContext,
    appState: unknown,
    meta: unknown,
    callback: SessionStoreCallback
  ) {
    try {
      // Generate a unique handle for this state and bind it to the browser
      const handle = createOAuthState({
        callbackUrl: this.callbackUrl,
        response: request.res
      });

      this.stateMap.set(handle, {
        appState,
        ctx,
        meta,
        timestamp: Date.now()
      });

      // Clean up expired states
      this.cleanup();

      callback(null, handle);
    } catch (error) {
      callback(error as Error);
    }
  }

  /**
   * Verify request state.
   */
  public verify(
    request: Request,
    handle: string,
    callback: SessionVerifyCallback
  ) {
    try {
      if (
        !isValidOAuthState({
          actualState: handle,
          expectedState: getOAuthState(request)
        })
      ) {
        // A missing or wrong state cookie is no server error: reject the
        // sign-in (403), the same as for Google
        return callback(null, false, {
          message: 'Invalid OIDC state parameter'
        });
      }

      const data = this.stateMap.get(handle);

      if (!data) {
        return callback(
          new Error('Invalid OIDC state parameter'),
          undefined,
          undefined
        );
      }

      if (Date.now() - data.timestamp > this.STATE_EXPIRY_MS) {
        this.stateMap.delete(handle);
        return callback(
          new Error('OIDC state has expired, please try again'),
          undefined,
          undefined
        );
      }

      // Remove state after verification (one-time use)
      this.stateMap.delete(handle);

      callback(null, data.ctx, data.appState);
    } catch (error) {
      callback(error as Error);
    }
  }

  /**
   * Clean up expired states
   */
  private cleanup() {
    const now = Date.now();
    const expiredKeys: string[] = [];

    for (const [key, value] of this.stateMap.entries()) {
      if (now - value.timestamp > this.STATE_EXPIRY_MS) {
        expiredKeys.push(key);
      }
    }

    for (const key of expiredKeys) {
      this.stateMap.delete(key);
    }
  }
}
