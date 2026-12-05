import { environment } from '@ghostfolio/api/environments/environment';
import { getLanguageCodeFromHeader } from '@ghostfolio/api/helper/language.helper';

import { NextFunction, Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';

const OAUTH_AUTHORIZE_PATH_PATTERN = /^\/oauth\/authorize\/?$/;

export function languageRedirectMiddleware(
  request: Request,
  response: Response,
  next: NextFunction
) {
  if (!environment.production || !['GET', 'HEAD'].includes(request.method)) {
    return next();
  }

  const isRootPath = request.path === '/';
  const isOAuthAuthorizePath = OAUTH_AUTHORIZE_PATH_PATTERN.test(request.path);

  if (!isRootPath && !isOAuthAuthorizePath) {
    return next();
  }

  const languageCode = getLanguageCodeFromHeader(
    request.headers['accept-language']
  );

  if (isOAuthAuthorizePath) {
    return response.redirect(
      StatusCodes.MOVED_TEMPORARILY,
      `/${languageCode}${request.url}`
    );
  }

  return response.redirect(
    StatusCodes.MOVED_PERMANENTLY,
    `/${languageCode}${request.url.slice(1)}`
  );
}
