import type { CookieOptions, Request, Response } from 'express';

import {
  clearOAuthStateCookie,
  createOAuthState,
  getOAuthState,
  isValidOAuthState,
  OAUTH_STATE_COOKIE_NAME
} from './oauth-state.helper';

describe('OAuth state', () => {
  const callbackUrl = 'https://ghostfol.io/api/auth/google/callback';

  const createRequest = (cookies?: Record<string, unknown>) => {
    return { cookies } as Request;
  };

  const createResponse = () => {
    const clearCookie = jest.fn();
    const cookie = jest.fn<void, [string, string, CookieOptions]>();

    return {
      clearCookie,
      cookie,
      response: { clearCookie, cookie } as unknown as Response
    };
  };

  describe('createOAuthState', () => {
    it('keeps the secret in a cookie and returns its hash as the state', () => {
      const { cookie, response } = createResponse();

      const state = createOAuthState({ callbackUrl, response });

      const [name, secret, options] = cookie.mock.calls[0];

      expect(name).toBe(OAUTH_STATE_COOKIE_NAME);
      expect(options).toMatchObject({
        httpOnly: true,
        path: '/api',
        sameSite: 'lax',
        secure: true
      });
      expect(state).not.toBe(secret);
      expect(
        getOAuthState(createRequest({ [OAUTH_STATE_COOKIE_NAME]: secret }))
      ).toBe(state);
    });

    it('creates a different state for each sign-in', () => {
      const { response } = createResponse();

      expect(createOAuthState({ callbackUrl, response })).not.toBe(
        createOAuthState({ callbackUrl, response })
      );
    });

    it.each([
      ['http://192.168.1.10:3333/api/auth/oidc/callback', false],
      ['https://ghostfol.io/api/auth/google/callback', true],
      ['HTTPS://ghostfol.io/api/auth/oidc/callback', true]
    ])(
      'sets the secure attribute of the cookie for %s to %s',
      (url, expected) => {
        const { cookie, response } = createResponse();

        createOAuthState({ callbackUrl: url, response });

        expect(cookie.mock.calls[0][2].secure).toBe(expected);
      }
    );

    it('throws an error without a response', () => {
      expect(() => {
        return createOAuthState({ callbackUrl, response: undefined });
      }).toThrow();
    });
  });

  describe('getOAuthState', () => {
    it.each([
      ['no cookies', undefined],
      ['no state cookie', {}],
      ['an empty state cookie', { [OAUTH_STATE_COOKIE_NAME]: '' }],
      ['a state cookie which is no string', { [OAUTH_STATE_COOKIE_NAME]: {} }]
    ])('returns undefined for a request with %s', (_, cookies) => {
      expect(getOAuthState(createRequest(cookies))).toBeUndefined();
    });
  });

  describe('isValidOAuthState', () => {
    const { cookie, response } = createResponse();

    const state = createOAuthState({ callbackUrl, response });
    const stateOfOtherBrowser = createOAuthState({ callbackUrl, response });

    const secret = cookie.mock.calls[0][1];

    const expectedState = getOAuthState(
      createRequest({ [OAUTH_STATE_COOKIE_NAME]: secret })
    );

    it('accepts the state of the same browser', () => {
      expect(isValidOAuthState({ actualState: state, expectedState })).toBe(
        true
      );
    });

    it.each([
      ['the state of another browser', stateOfOtherBrowser],
      ['a state with a different length', state.slice(1)],
      ['a state which is no string', [state]],
      ['no state', undefined]
    ])('rejects %s', (_, actualState) => {
      expect(isValidOAuthState({ actualState, expectedState })).toBe(false);
    });

    it('rejects a state without the cookie of the browser', () => {
      expect(
        isValidOAuthState({ actualState: state, expectedState: undefined })
      ).toBe(false);
    });
  });

  describe('clearOAuthStateCookie', () => {
    it('clears the cookie on the same path', () => {
      const { clearCookie, response } = createResponse();

      clearOAuthStateCookie(response);

      expect(clearCookie).toHaveBeenCalledWith(
        OAUTH_STATE_COOKIE_NAME,
        expect.objectContaining({ path: '/api' })
      );
    });
  });
});
