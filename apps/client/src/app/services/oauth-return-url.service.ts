import { internalRoutes } from '@ghostfolio/common/routes/routes';

import { Service } from '@angular/core';

export const KEY_OAUTH_RETURN_URL = 'oauthReturnUrl';

const OAUTH_AUTHORIZE_PATH = `/${internalRoutes.oauthAuthorize.path}`;

@Service()
export class OAuthReturnUrlService {
  public clear() {
    window.sessionStorage.removeItem(KEY_OAUTH_RETURN_URL);
  }

  public consume(): string | null {
    const returnUrl = window.sessionStorage.getItem(KEY_OAUTH_RETURN_URL);

    window.sessionStorage.removeItem(KEY_OAUTH_RETURN_URL);

    return this.isValid(returnUrl) ? returnUrl : null;
  }

  public isValid(url: string | null | undefined): url is string {
    if (!url) {
      return false;
    }

    return (
      url === OAUTH_AUTHORIZE_PATH || url.startsWith(`${OAUTH_AUTHORIZE_PATH}?`)
    );
  }

  public save(url: string) {
    if (this.isValid(url)) {
      window.sessionStorage.setItem(KEY_OAUTH_RETURN_URL, url);
    }
  }
}
