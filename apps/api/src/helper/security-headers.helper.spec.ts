import { Request, Response } from 'express';
import helmet from 'helmet';
import { IncomingMessage, ServerResponse } from 'node:http';

import {
  getHelmetOptions,
  oauthAuthorizeSecurityHeadersMiddleware
} from './security-headers.helper';

/**
 * Gives the headers which the helmet middleware sets on a response with the
 * options of the helper, and the function which it calls as next middleware.
 */
function getHeaders({
  isSubscriptionEnabled
}: {
  isSubscriptionEnabled: boolean;
}) {
  const headers = new Map<string, string>();
  const next = jest.fn();

  const response = {
    removeHeader: (name: string) => {
      headers.delete(name.toLowerCase());
    },
    setHeader: (name: string, value: string) => {
      headers.set(name.toLowerCase(), value);
    }
  };

  helmet(getHelmetOptions({ isSubscriptionEnabled }))(
    {} as IncomingMessage,
    response as unknown as ServerResponse,
    next
  );

  return { headers, next };
}

describe('getHelmetOptions', () => {
  describe('without the subscription', () => {
    let headers: Map<string, string>;
    let next: jest.Mock;

    beforeAll(() => {
      ({ headers, next } = getHeaders({ isSubscriptionEnabled: false }));
    });

    it('should call the next middleware without an error', () => {
      expect(next).toHaveBeenCalledWith();
    });

    it('should set the Content-Security-Policy header', () => {
      expect(headers.get('content-security-policy')).toContain(
        "default-src 'self'"
      );
    });

    it('should allow connections to ghostfol.io for the status check of the Ghostfolio data provider', () => {
      expect(headers.get('content-security-policy')).toContain(
        "connect-src 'self' https://ghostfol.io"
      );
    });

    it('should not upgrade insecure requests', () => {
      expect(headers.get('content-security-policy')).not.toContain(
        'upgrade-insecure-requests'
      );
    });

    it('should not set the Strict-Transport-Security header', () => {
      expect(headers.has('strict-transport-security')).toBe(false);
    });

    it('should not set the Cross-Origin-Opener-Policy header', () => {
      expect(headers.has('cross-origin-opener-policy')).toBe(false);
    });

    it('should not allow resources of Stripe', () => {
      expect(headers.get('content-security-policy')).not.toContain(
        'https://js.stripe.com'
      );
    });
  });

  describe('with the subscription', () => {
    let headers: Map<string, string>;
    let next: jest.Mock;

    beforeAll(() => {
      ({ headers, next } = getHeaders({ isSubscriptionEnabled: true }));
    });

    it('should call the next middleware without an error', () => {
      expect(next).toHaveBeenCalledWith();
    });

    it('should upgrade insecure requests', () => {
      expect(headers.get('content-security-policy')).toContain(
        'upgrade-insecure-requests'
      );
    });

    it('should set the Strict-Transport-Security header', () => {
      expect(headers.has('strict-transport-security')).toBe(true);
    });

    it('should allow resources of Stripe', () => {
      expect(headers.get('content-security-policy')).toContain(
        'https://js.stripe.com'
      );
    });
  });
});

describe('oauthAuthorizeSecurityHeadersMiddleware', () => {
  function runMiddleware(
    path: string,
    initialHeaders: Record<string, string> = {}
  ) {
    const headers = new Map<string, string>(
      Object.entries(initialHeaders).map(([key, value]) => [
        key.toLowerCase(),
        value
      ])
    );
    const next = jest.fn();

    const response = {
      getHeader: (name: string) => headers.get(name.toLowerCase()),
      setHeader: (name: string, value: string) => {
        headers.set(name.toLowerCase(), value);
      }
    };

    oauthAuthorizeSecurityHeadersMiddleware(
      { path } as Request,
      response as unknown as Response,
      next
    );

    return { headers, next };
  }

  it.each(['/oauth/authorize', '/en/oauth/authorize', '/de/oauth/authorize/'])(
    'sets frame-ancestors none and X-Frame-Options DENY on %s without Helmet CSP',
    (path) => {
      const { headers, next } = runMiddleware(path);

      expect(next).toHaveBeenCalledWith();
      expect(headers.get('x-frame-options')).toBe('DENY');
      expect(headers.get('content-security-policy')).toBe(
        "frame-ancestors 'none'"
      );
    }
  );

  it('replaces existing Helmet frame-ancestors directive while preserving other CSP directives', () => {
    const { headers, next } = runMiddleware('/en/oauth/authorize', {
      'Content-Security-Policy':
        "default-src 'self'; frame-ancestors 'self'; script-src 'self'"
    });

    expect(next).toHaveBeenCalledWith();
    expect(headers.get('x-frame-options')).toBe('DENY');
    expect(headers.get('content-security-policy')).toBe(
      "default-src 'self'; frame-ancestors 'none'; script-src 'self'"
    );
  });

  it('appends frame-ancestors none when existing CSP has no frame-ancestors directive', () => {
    const { headers } = runMiddleware('/oauth/authorize', {
      'Content-Security-Policy': "default-src 'self'"
    });

    expect(headers.get('content-security-policy')).toBe(
      "default-src 'self'; frame-ancestors 'none'"
    );
  });

  it('does not modify headers on unrelated routes', () => {
    const { headers, next } = runMiddleware('/en/home');

    expect(next).toHaveBeenCalledWith();
    expect(headers.has('x-frame-options')).toBe(false);
    expect(headers.has('content-security-policy')).toBe(false);
  });
});
