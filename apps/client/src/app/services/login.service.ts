import {
  LoginWithAccessTokenDialogParams,
  LoginWithAccessTokenDialogResult
} from '@ghostfolio/client/components/login-with-access-token-dialog/interfaces/interfaces';
import { GfLoginWithAccessTokenDialogComponent } from '@ghostfolio/client/components/login-with-access-token-dialog/login-with-access-token-dialog.component';
import { OAuthReturnUrlService } from '@ghostfolio/client/services/oauth-return-url.service';
import {
  KEY_STAY_SIGNED_IN,
  SettingsStorageService
} from '@ghostfolio/client/services/settings-storage.service';
import { TokenStorageService } from '@ghostfolio/client/services/token-storage.service';
import { UserService } from '@ghostfolio/client/services/user/user.service';
import { NotificationService } from '@ghostfolio/ui/notifications';
import { DataService } from '@ghostfolio/ui/services';

import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, inject, Service } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { StatusCodes } from 'http-status-codes';
import { EMPTY } from 'rxjs';
import { catchError } from 'rxjs/operators';

@Service()
export class LoginService {
  private readonly dataService = inject(DataService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = inject(MatDialog);
  private readonly notificationService = inject(NotificationService);
  private readonly oauthReturnUrlService = inject(OAuthReturnUrlService);
  private readonly router = inject(Router);
  private readonly settingsStorageService = inject(SettingsStorageService);
  private readonly tokenStorageService = inject(TokenStorageService);
  private readonly userService = inject(UserService);

  public openLoginDialog({
    hasPermissionToUseAuthGoogle,
    hasPermissionToUseAuthOidc,
    hasPermissionToUseAuthToken
  }: {
    hasPermissionToUseAuthGoogle: boolean;
    hasPermissionToUseAuthOidc: boolean;
    hasPermissionToUseAuthToken: boolean;
  }) {
    const dialogRef = this.dialog.open<
      GfLoginWithAccessTokenDialogComponent,
      LoginWithAccessTokenDialogParams,
      LoginWithAccessTokenDialogResult
    >(GfLoginWithAccessTokenDialogComponent, {
      autoFocus: false,
      data: {
        hasPermissionToUseAuthGoogle,
        hasPermissionToUseAuthOidc,
        hasPermissionToUseAuthToken,
        accessToken: '',
        title: $localize`Sign in`
      },
      width: '30rem'
    });

    dialogRef
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((data) => {
        if (data?.accessToken) {
          this.dataService
            .loginAnonymous(data.accessToken)
            .pipe(
              catchError((error: HttpErrorResponse) => {
                if (error.status !== StatusCodes.TOO_MANY_REQUESTS) {
                  // The notification for too many requests is handled in the
                  // HttpResponseInterceptor

                  this.notificationService.alert({
                    title: $localize`Oops! Incorrect Security Token.`
                  });
                }

                return EMPTY;
              }),
              takeUntilDestroyed(this.destroyRef)
            )
            .subscribe(({ authToken }) => {
              this.setToken(authToken);
            });
        }
      });
  }

  private setToken(aToken: string) {
    this.tokenStorageService.saveToken(
      aToken,
      this.settingsStorageService.getSetting(KEY_STAY_SIGNED_IN) === 'true'
    );

    // Consume before userService.get() because UserService.fetchUser() emits
    // stateChanged synchronously inside map(), which lets the consent page
    // clear sessionStorage before this subscriber runs.
    const returnUrl = this.oauthReturnUrlService.consume();

    this.userService
      .get()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((user) => {
        const userLanguage = user?.settings?.language;

        if (userLanguage && document.documentElement.lang !== userLanguage) {
          window.location.href = returnUrl
            ? `../${userLanguage}${returnUrl}`
            : `../${userLanguage}`;
        } else if (returnUrl) {
          if (this.router.url !== returnUrl) {
            void this.router.navigateByUrl(returnUrl, { replaceUrl: true });
          }
        } else {
          void this.router.navigate(['/']);
        }
      });
  }
}
