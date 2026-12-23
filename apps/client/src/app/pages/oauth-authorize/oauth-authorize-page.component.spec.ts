import { ImpersonationStorageService } from '@ghostfolio/client/services/impersonation-storage.service';
import { LoginService } from '@ghostfolio/client/services/login.service';
import { OAuthReturnUrlService } from '@ghostfolio/client/services/oauth-return-url.service';
import { TokenStorageService } from '@ghostfolio/client/services/token-storage.service';
import { UserService } from '@ghostfolio/client/services/user/user.service';
import { WebAuthnService } from '@ghostfolio/client/services/web-authn.service';
import { SubscriptionType } from '@ghostfolio/common/enums';
import { permissions } from '@ghostfolio/common/permissions';
import { internalRoutes } from '@ghostfolio/common/routes/routes';
import { getScopesOfAccessLevel } from '@ghostfolio/common/scopes';
import { DataService } from '@ghostfolio/ui/services';

import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { MatNativeDateModule } from '@angular/material/core';
import {
  ActivatedRoute,
  convertToParamMap,
  provideRouter,
  Router
} from '@angular/router';
import { addMonths, endOfDay, startOfDay } from 'date-fns';
import { StatusCodes } from 'http-status-codes';
import ms from 'ms';
import { of, Subject, throwError } from 'rxjs';

import { GfOAuthAuthorizePageComponent } from './oauth-authorize-page.component';

describe('GfOAuthAuthorizePageComponent', () => {
  const validQueryParams = {
    client_id: 'https://client.example.com/client.json',
    code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    code_challenge_method: 'S256',
    prompt: 'consent',
    redirect_uri: 'http://127.0.0.1:6274/callback',
    resource: 'https://ghostfolio.example.com/api/v1/mcp',
    response_type: 'code',
    scope: 'offline_access',
    state: 'state-123',
    unknown_param: 'ignored'
  };

  let dataService: {
    fetchInfo: jest.Mock;
    postOAuthAuthorizeConsent: jest.Mock;
    postOAuthAuthorizePreview: jest.Mock;
  };
  let impersonationStorageService: { getId: jest.Mock };
  let loginService: { openLoginDialog: jest.Mock };
  let oauthReturnUrlService: OAuthReturnUrlService;
  let tokenStorageService: { getToken: jest.Mock };
  let userService: { get: jest.Mock; stateChanged: Subject<any> };
  let webAuthnService: { isEnabled: jest.Mock };

  function createComponent({
    isFramed = false,
    queryParams = validQueryParams,
    routerUrl = '/oauth/authorize?client_id=https://client.example.com/client.json&redirect_uri=http://127.0.0.1:6274/callback'
  }: {
    isFramed?: boolean;
    queryParams?: Record<string, string>;
    routerUrl?: string;
  } = {}) {
    TestBed.configureTestingModule({
      imports: [GfOAuthAuthorizePageComponent, MatNativeDateModule],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: convertToParamMap(queryParams)
            }
          }
        },
        { provide: DataService, useValue: dataService },
        {
          provide: ImpersonationStorageService,
          useValue: impersonationStorageService
        },
        { provide: LoginService, useValue: loginService },
        { provide: OAuthReturnUrlService, useValue: oauthReturnUrlService },
        { provide: TokenStorageService, useValue: tokenStorageService },
        { provide: UserService, useValue: userService },
        { provide: WebAuthnService, useValue: webAuthnService }
      ]
    });

    const router = TestBed.inject(Router);
    jest.spyOn(router, 'url', 'get').mockReturnValue(routerUrl);
    const navigateSpy = jest.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(GfOAuthAuthorizePageComponent);
    const component = fixture.componentInstance;

    jest.spyOn(component as any, 'isInFrame').mockReturnValue(isFramed);
    const redirectSpy = jest
      .spyOn(component as any, 'redirectTo')
      .mockImplementation(() => undefined);

    fixture.detectChanges();

    return { component, fixture, navigateSpy, redirectSpy };
  }

  beforeEach(() => {
    window.sessionStorage.clear();

    dataService = {
      fetchInfo: jest.fn().mockReturnValue({
        globalPermissions: [
          permissions.enableAuthGoogle,
          permissions.enableAuthToken,
          permissions.enableMcp,
          permissions.enableSubscription
        ]
      }),
      postOAuthAuthorizeConsent: jest.fn().mockReturnValue(
        of({
          redirectUrl:
            'http://127.0.0.1:6274/callback?code=auth-code-1&state=state-123'
        })
      ),
      postOAuthAuthorizePreview: jest.fn().mockReturnValue(
        of({
          clientId: 'https://client.example.com/client.json',
          clientName: 'Demo MCP Client',
          isLocalhostRedirect: true,
          redirectHost: '127.0.0.1:6274',
          redirectUri: 'http://127.0.0.1:6274/callback'
        })
      )
    };

    impersonationStorageService = {
      getId: jest.fn().mockReturnValue(null)
    };

    loginService = {
      openLoginDialog: jest.fn()
    };

    oauthReturnUrlService = new OAuthReturnUrlService();

    tokenStorageService = {
      getToken: jest.fn().mockReturnValue('jwt-token')
    };

    userService = {
      get: jest.fn().mockReturnValue(
        of({
          settings: { isExperimentalFeatures: true },
          subscription: { type: SubscriptionType.Premium }
        })
      ),
      stateChanged: new Subject()
    };

    webAuthnService = {
      isEnabled: jest.fn().mockReturnValue(false)
    };
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('blocks rendering when loaded inside a frame', () => {
    const { fixture } = createComponent({ isFramed: true });

    expect(fixture.nativeElement.textContent).toContain(
      'Authorization blocked'
    );
    expect(dataService.postOAuthAuthorizePreview).not.toHaveBeenCalled();
  });

  it('shows invalid-request error when client_id or redirect_uri is missing', () => {
    const { fixture } = createComponent({
      queryParams: { client_id: 'https://client.example.com/client.json' }
    });

    expect(fixture.nativeElement.textContent).toContain(
      'The authorization request is invalid'
    );
    expect(dataService.postOAuthAuthorizePreview).not.toHaveBeenCalled();
  });

  it('prompts sign-in when unauthenticated without saving return URL prematurely', () => {
    tokenStorageService.getToken.mockReturnValue(null);

    const { component, fixture, navigateSpy } = createComponent();

    expect(fixture.nativeElement.textContent).toContain('Sign in required');
    expect(oauthReturnUrlService.consume()).toBeNull();
    expect(navigateSpy).not.toHaveBeenCalled();

    (component as any).onSignIn();

    expect(loginService.openLoginDialog).toHaveBeenCalledWith({
      hasPermissionToUseAuthGoogle: true,
      hasPermissionToUseAuthOidc: false,
      hasPermissionToUseAuthToken: true
    });
  });

  it('saves return URL and navigates to WebAuthn when unauthenticated and WebAuthn is enabled', () => {
    tokenStorageService.getToken.mockReturnValue(null);
    webAuthnService.isEnabled.mockReturnValue(true);

    const { navigateSpy } = createComponent();

    expect(oauthReturnUrlService.consume()).toBe(
      '/oauth/authorize?client_id=https://client.example.com/client.json&redirect_uri=http://127.0.0.1:6274/callback'
    );
    expect(navigateSpy).toHaveBeenCalledWith(
      internalRoutes.webauthn.routerLink
    );
  });

  it('allowlists only known OAuth DTO query parameters when calling preview', () => {
    const { fixture } = createComponent();

    expect(dataService.postOAuthAuthorizePreview).toHaveBeenCalledWith({
      client_id: 'https://client.example.com/client.json',
      code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
      code_challenge_method: 'S256',
      redirect_uri: 'http://127.0.0.1:6274/callback',
      resource: 'https://ghostfolio.example.com/api/v1/mcp',
      response_type: 'code',
      scope: 'offline_access',
      state: 'state-123'
    });

    const text = fixture.nativeElement.textContent;

    expect(text).toContain('client.example.com');
    expect(text).toContain('127.0.0.1:6274');
    expect(text).toContain('Demo MCP Client');
    expect(text).toContain('local address');
  });

  it('defaults to READ_RESTRICTED and one-month expiration and redirects on approve', async () => {
    const { component, redirectSpy } = createComponent();

    await (component as any).onApprove();

    const expectedExpiresAt = endOfDay(
      addMonths(startOfDay(new Date()), 1)
    ).toISOString();

    expect(dataService.postOAuthAuthorizeConsent).toHaveBeenCalledWith(
      expect.objectContaining({
        approved: true,
        client_id: 'https://client.example.com/client.json',
        expiresAt: expectedExpiresAt,
        redirect_uri: 'http://127.0.0.1:6274/callback',
        scopes: getScopesOfAccessLevel('READ_RESTRICTED')
      })
    );
    expect(redirectSpy).toHaveBeenCalledWith(
      'http://127.0.0.1:6274/callback?code=auth-code-1&state=state-123'
    );
    expect((component as any).isSubmitting()).toBe(true);
  });

  it('re-enables submit buttons when consent submission fails', async () => {
    dataService.postOAuthAuthorizeConsent.mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: StatusCodes.INTERNAL_SERVER_ERROR
          })
      )
    );

    const { component } = createComponent();

    await (component as any).onApprove();

    expect((component as any).isSubmitting()).toBe(false);
    expect((component as any).viewState()).toBe('error');
  });

  it('shows experimental-features error when user has not enabled experimental features', () => {
    userService.get.mockReturnValue(
      of({
        settings: { isExperimentalFeatures: false },
        subscription: { type: SubscriptionType.Premium }
      })
    );

    const { fixture } = createComponent();

    expect(fixture.nativeElement.textContent).toContain(
      'Experimental features must be enabled'
    );
    expect(dataService.postOAuthAuthorizePreview).not.toHaveBeenCalled();
  });

  it('shows disabled error when enableMcp global permission is absent', () => {
    dataService.fetchInfo.mockReturnValue({
      globalPermissions: [permissions.enableAuthToken]
    });

    const { fixture } = createComponent();

    expect(fixture.nativeElement.textContent).toContain(
      'not enabled on this Ghostfolio instance'
    );
    expect(dataService.postOAuthAuthorizePreview).not.toHaveBeenCalled();
  });

  it('submits denial without scopes or expiresAt and redirects', () => {
    dataService.postOAuthAuthorizeConsent.mockReturnValue(
      of({
        redirectUrl:
          'http://127.0.0.1:6274/callback?error=access_denied&state=state-123'
      })
    );

    const { component, redirectSpy } = createComponent();

    (component as any).onDeny();

    expect(dataService.postOAuthAuthorizeConsent).toHaveBeenCalledWith(
      expect.objectContaining({
        approved: false,
        client_id: 'https://client.example.com/client.json'
      })
    );
    const [submittedDto] = dataService.postOAuthAuthorizeConsent.mock.calls[0];

    expect(submittedDto.expiresAt).toBeUndefined();
    expect(submittedDto.scopes).toBeUndefined();
    expect(redirectSpy).toHaveBeenCalledWith(
      'http://127.0.0.1:6274/callback?error=access_denied&state=state-123'
    );
  });

  it('does not auto-redirect on preview error and lets user click to return', () => {
    const errorRedirectUrl =
      'http://127.0.0.1:6274/callback?error=invalid_request&error_description=PKCE+required&state=state-123';

    dataService.postOAuthAuthorizePreview.mockReturnValue(
      of({ redirectUrl: errorRedirectUrl })
    );

    const { component, fixture, redirectSpy } = createComponent();

    expect(redirectSpy).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('PKCE required');
    expect(fixture.nativeElement.textContent).toContain('127.0.0.1:6274');

    (component as any).onReturnToClient();

    expect(redirectSpy).toHaveBeenCalledWith(errorRedirectUrl);
  });

  it('renders disabled message on 404', () => {
    dataService.postOAuthAuthorizePreview.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: StatusCodes.NOT_FOUND }))
    );

    const { fixture } = createComponent();

    expect(fixture.nativeElement.textContent).toContain(
      'not enabled on this Ghostfolio instance'
    );
  });

  it('renders impersonation message on 403 while impersonating', () => {
    impersonationStorageService.getId.mockReturnValue('impersonated-user-id');
    dataService.postOAuthAuthorizePreview.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: StatusCodes.FORBIDDEN }))
    );

    const { fixture } = createComponent();

    expect(fixture.nativeElement.textContent).toContain(
      'not allowed while impersonating'
    );
  });

  it('renders subscription message on 403 for Basic users', () => {
    userService.get.mockReturnValue(
      of({
        settings: { isExperimentalFeatures: true },
        subscription: { type: SubscriptionType.Basic }
      })
    );
    dataService.postOAuthAuthorizePreview.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: StatusCodes.FORBIDDEN }))
    );

    const { fixture } = createComponent();

    expect(fixture.nativeElement.textContent).toContain(
      'Ghostfolio Premium subscription is required'
    );
  });

  it('transitions to unauthenticated on 401 without saving return URL prematurely', () => {
    dataService.postOAuthAuthorizePreview.mockReturnValue(
      throwError(
        () => new HttpErrorResponse({ status: StatusCodes.UNAUTHORIZED })
      )
    );

    const { fixture } = createComponent();

    expect(fixture.nativeElement.textContent).toContain('Sign in required');
    expect(oauthReturnUrlService.consume()).toBeNull();
  });

  describe('when the browser stays on the page after the redirect', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('replaces the consent form with the granted message on approve', async () => {
      const { component, fixture } = createComponent();

      await (component as any).onApprove();

      jest.advanceTimersByTime(ms('2 seconds') - 1);
      fixture.detectChanges();

      expect(fixture.nativeElement.textContent).not.toContain(
        'Authorization granted'
      );

      jest.advanceTimersByTime(1);
      fixture.detectChanges();

      expect(fixture.nativeElement.textContent).toContain(
        'Authorization granted'
      );
      expect(fixture.nativeElement.querySelector('form')).toBeNull();
    });

    it('replaces the consent form with the denied message on deny', () => {
      dataService.postOAuthAuthorizeConsent.mockReturnValue(
        of({
          redirectUrl:
            'http://127.0.0.1:6274/callback?error=access_denied&state=state-123'
        })
      );

      const { component, fixture } = createComponent();

      (component as any).onDeny();

      jest.advanceTimersByTime(ms('2 seconds'));
      fixture.detectChanges();

      expect(fixture.nativeElement.textContent).toContain(
        'Authorization denied'
      );
      expect(fixture.nativeElement.querySelector('form')).toBeNull();
    });

    it('shows the error instead of the granted message if the approved request is rejected', async () => {
      dataService.postOAuthAuthorizeConsent.mockReturnValue(
        of({
          redirectUrl:
            'http://127.0.0.1:6274/callback?error=invalid_request&error_description=PKCE+required&state=state-123'
        })
      );

      const { component, fixture } = createComponent();

      await (component as any).onApprove();

      jest.advanceTimersByTime(ms('2 seconds'));
      fixture.detectChanges();

      expect(fixture.nativeElement.textContent).toContain('PKCE required');
      expect(fixture.nativeElement.textContent).not.toContain(
        'Authorization granted'
      );
    });

    it('shows the granted message if the registered redirect URI contains an error parameter', async () => {
      dataService.postOAuthAuthorizeConsent.mockReturnValue(
        of({
          redirectUrl:
            'https://client.example/callback?error=server_error&code=code-123&state=state-123'
        })
      );

      const { component, fixture } = createComponent();

      await (component as any).onApprove();

      jest.advanceTimersByTime(ms('2 seconds'));
      fixture.detectChanges();

      expect(fixture.nativeElement.textContent).toContain(
        'Authorization granted'
      );
      expect(fixture.nativeElement.textContent).not.toContain('server_error');
    });
  });
});
