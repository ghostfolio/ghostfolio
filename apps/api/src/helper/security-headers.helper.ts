import { SUPPORTED_LANGUAGE_CODES } from '@ghostfolio/common/config';

import { NextFunction, Request, Response } from 'express';
import { HelmetOptions } from 'helmet';

const OAUTH_AUTHORIZE_ROUTE_PATTERN = new RegExp(
  `^/(?:(?:${SUPPORTED_LANGUAGE_CODES.join('|')})/)?oauth/authorize/?$`
);

export function getHelmetOptions({
  isSubscriptionEnabled
}: {
  isSubscriptionEnabled: boolean;
}): HelmetOptions {
  if (isSubscriptionEnabled) {
    return {
      contentSecurityPolicy: {
        directives: {
          connectSrc: ["'self'", 'https://js.stripe.com'], // Allow connections to Stripe
          frameSrc: ["'self'", 'https://js.stripe.com'], // Allow loading frames from Stripe
          scriptSrc: ["'self'", "'unsafe-inline'", 'https://js.stripe.com'], // Allow inline scripts and scripts from Stripe
          scriptSrcAttr: ["'self'", "'unsafe-inline'"], // Allow inline event handlers
          styleSrc: ["'self'", "'unsafe-inline'"] // Allow inline styles
        }
      },
      crossOriginOpenerPolicy: false // Disable Cross-Origin-Opener-Policy header (for Internet Identity)
    };
  }

  // The self-hosted setup can run via HTTP, hence the headers which need HTTPS
  // are disabled (see https://github.com/ghostfolio/ghostfolio/issues/2102)
  return {
    contentSecurityPolicy: {
      directives: {
        connectSrc: ["'self'", 'https://ghostfol.io'], // Allow connections to ghostfol.io for the status check of the Ghostfolio data provider
        scriptSrc: ["'self'", "'unsafe-inline'"], // Allow inline scripts
        scriptSrcAttr: ["'self'", "'unsafe-inline'"], // Allow inline event handlers
        styleSrc: ["'self'", "'unsafe-inline'"], // Allow inline styles
        upgradeInsecureRequests: null // Disable upgrade-insecure-requests directive (the browser changes each request to HTTPS, which gives a blank page via HTTP)
      }
    },
    crossOriginOpenerPolicy: false, // Disable Cross-Origin-Opener-Policy header (the browser ignores it via HTTP)
    strictTransportSecurity: false // Disable Strict-Transport-Security header (the reverse proxy sets it, if HTTPS is required)
  };
}

/**
 * Prevents clickjacking on the OAuth 2.1 consent page (both unprefixed and
 * locale-prefixed routes) regardless of whether Helmet is enabled.
 */
export function oauthAuthorizeSecurityHeadersMiddleware(
  request: Request,
  response: Response,
  next: NextFunction
) {
  if (OAUTH_AUTHORIZE_ROUTE_PATTERN.test(request.path)) {
    response.setHeader('X-Frame-Options', 'DENY');

    const existingCsp = response.getHeader('Content-Security-Policy');
    const existingCspValue = Array.isArray(existingCsp)
      ? existingCsp.join('; ')
      : typeof existingCsp === 'string'
        ? existingCsp
        : '';

    const updatedCsp = existingCspValue
      ? /\bframe-ancestors\b[^;]*/i.test(existingCspValue)
        ? existingCspValue.replace(
            /\bframe-ancestors\b[^;]*/i,
            "frame-ancestors 'none'"
          )
        : `${existingCspValue}; frame-ancestors 'none'`
      : "frame-ancestors 'none'";

    response.setHeader('Content-Security-Policy', updatedCsp);
  }

  next();
}
