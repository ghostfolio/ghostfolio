import { environment } from '@ghostfolio/api/environments/environment';

import { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';

import { languageRedirectMiddleware } from './language-redirect.middleware';

describe('languageRedirectMiddleware', () => {
  const originalProduction = environment.production;

  beforeEach(() => {
    environment.production = true;
  });

  afterAll(() => {
    environment.production = originalProduction;
  });

  function runMiddleware({
    acceptLanguage = 'en-US,en;q=0.9',
    method = 'GET',
    path,
    url
  }: {
    acceptLanguage?: string;
    method?: string;
    path: string;
    url?: string;
  }) {
    const next = jest.fn();
    const redirect = jest.fn();

    const request = {
      method,
      path,
      headers: { 'accept-language': acceptLanguage },
      url: url ?? path
    } as unknown as Request;

    const response = {
      redirect
    } as unknown as Response;

    languageRedirectMiddleware(request, response, next);

    return { next, redirect };
  }

  it('redirects / to /:lang with 301', () => {
    const { next, redirect } = runMiddleware({
      acceptLanguage: 'de-DE,de;q=0.9',
      path: '/',
      url: '/'
    });

    expect(redirect).toHaveBeenCalledWith(StatusCodes.MOVED_PERMANENTLY, '/de');
    expect(next).not.toHaveBeenCalled();
  });

  it('redirects /oauth/authorize to /:lang/oauth/authorize with 302 preserving query string', () => {
    const { next, redirect } = runMiddleware({
      acceptLanguage: 'de-DE,de;q=0.9',
      path: '/oauth/authorize',
      url: '/oauth/authorize?client_id=https%3A%2F%2Fclient.example.com%2Fclient.json&state=abc'
    });

    expect(redirect).toHaveBeenCalledWith(
      StatusCodes.MOVED_TEMPORARILY,
      '/de/oauth/authorize?client_id=https%3A%2F%2Fclient.example.com%2Fclient.json&state=abc'
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('passes through non-matching paths', () => {
    const { next, redirect } = runMiddleware({
      path: '/en/oauth/authorize',
      url: '/en/oauth/authorize?state=abc'
    });

    expect(redirect).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('passes through when not in production', () => {
    environment.production = false;

    const { next, redirect } = runMiddleware({
      path: '/oauth/authorize',
      url: '/oauth/authorize?state=abc'
    });

    expect(redirect).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });
});
