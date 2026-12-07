import {
  KEY_OAUTH_RETURN_URL,
  OAuthReturnUrlService
} from './oauth-return-url.service';

describe('OAuthReturnUrlService', () => {
  let service: OAuthReturnUrlService;

  beforeEach(() => {
    window.sessionStorage.clear();
    service = new OAuthReturnUrlService();
  });

  it('validates only /oauth/authorize paths with optional query string', () => {
    expect(service.isValid('/oauth/authorize')).toBe(true);
    expect(
      service.isValid(
        '/oauth/authorize?client_id=https://client.example.com/client.json&state=123'
      )
    ).toBe(true);

    expect(service.isValid('/')).toBe(false);
    expect(service.isValid('/home')).toBe(false);
    expect(service.isValid('//evil.example.com/oauth/authorize')).toBe(false);
    expect(service.isValid('https://evil.example.com/oauth/authorize')).toBe(
      false
    );
    expect(service.isValid('/oauth/authorize/extra')).toBe(false);
    expect(service.isValid('/oauth/authorize;x=1')).toBe(false);
    expect(service.isValid('')).toBe(false);
    expect(service.isValid(null)).toBe(false);
  });

  it('saves and consumes a valid return URL once', () => {
    const returnUrl =
      '/oauth/authorize?client_id=https://client.example.com/client.json';

    service.save(returnUrl);

    expect(window.sessionStorage.getItem(KEY_OAUTH_RETURN_URL)).toBe(returnUrl);
    expect(service.consume()).toBe(returnUrl);
    expect(service.consume()).toBeNull();
  });

  it('ignores invalid return URLs when saving', () => {
    service.save('/home');

    expect(window.sessionStorage.getItem(KEY_OAUTH_RETURN_URL)).toBeNull();
  });

  it('returns null and clears tampered sessionStorage values on consume', () => {
    window.sessionStorage.setItem(
      KEY_OAUTH_RETURN_URL,
      'https://evil.example.com/phish'
    );

    expect(service.consume()).toBeNull();
    expect(window.sessionStorage.getItem(KEY_OAUTH_RETURN_URL)).toBeNull();
  });
});
