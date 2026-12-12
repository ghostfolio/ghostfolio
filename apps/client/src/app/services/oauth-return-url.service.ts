import { internalRoutes } from '@ghostfolio/common/routes/routes';

import { Service } from '@angular/core';
import ms from 'ms';

export const KEY_OAUTH_RETURN_URL = 'oauthReturnUrl';
export const OAUTH_RETURN_URL_TTL_MS = ms('10 minutes');

const OAUTH_AUTHORIZE_PATH = `/${internalRoutes.oauthAuthorize.path}`;

interface StoredOAuthReturnUrl {
  createdAt: number;
  url: string;
}

@Service()
export class OAuthReturnUrlService {
  public clear() {
    window.sessionStorage.removeItem(KEY_OAUTH_RETURN_URL);
  }

  public consume(): string | null {
    const rawValue = window.sessionStorage.getItem(KEY_OAUTH_RETURN_URL);

    window.sessionStorage.removeItem(KEY_OAUTH_RETURN_URL);

    if (!rawValue) {
      return null;
    }

    try {
      const parsed = JSON.parse(rawValue) as Partial<StoredOAuthReturnUrl>;

      if (
        typeof parsed?.createdAt !== 'number' ||
        Date.now() - parsed.createdAt > OAUTH_RETURN_URL_TTL_MS ||
        !this.isValid(parsed.url)
      ) {
        return null;
      }

      return parsed.url;
    } catch {
      return null;
    }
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
      const value: StoredOAuthReturnUrl = {
        url,
        createdAt: Date.now()
      };

      window.sessionStorage.setItem(
        KEY_OAUTH_RETURN_URL,
        JSON.stringify(value)
      );
    } else {
      this.clear();
    }
  }
}
