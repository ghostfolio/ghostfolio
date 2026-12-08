import { NotificationService } from '@ghostfolio/ui/notifications';
import { DataService } from '@ghostfolio/ui/services';

import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter, Router } from '@angular/router';
import { of, Subject } from 'rxjs';
import { map } from 'rxjs/operators';

import { LoginService } from './login.service';
import { OAuthReturnUrlService } from './oauth-return-url.service';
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
    TestBed.resetTestingModule();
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
