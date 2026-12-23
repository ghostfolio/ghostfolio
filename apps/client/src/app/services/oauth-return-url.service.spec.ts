import {
  KEY_OAUTH_RETURN_URL,
  OAUTH_RETURN_URL_TTL_MS,
  OAuthReturnUrlService
} from './oauth-return-url.service';

describe('OAuthReturnUrlService', () => {
  let service: OAuthReturnUrlService;

  beforeEach(() => {
    window.sessionStorage.clear();
    service = new OAuthReturnUrlService();
  });

  afterEach(() => {
    jest.restoreAllMocks();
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

    const stored = JSON.parse(
      window.sessionStorage.getItem(KEY_OAUTH_RETURN_URL) ?? '{}'
    );

    expect(stored.url).toBe(returnUrl);
    expect(typeof stored.createdAt).toBe('number');
    expect(service.consume()).toBe(returnUrl);
    expect(service.consume()).toBeNull();
  });

  it('ignores invalid return URLs when saving', () => {
    service.save('/home');

    expect(window.sessionStorage.getItem(KEY_OAUTH_RETURN_URL)).toBeNull();
  });

  it('clears a stored return URL when saving an invalid URL', () => {
    service.save(
      '/oauth/authorize?client_id=https://client.example.com/client.json'
    );
    service.save('/');

    expect(window.sessionStorage.getItem(KEY_OAUTH_RETURN_URL)).toBeNull();
    expect(service.consume()).toBeNull();
  });

  it('returns null and clears expired return URLs on consume', () => {
    const now = 1_700_000_000_000;
    const dateNowSpy = jest.spyOn(Date, 'now').mockReturnValue(now);

    service.save(
      '/oauth/authorize?client_id=https://client.example.com/client.json'
    );

    dateNowSpy.mockReturnValue(now + OAUTH_RETURN_URL_TTL_MS + 1);

    expect(service.consume()).toBeNull();
    expect(window.sessionStorage.getItem(KEY_OAUTH_RETURN_URL)).toBeNull();
  });

  it('returns null and clears tampered or malformed sessionStorage values on consume', () => {
    window.sessionStorage.setItem(
      KEY_OAUTH_RETURN_URL,
      JSON.stringify({
        createdAt: Date.now(),
        url: 'https://evil.example.com/phish'
      })
    );

    expect(service.consume()).toBeNull();
    expect(window.sessionStorage.getItem(KEY_OAUTH_RETURN_URL)).toBeNull();

    window.sessionStorage.setItem(KEY_OAUTH_RETURN_URL, 'not-valid-json');

    expect(service.consume()).toBeNull();
    expect(window.sessionStorage.getItem(KEY_OAUTH_RETURN_URL)).toBeNull();
  });
});
