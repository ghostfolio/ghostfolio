import { environment } from '@ghostfolio/api/environments/environment';
import { LANGUAGE_COOKIE_NAME } from '@ghostfolio/common/config';

import { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';

import { languageRedirectMiddleware } from './language-redirect.middleware';

describe('languageRedirectMiddleware', () => {
  const originalProduction = environment.production;

  let next: jest.Mock;
  let redirect: jest.Mock;
  let response: Response;

  beforeEach(() => {
    environment.production = true;
    next = jest.fn();
    redirect = jest.fn();
    response = { redirect } as unknown as Response;
  });

  afterAll(() => {
    environment.production = originalProduction;
  });

  it('calls next() outside production', () => {
    environment.production = false;

    const request = {
      headers: { 'accept-language': 'de-DE,de;q=0.9' },
      method: 'GET',
      path: '/oauth/authorize',
      url: '/oauth/authorize?client_id=https://client.example.com/client.json'
    } as unknown as Request;

    languageRedirectMiddleware(request, response, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(redirect).not.toHaveBeenCalled();
  });

  it('calls next() for non-GET/HEAD requests', () => {
    const request = {
      headers: {},
      method: 'POST',
      path: '/oauth/authorize',
      url: '/oauth/authorize'
    } as unknown as Request;

    languageRedirectMiddleware(request, response, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(redirect).not.toHaveBeenCalled();
  });

  it('redirects root path with 302 to the preferred language', () => {
    const request = {
      headers: { 'accept-language': 'de-DE,de;q=0.9' },
      method: 'GET',
      path: '/',
      url: '/'
    } as unknown as Request;

    languageRedirectMiddleware(request, response, next);

    expect(redirect).toHaveBeenCalledWith(StatusCodes.MOVED_TEMPORARILY, '/de');
    expect(next).not.toHaveBeenCalled();
  });

  it('redirects root path to the language of the cookie', () => {
    const request = {
      cookies: { [LANGUAGE_COOKIE_NAME]: 'de' },
      headers: { 'accept-language': 'en-US,en;q=0.9' },
      method: 'GET',
      path: '/',
      url: '/?utm_source=ios'
    } as unknown as Request;

    languageRedirectMiddleware(request, response, next);

    expect(redirect).toHaveBeenCalledWith(
      StatusCodes.MOVED_TEMPORARILY,
      '/de?utm_source=ios'
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('ignores an unsupported language of the cookie', () => {
    const request = {
      cookies: { [LANGUAGE_COOKIE_NAME]: '/example.com' },
      headers: { 'accept-language': 'de-DE,de;q=0.9' },
      method: 'GET',
      path: '/',
      url: '/'
    } as unknown as Request;

    languageRedirectMiddleware(request, response, next);

    expect(redirect).toHaveBeenCalledWith(StatusCodes.MOVED_TEMPORARILY, '/de');
    expect(next).not.toHaveBeenCalled();
  });

  it('redirects /oauth/authorize with 302 preserving query parameters', () => {
    const request = {
      headers: { 'accept-language': 'de-DE,de;q=0.9' },
      method: 'GET',
      path: '/oauth/authorize',
      url: '/oauth/authorize?client_id=https%3A%2F%2Fclient.example.com%2Fclient.json&state=xyz'
    } as unknown as Request;

    languageRedirectMiddleware(request, response, next);

    expect(redirect).toHaveBeenCalledWith(
      StatusCodes.MOVED_TEMPORARILY,
      '/de/oauth/authorize?client_id=https%3A%2F%2Fclient.example.com%2Fclient.json&state=xyz'
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('redirects /oauth/authorize/ with 302 for HEAD requests', () => {
    const request = {
      headers: {},
      method: 'HEAD',
      path: '/oauth/authorize/',
      url: '/oauth/authorize/?state=abc'
    } as unknown as Request;

    languageRedirectMiddleware(request, response, next);

    expect(redirect).toHaveBeenCalledWith(
      StatusCodes.MOVED_TEMPORARILY,
      '/en/oauth/authorize/?state=abc'
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('calls next() for unrelated paths', () => {
    const request = {
      headers: {},
      method: 'GET',
      path: '/api/v1/info',
      url: '/api/v1/info'
    } as unknown as Request;

    languageRedirectMiddleware(request, response, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(redirect).not.toHaveBeenCalled();
  });
});
