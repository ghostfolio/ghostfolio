import type { CookieOptions, Request, Response } from 'express';

import { OAUTH_STATE_COOKIE_NAME } from './oauth-state.helper';
import { OidcStateStore } from './oidc-state.store';

describe('OidcStateStore', () => {
  const appState = { returnTo: '/' };
  const ctx = { nonce: 'nonce' };

  let stateStore: OidcStateStore;

  beforeEach(() => {
    stateStore = new OidcStateStore({
      callbackUrl: 'https://ghostfol.io/api/auth/oidc/callback'
    });
  });

  /**
   * Starts a sign-in and returns the handle and the cookies of the browser
   */
  const startSignIn = () => {
    const cookie = jest.fn<void, [string, string, CookieOptions]>();
    const storeCallback = jest.fn();

    stateStore.store(
      { res: { cookie } as unknown as Response } as Request,
      ctx,
      appState,
      undefined,
      storeCallback
    );

    const [, secret] = cookie.mock.calls[0];
    const [, handle] = storeCallback.mock.calls[0] as [null, string];

    return {
      handle,
      cookies: { [OAUTH_STATE_COOKIE_NAME]: secret }
    };
  };

  it('restores the context of the sign-in in the same browser once', () => {
    const { cookies, handle } = startSignIn();
    const verifyCallback = jest.fn();

    stateStore.verify({ cookies } as Request, handle, verifyCallback);
    stateStore.verify({ cookies } as Request, handle, verifyCallback);

    expect(verifyCallback).toHaveBeenNthCalledWith(1, null, ctx, appState);
    expect(verifyCallback).toHaveBeenNthCalledWith(
      2,
      expect.any(Error),
      undefined,
      undefined
    );
  });

  it.each([
    [
      'without a state cookie',
      () => {
        return {};
      }
    ],
    [
      'with the state cookie of another sign-in',
      () => {
        return startSignIn().cookies;
      }
    ]
  ])('rejects the state in a browser %s', (_, getCookies) => {
    // The attacker starts a sign-in and sends the callback URL to the victim
    const { handle } = startSignIn();
    const verifyCallback = jest.fn();

    stateStore.verify(
      { cookies: getCookies() } as Request,
      handle,
      verifyCallback
    );

    expect(verifyCallback).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Invalid OIDC state parameter' }),
      undefined,
      undefined
    );
  });
});
