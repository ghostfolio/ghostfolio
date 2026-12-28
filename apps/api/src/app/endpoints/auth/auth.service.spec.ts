import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { UserService } from '@ghostfolio/api/services/user/user.service';

import { JwtService } from '@nestjs/jwt';

import { AuthService } from './auth.service';

describe('AuthService', () => {
  const state = 'a'.repeat(64);
  const userId = 'user-id';

  let authService: AuthService;
  let jwtService: JwtService;
  let userService: { user: jest.Mock };

  beforeEach(() => {
    const configurationService = {
      get: jest.fn((key: string) => {
        if (key === 'JWT_SECRET_KEY') {
          return 'jwt-secret-key';
        }

        return undefined;
      })
    } as unknown as ConfigurationService;

    jwtService = new JwtService({
      secret: 'jwt-secret-key',
      signOptions: { expiresIn: '180 days' }
    });

    userService = { user: jest.fn() };

    authService = new AuthService(
      configurationService,
      jwtService,
      {} as PropertyService,
      userService as unknown as UserService
    );
  });

  describe('exchangeOAuthLoginCode', () => {
    it('returns an access token for the state of the same browser', () => {
      const code = authService.createOAuthLoginCode({ state, userId });

      const authToken = authService.exchangeOAuthLoginCode({ code, state });

      expect(jwtService.verify(authToken)).toMatchObject({ id: userId });
    });

    it.each([
      ['the state of another browser', 'b'.repeat(64)],
      ['no state', undefined]
    ])('throws an error for %s', (_, otherState) => {
      const code = authService.createOAuthLoginCode({ state, userId });

      expect(() => {
        return authService.exchangeOAuthLoginCode({ code, state: otherState });
      }).toThrow();
    });

    it('throws an error for an access token', () => {
      const authToken = jwtService.sign({ id: userId });

      expect(() => {
        return authService.exchangeOAuthLoginCode({ code: authToken, state });
      }).toThrow();
    });
  });

  describe('createOAuthLoginCode', () => {
    it('creates a login code which is no valid access token', () => {
      const code = authService.createOAuthLoginCode({ state, userId });

      expect(() => {
        return jwtService.verify<{ id: string }>(code);
      }).toThrow();
    });
  });

  describe('getLanguageCode', () => {
    const acceptLanguage = 'fr-CH,fr;q=0.9';

    it.each([
      ['the language of the user', 'de', 'de'],
      ['the preferred language if the user has no language', undefined, 'fr'],
      ['the default language if the language is not supported', 'xx', 'en']
    ])('returns %s', async (_, language, expectedLanguageCode) => {
      userService.user.mockResolvedValue({
        settings: { settings: { language } }
      });

      expect(
        await authService.getLanguageCode({ acceptLanguage, userId })
      ).toEqual(expectedLanguageCode);
    });

    it('returns the preferred language if the sign-in has failed', async () => {
      expect(await authService.getLanguageCode({ acceptLanguage })).toEqual(
        'fr'
      );
      expect(userService.user).not.toHaveBeenCalled();
    });
  });
});
