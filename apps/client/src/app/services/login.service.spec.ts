import { NotificationService } from '@ghostfolio/ui/notifications';
import { DataService } from '@ghostfolio/ui/services';

import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter, Router } from '@angular/router';
import { of, Subject } from 'rxjs';
import { map } from 'rxjs/operators';

import { LoginService } from './login.service';
import {
  OAUTH_RETURN_URL_TTL_MS,
  OAuthReturnUrlService
} from './oauth-return-url.service';
import { SettingsStorageService } from './settings-storage.service';
import { TokenStorageService } from './token-storage.service';
import { UserService } from './user/user.service';

describe('LoginService', () => {
  const oauthReturnUrl =
    '/oauth/authorize?client_id=https://client.example.com/client.json&redirect_uri=http://127.0.0.1:6274/callback';

  let dataService: { loginAnonymous: jest.Mock };
  let dialog: { open: jest.Mock };
  let oauthReturnUrlService: OAuthReturnUrlService;
  let router: Router;
  let stateChanged: Subject<{ user: any }>;
  let tokenStorageService: { saveToken: jest.Mock };
  let userService: { get: jest.Mock; stateChanged: Subject<{ user: any }> };

  beforeEach(() => {
    window.sessionStorage.clear();
    document.documentElement.lang = 'en';

    dataService = {
      loginAnonymous: jest.fn().mockReturnValue(of({ authToken: 'jwt-123' }))
    };

    dialog = {
      open: jest.fn().mockReturnValue({
        afterClosed: () => of({ accessToken: 'security-token' })
      })
    };

    oauthReturnUrlService = new OAuthReturnUrlService();
    stateChanged = new Subject<{ user: any }>();

    tokenStorageService = {
      saveToken: jest.fn()
    };

    // Mirrors UserService.fetchUser(), which emits stateChanged synchronously
    // inside map() before the caller's subscribe() callback runs.
    userService = {
      stateChanged,
      get: jest.fn().mockImplementation(() =>
        of({ settings: { language: 'en' } }).pipe(
          map((user) => {
            stateChanged.next({ user });

            return user;
          })
        )
      )
    };

    TestBed.configureTestingModule({
      providers: [
        LoginService,
        provideRouter([]),
        { provide: DataService, useValue: dataService },
        { provide: MatDialog, useValue: dialog },
        { provide: NotificationService, useValue: { alert: jest.fn() } },
        { provide: OAuthReturnUrlService, useValue: oauthReturnUrlService },
        {
          provide: SettingsStorageService,
          useValue: { getSetting: jest.fn().mockReturnValue('false') }
        },
        { provide: TokenStorageService, useValue: tokenStorageService },
        { provide: UserService, useValue: userService }
      ]
    });

    router = TestBed.inject(Router);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('saves the OAuth return URL when the login dialog opens on /oauth/authorize', () => {
    const afterClosed$ = new Subject<{ accessToken?: string } | undefined>();
    dialog.open.mockReturnValue({ afterClosed: () => afterClosed$ });

    const loginService = TestBed.inject(LoginService);
    jest.spyOn(router, 'url', 'get').mockReturnValue(oauthReturnUrl);

    loginService.openLoginDialog({
      hasPermissionToUseAuthGoogle: true,
      hasPermissionToUseAuthOidc: false,
      hasPermissionToUseAuthToken: true
    });

    expect(oauthReturnUrlService.consume()).toBe(oauthReturnUrl);
  });

  it('stays on the OAuth consent page even when the stored return URL is older than 10 minutes', () => {
    const afterClosed$ = new Subject<{ accessToken?: string } | undefined>();
    dialog.open.mockReturnValue({ afterClosed: () => afterClosed$ });

    const now = 1_700_000_000_000;
    const dateNowSpy = jest.spyOn(Date, 'now').mockReturnValue(now);

    const loginService = TestBed.inject(LoginService);
    const navigateSpy = jest.spyOn(router, 'navigate').mockResolvedValue(true);
    const navigateByUrlSpy = jest
      .spyOn(router, 'navigateByUrl')
      .mockResolvedValue(true);

    jest.spyOn(router, 'url', 'get').mockReturnValue(oauthReturnUrl);

    loginService.openLoginDialog({
      hasPermissionToUseAuthGoogle: false,
      hasPermissionToUseAuthOidc: false,
      hasPermissionToUseAuthToken: true
    });

    dateNowSpy.mockReturnValue(now + OAUTH_RETURN_URL_TTL_MS + 1);
    afterClosed$.next({ accessToken: 'security-token' });
    afterClosed$.complete();

    expect(tokenStorageService.saveToken).toHaveBeenCalledWith(
      'jwt-123',
      false
    );
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(navigateByUrlSpy).not.toHaveBeenCalled();
  });

  it('stays on the OAuth consent page when stateChanged clears sessionStorage during userService.get()', () => {
    const loginService = TestBed.inject(LoginService);
    const navigateSpy = jest.spyOn(router, 'navigate').mockResolvedValue(true);
    const navigateByUrlSpy = jest
      .spyOn(router, 'navigateByUrl')
      .mockResolvedValue(true);

    jest.spyOn(router, 'url', 'get').mockReturnValue(oauthReturnUrl);

    oauthReturnUrlService.save(oauthReturnUrl);

    // Simulates GfOAuthAuthorizePageComponent reacting to stateChanged
    const sub = stateChanged.subscribe(({ user }) => {
      if (user) {
        oauthReturnUrlService.clear();
      }
    });

    loginService.openLoginDialog({
      hasPermissionToUseAuthGoogle: false,
      hasPermissionToUseAuthOidc: false,
      hasPermissionToUseAuthToken: true
    });

    sub.unsubscribe();

    expect(tokenStorageService.saveToken).toHaveBeenCalledWith(
      'jwt-123',
      false
    );
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(navigateByUrlSpy).not.toHaveBeenCalled();
    expect(oauthReturnUrlService.consume()).toBeNull();
  });

  it('navigates to home after a sign-in on another page when the login dialog on /oauth/authorize was cancelled', () => {
    const consentAfterClosed$ = new Subject<
      { accessToken?: string } | undefined
    >();
    const homeAfterClosed$ = new Subject<
      { accessToken?: string } | undefined
    >();

    dialog.open
      .mockReturnValueOnce({ afterClosed: () => consentAfterClosed$ })
      .mockReturnValueOnce({ afterClosed: () => homeAfterClosed$ });

    const loginService = TestBed.inject(LoginService);
    const navigateSpy = jest.spyOn(router, 'navigate').mockResolvedValue(true);
    const navigateByUrlSpy = jest
      .spyOn(router, 'navigateByUrl')
      .mockResolvedValue(true);
    const urlSpy = jest.spyOn(router, 'url', 'get');

    urlSpy.mockReturnValue(oauthReturnUrl);

    loginService.openLoginDialog({
      hasPermissionToUseAuthGoogle: false,
      hasPermissionToUseAuthOidc: false,
      hasPermissionToUseAuthToken: true
    });

    consentAfterClosed$.next(undefined);
    consentAfterClosed$.complete();

    urlSpy.mockReturnValue('/');

    loginService.openLoginDialog({
      hasPermissionToUseAuthGoogle: false,
      hasPermissionToUseAuthOidc: false,
      hasPermissionToUseAuthToken: true
    });

    homeAfterClosed$.next({ accessToken: 'security-token' });
    homeAfterClosed$.complete();

    expect(navigateByUrlSpy).not.toHaveBeenCalled();
    expect(navigateSpy).toHaveBeenCalledWith(['/']);
  });

  it('navigates to home when no OAuth return URL is stored', () => {
    const loginService = TestBed.inject(LoginService);
    const navigateSpy = jest.spyOn(router, 'navigate').mockResolvedValue(true);

    jest.spyOn(router, 'url', 'get').mockReturnValue('/start');

    loginService.openLoginDialog({
      hasPermissionToUseAuthGoogle: false,
      hasPermissionToUseAuthOidc: false,
      hasPermissionToUseAuthToken: true
    });

    expect(navigateSpy).toHaveBeenCalledWith(['/']);
  });
});
