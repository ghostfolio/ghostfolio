import { environment } from '@ghostfolio/api/environments/environment';
import { getLanguageCodeFromHeader } from '@ghostfolio/api/helper/language.helper';
import {
  LANGUAGE_COOKIE_NAME,
  SUPPORTED_LANGUAGE_CODES
} from '@ghostfolio/common/config';

import { NextFunction, Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';

export function languageRedirectMiddleware(
  request: Request,
  response: Response,
  next: NextFunction
) {
  if (!environment.production || !['GET', 'HEAD'].includes(request.method)) {
    return next();
  }

  const isRoot = request.path === '/';
  const isOAuthAuthorize =
    request.path === '/oauth/authorize' || request.path === '/oauth/authorize/';

  if (!isRoot && !isOAuthAuthorize) {
    return next();
  }

  const languageCodeFromCookie: unknown =
    request.cookies?.[LANGUAGE_COOKIE_NAME];

  const languageCode =
    SUPPORTED_LANGUAGE_CODES.find((supportedLanguageCode) => {
      return supportedLanguageCode === languageCodeFromCookie;
    }) ?? getLanguageCodeFromHeader(request.headers['accept-language']);

  // Redirect temporarily because the browser caches a permanent redirect, but
  // the language of the user can change
  return response.redirect(
    StatusCodes.MOVED_TEMPORARILY,
    `/${languageCode}${isRoot ? request.url.slice(1) : request.url}`
  );
}
