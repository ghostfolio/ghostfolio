import { ImpersonationStorageService } from '@ghostfolio/client/services/impersonation-storage.service';
import { LoginService } from '@ghostfolio/client/services/login.service';
import { OAuthReturnUrlService } from '@ghostfolio/client/services/oauth-return-url.service';
import { TokenStorageService } from '@ghostfolio/client/services/token-storage.service';
import { UserService } from '@ghostfolio/client/services/user/user.service';
import { WebAuthnService } from '@ghostfolio/client/services/web-authn.service';
import { DEFAULT_ACCESS_EXPIRATION_IN_MONTHS } from '@ghostfolio/common/config';
import {
  OAuthAuthorizeConsentDto,
  OAuthAuthorizePreviewDto
} from '@ghostfolio/common/dtos';
import { SubscriptionType } from '@ghostfolio/common/enums';
import {
  OAuthAuthorizePreviewDetails,
  User
} from '@ghostfolio/common/interfaces';
import { hasPermission, permissions } from '@ghostfolio/common/permissions';
import { internalRoutes, publicRoutes } from '@ghostfolio/common/routes/routes';
import {
  canGrantRestrictedWriteAccess,
  canGrantUnrestrictedReadAccess,
  getScopesOfAccessLevel
} from '@ghostfolio/common/scopes';
import { AccessLevel } from '@ghostfolio/common/types';
import { validateObjectForForm } from '@ghostfolio/common/utils';
import { GfAccessLevelIconComponent } from '@ghostfolio/ui/access-level-icon';
import { DataService } from '@ghostfolio/ui/services';

import type { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular/standalone';
import { addDays, addMonths, endOfDay, isValid, startOfDay } from 'date-fns';
import { StatusCodes } from 'http-status-codes';
import { addIcons } from 'ionicons';
import {
  alertCircleOutline,
  calendarClearOutline,
  checkmarkCircleOutline,
  closeCircleOutline,
  shieldCheckmarkOutline,
  warningOutline
} from 'ionicons/icons';
import ms from 'ms';
import { EMPTY, timer } from 'rxjs';
import { catchError } from 'rxjs/operators';

type OAuthErrorType =
  | 'disabled'
  | 'experimental-features'
  | 'forbidden'
  | 'impersonation'
  | 'invalid-request'
  | 'subscription'
  | 'unexpected';

type OAuthViewState =
  | 'authorized'
  | 'blocked'
  | 'consent'
  | 'denied'
  | 'error'
  | 'loading'
  | 'preview-redirect-error'
  | 'unauthenticated';

interface PreviewRedirectError {
  errorCode: string | null;
  errorDescription: string | null;
  hasAuthorizationCode: boolean;
  redirectHost: string;
  redirectUrl: string;
}

const CONFIRMATION_DELAY_MS = ms('2 seconds');

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'page' },
  imports: [
    GfAccessLevelIconComponent,
    IonIcon,
    MatButtonModule,
    MatCardModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    ReactiveFormsModule,
    RouterLink
  ],
  selector: 'gf-oauth-authorize-page',
  styleUrls: ['./oauth-authorize-page.scss'],
  templateUrl: './oauth-authorize-page.html'
})
export class GfOAuthAuthorizePageComponent implements OnInit {
  protected readonly canGrantRestrictedWriteAccess =
    canGrantRestrictedWriteAccess({ type: 'MCP' });
  protected readonly canGrantUnrestrictedReadAccess =
    canGrantUnrestrictedReadAccess({ type: 'MCP' });
  protected readonly clientHost = computed(() => {
    const clientId = this.previewDetails()?.clientId;

    if (!clientId) {
      return '';
    }

    try {
      return new URL(clientId).host;
    } catch {
      return clientId;
    }
  });
  protected consentForm: FormGroup;
  protected readonly errorType = signal<OAuthErrorType>('unexpected');
  protected readonly isSubmitting = signal(false);
  protected readonly minExpiresAt: Date;
  protected readonly previewDetails = signal<
    OAuthAuthorizePreviewDetails | undefined
  >(undefined);
  protected readonly previewRedirectError = signal<
    PreviewRedirectError | undefined
  >(undefined);
  protected readonly routerLinkAccount = internalRoutes.account.routerLink;
  protected readonly routerLinkPricing = publicRoutes.pricing.routerLink;
  protected readonly today = startOfDay(new Date());
  protected readonly viewState = signal<OAuthViewState>('loading');

  private hasPermissionForAuthGoogle = false;
  private hasPermissionForAuthOidc = false;
  private hasPermissionForAuthToken = false;
  private hasPermissionForSubscription = false;
  private hasPermissionToEnableMcp = false;
  private previewDto: OAuthAuthorizePreviewDto | undefined;
  private user: User | undefined;

  private readonly dataService = inject(DataService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly impersonationStorageService = inject(
    ImpersonationStorageService
  );
  private readonly loginService = inject(LoginService);
  private readonly oauthReturnUrlService = inject(OAuthReturnUrlService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly tokenStorageService = inject(TokenStorageService);
  private readonly userService = inject(UserService);
  private readonly webAuthnService = inject(WebAuthnService);

  public constructor() {
    this.minExpiresAt = addDays(this.today, 1);

    this.consentForm = this.formBuilder.group({
      accessLevel: ['READ_RESTRICTED' as AccessLevel, Validators.required],
      expiresAt: [
        addMonths(this.today, DEFAULT_ACCESS_EXPIRATION_IN_MONTHS),
        Validators.required
      ]
    });

    addIcons({
      alertCircleOutline,
      calendarClearOutline,
      checkmarkCircleOutline,
      closeCircleOutline,
      shieldCheckmarkOutline,
      warningOutline
    });
  }

  public ngOnInit() {
    if (this.isInFrame()) {
      this.viewState.set('blocked');

      return;
    }

    const { globalPermissions } = this.dataService.fetchInfo();

    this.hasPermissionForAuthGoogle = hasPermission(
      globalPermissions,
      permissions.enableAuthGoogle
    );
    this.hasPermissionForAuthOidc = hasPermission(
      globalPermissions,
      permissions.enableAuthOidc
    );
    this.hasPermissionForAuthToken = hasPermission(
      globalPermissions,
      permissions.enableAuthToken
    );
    this.hasPermissionForSubscription = hasPermission(
      globalPermissions,
      permissions.enableSubscription
    );
    this.hasPermissionToEnableMcp = hasPermission(
      globalPermissions,
      permissions.enableMcp
    );

    this.previewDto = this.buildPreviewDtoFromQueryParams();

    if (!this.previewDto) {
      this.errorType.set('invalid-request');
      this.viewState.set('error');

      return;
    }

    this.userService.stateChanged
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((state) => {
        if (state?.user) {
          this.user = state.user;

          if (this.viewState() === 'unauthenticated') {
            this.oauthReturnUrlService.clear();
            this.handleAuthenticatedUser(state.user);
          }
        }
      });

    if (!this.tokenStorageService.getToken()) {
      this.enterUnauthenticatedState();

      return;
    }

    this.loadUserAndPreview();
  }

  protected get accessLevel(): AccessLevel {
    return this.consentForm.get('accessLevel')?.value as AccessLevel;
  }

  protected get showExpiresAtErrorMessage() {
    return this.consentForm.get('expiresAt')?.invalid === true;
  }

  protected async onApprove() {
    if (!this.previewDto || this.isSubmitting()) {
      return;
    }

    const expiresAt = this.consentForm.get('expiresAt')?.value as Date;

    const dto: OAuthAuthorizeConsentDto = {
      ...this.previewDto,
      approved: true,
      expiresAt: isValid(expiresAt) ? endOfDay(expiresAt).toISOString() : '',
      scopes: getScopesOfAccessLevel(this.accessLevel)
    };

    try {
      await validateObjectForForm({
        classDto: OAuthAuthorizeConsentDto,
        form: this.consentForm,
        object: dto
      });
    } catch {
      return;
    }

    this.submitConsent(dto);
  }

  protected onDeny() {
    if (!this.previewDto || this.isSubmitting()) {
      return;
    }

    this.submitConsent({
      ...this.previewDto,
      approved: false
    });
  }

  protected onRetry() {
    if (!this.tokenStorageService.getToken()) {
      this.enterUnauthenticatedState();

      return;
    }

    this.loadUserAndPreview();
  }

  protected onReturnToClient() {
    const redirectUrl = this.previewRedirectError()?.redirectUrl;

    if (redirectUrl) {
      this.redirectTo(redirectUrl);
    }
  }

  protected onSignIn() {
    this.loginService.openLoginDialog({
      hasPermissionToUseAuthGoogle: this.hasPermissionForAuthGoogle,
      hasPermissionToUseAuthOidc: this.hasPermissionForAuthOidc,
      hasPermissionToUseAuthToken: this.hasPermissionForAuthToken
    });
  }

  protected isInFrame(): boolean {
    try {
      return window.top !== window.self;
    } catch {
      return true;
    }
  }

  protected redirectTo(url: string) {
    window.location.assign(url);
  }

  private buildPreviewDtoFromQueryParams():
    OAuthAuthorizePreviewDto | undefined {
    const params = this.route.snapshot.queryParamMap;
    const clientId = params.get('client_id');
    const redirectUri = params.get('redirect_uri');

    if (!clientId || !redirectUri) {
      return undefined;
    }

    const dto: OAuthAuthorizePreviewDto = {
      client_id: clientId,
      redirect_uri: redirectUri
    };

    const optionalKeys = [
      'code_challenge',
      'code_challenge_method',
      'resource',
      'response_type',
      'scope',
      'state'
    ] as const;

    for (const key of optionalKeys) {
      const value = params.get(key);

      if (value) {
        dto[key] = value;
      }
    }

    return dto;
  }

  private enterUnauthenticatedState() {
    if (this.webAuthnService.isEnabled()) {
      this.oauthReturnUrlService.save(this.router.url);
      void this.router.navigate(internalRoutes.webauthn.routerLink);

      return;
    }

    this.viewState.set('unauthenticated');
  }

  private handleAuthenticatedUser(user: User) {
    this.user = user;

    if (!this.hasPermissionToEnableMcp) {
      this.errorType.set('disabled');
      this.viewState.set('error');

      return;
    }

    if (!user.settings?.isExperimentalFeatures) {
      this.errorType.set('experimental-features');
      this.viewState.set('error');

      return;
    }

    this.loadPreview();
  }

  private handleHttpError(error: HttpErrorResponse) {
    if (error.status === StatusCodes.UNAUTHORIZED) {
      this.enterUnauthenticatedState();

      return;
    }

    if (error.status === StatusCodes.NOT_FOUND) {
      this.errorType.set('disabled');
    } else if (error.status === StatusCodes.FORBIDDEN) {
      if (this.impersonationStorageService.getId()) {
        this.errorType.set('impersonation');
      } else if (
        this.hasPermissionForSubscription &&
        this.user?.subscription?.type === SubscriptionType.Basic
      ) {
        this.errorType.set('subscription');
      } else {
        this.errorType.set('forbidden');
      }
    } else if (error.status === StatusCodes.BAD_REQUEST) {
      this.errorType.set('invalid-request');
    } else {
      this.errorType.set('unexpected');
    }

    this.viewState.set('error');
  }

  private loadPreview() {
    if (!this.previewDto) {
      return;
    }

    this.viewState.set('loading');

    this.dataService
      .postOAuthAuthorizePreview(this.previewDto)
      .pipe(
        catchError((error: HttpErrorResponse) => {
          this.handleHttpError(error);

          return EMPTY;
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((response) => {
        if ('redirectUrl' in response) {
          this.previewRedirectError.set(
            this.parsePreviewRedirectError(response.redirectUrl)
          );
          this.viewState.set('preview-redirect-error');

          return;
        }

        this.previewDetails.set(response);
        this.viewState.set('consent');
      });
  }

  private loadUserAndPreview() {
    this.viewState.set('loading');

    this.userService
      .get()
      .pipe(
        catchError((error: HttpErrorResponse) => {
          this.handleHttpError(error);

          return EMPTY;
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((user) => {
        this.handleAuthenticatedUser(user);
      });
  }

  private parsePreviewRedirectError(redirectUrl: string): PreviewRedirectError {
    try {
      const parsed = new URL(redirectUrl);

      return {
        redirectUrl,
        errorCode: parsed.searchParams.get('error'),
        errorDescription: parsed.searchParams.get('error_description'),
        hasAuthorizationCode: parsed.searchParams.has('code'),
        redirectHost: parsed.host
      };
    } catch {
      return {
        redirectUrl,
        errorCode: null,
        errorDescription: null,
        hasAuthorizationCode: false,
        redirectHost: redirectUrl
      };
    }
  }

  /**
   * Replaces the consent form if the browser is still on this page after the
   * redirect, e.g. because the callback of the client opens a native application
   */
  private showConfirmationAfterRedirect({
    isApproved,
    redirectUrl
  }: {
    isApproved: boolean;
    redirectUrl: string;
  }) {
    timer(CONFIRMATION_DELAY_MS)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (!isApproved) {
          this.viewState.set('denied');

          return;
        }

        const redirectError = this.parsePreviewRedirectError(redirectUrl);

        if (redirectError.errorCode && !redirectError.hasAuthorizationCode) {
          this.previewRedirectError.set(redirectError);
          this.viewState.set('preview-redirect-error');

          return;
        }

        this.viewState.set('authorized');
      });
  }

  private submitConsent(dto: OAuthAuthorizeConsentDto) {
    this.isSubmitting.set(true);

    this.dataService
      .postOAuthAuthorizeConsent(dto)
      .pipe(
        catchError((error: HttpErrorResponse) => {
          this.isSubmitting.set(false);
          this.handleHttpError(error);

          return EMPTY;
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(({ redirectUrl }) => {
        this.redirectTo(redirectUrl);

        this.showConfirmationAfterRedirect({
          redirectUrl,
          isApproved: dto.approved
        });
      });
  }
}
