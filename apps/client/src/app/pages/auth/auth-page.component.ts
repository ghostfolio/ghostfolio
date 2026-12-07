import { OAuthReturnUrlService } from '@ghostfolio/client/services/oauth-return-url.service';
import {
  KEY_STAY_SIGNED_IN,
  SettingsStorageService
} from '@ghostfolio/client/services/settings-storage.service';
import { TokenStorageService } from '@ghostfolio/client/services/token-storage.service';
import { DataService } from '@ghostfolio/ui/services';

import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { EMPTY } from 'rxjs';
import { catchError } from 'rxjs/operators';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'gf-auth-page',
  styleUrls: ['./auth-page.scss'],
  templateUrl: './auth-page.html'
})
export class GfAuthPageComponent implements OnInit {
  public constructor(
    private dataService: DataService,
    private destroyRef: DestroyRef,
    private oauthReturnUrlService: OAuthReturnUrlService,
    private route: ActivatedRoute,
    private router: Router,
    private settingsStorageService: SettingsStorageService,
    private tokenStorageService: TokenStorageService
  ) {}

  public ngOnInit() {
    const code = new URLSearchParams(this.route.snapshot.fragment ?? '').get(
      'code'
    );

    if (!code) {
      this.navigateToHome();

      return;
    }

    this.dataService
      .exchangeOAuthLoginCode(code)
      .pipe(
        catchError(() => {
          this.navigateToHome();

          return EMPTY;
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(({ authToken }) => {
        this.tokenStorageService.saveToken(
          authToken,
          this.settingsStorageService.getSetting(KEY_STAY_SIGNED_IN) === 'true'
        );

        const returnUrl = this.oauthReturnUrlService.consume();

        if (returnUrl) {
          void this.router.navigateByUrl(returnUrl, { replaceUrl: true });
        } else {
          this.navigateToHome();
        }
      });
  }

  private navigateToHome() {
    // Replace the URL with the login code in the browser history
    void this.router.navigate(['/'], { replaceUrl: true });
  }
}
