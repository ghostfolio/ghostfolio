import { Logger } from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';

import { GoogleStateStore } from './google-state.store';
import { OAUTH_STATE_COOKIE_NAME } from './oauth-state.helper';

describe('GoogleStateStore', () => {
  const meta = { callbackURL: 'https://ghostfol.io/api/auth/google/callback' };
  const stateStore = new GoogleStateStore();

  afterEach(() => {
    jest.restoreAllMocks();
  });

  /**
   * Starts a sign-in and returns the state and the cookies of the browser
   */
  const startSignIn = () => {
    const cookie = jest.fn<void, [string, string, CookieOptions]>();
    const storeCallback = jest.fn();

    stateStore.store(
      { res: { cookie } as unknown as Response } as Request,
      meta,
      storeCallback
    );

    const [, secret] = cookie.mock.calls[0];
    const [, state] = storeCallback.mock.calls[0] as [null, string];

    return {
      state,
      cookies: { [OAUTH_STATE_COOKIE_NAME]: secret }
    };
  };

  it('has the arities which passport-oauth2 calls with the metadata', () => {
    expect(stateStore.store.length).toBe(3);
    expect(stateStore.verify.length).toBe(4);
  });

  it('accepts the state of the same browser', () => {
    const { cookies, state } = startSignIn();
    const verifyCallback = jest.fn();

    stateStore.verify({ cookies } as Request, state, {}, verifyCallback);

    expect(verifyCallback).toHaveBeenCalledWith(null, true);
  });

  it.each([
    ['without a state cookie', {}],
    ['with the state cookie of another sign-in', startSignIn().cookies]
  ])('rejects the state in a browser %s', (_, cookies) => {
    // The attacker starts a sign-in and sends the callback URL to the victim
    const { state } = startSignIn();
    const verifyCallback = jest.fn();
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    stateStore.verify({ cookies } as Request, state, {}, verifyCallback);

    expect(verifyCallback).toHaveBeenCalledWith(null, false, {
      message: 'Invalid OAuth state parameter'
    });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('returns an error if the cookie cannot be set', () => {
    const storeCallback = jest.fn();

    stateStore.store({} as Request, meta, storeCallback);

    expect(storeCallback).toHaveBeenCalledWith(expect.any(Error));
  });
});
