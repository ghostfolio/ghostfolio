import { TRY_SUBSCRIPTION_MAIL_HREF } from '@ghostfolio/common/config';
import { hasPermission, permissions } from '@ghostfolio/common/permissions';
import { publicRoutes } from '@ghostfolio/common/routes/routes';
import { GfMembershipCardComponent } from '@ghostfolio/ui/membership-card';
import { GfPremiumIndicatorComponent } from '@ghostfolio/ui/premium-indicator';

import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  Inject,
  OnInit
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef
} from '@angular/material/dialog';
import { RouterModule } from '@angular/router';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowForwardOutline, checkmarkCircleOutline } from 'ionicons/icons';
import ms from 'ms';
import { interval } from 'rxjs';
import { take, tap } from 'rxjs/operators';

import type { SubscriptionInterstitialDialogParams } from './interfaces/interfaces';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'd-flex flex-column flex-grow-1 h-100' },
  imports: [
    GfMembershipCardComponent,
    GfPremiumIndicatorComponent,
    IonIcon,
    MatButtonModule,
    MatDialogModule,
    RouterModule
  ],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  selector: 'gf-subscription-interstitial-dialog',
  styleUrls: ['./subscription-interstitial-dialog.scss'],
  templateUrl: 'subscription-interstitial-dialog.html'
})
export class GfSubscriptionInterstitialDialogComponent implements OnInit {
  private static readonly SKIP_BUTTON_DELAY_IN_SECONDS = 5;
  private static readonly VARIANTS_COUNT = 4;

  public remainingSkipButtonDelay =
    GfSubscriptionInterstitialDialogComponent.SKIP_BUTTON_DELAY_IN_SECONDS;
  public routerLinkPricing = publicRoutes.pricing.routerLink;
  public trySubscriptionMailHref = TRY_SUBSCRIPTION_MAIL_HREF;
  public variantIndex: number;

  public constructor(
    private changeDetectorRef: ChangeDetectorRef,
    @Inject(MAT_DIALOG_DATA) public data: SubscriptionInterstitialDialogParams,
    private destroyRef: DestroyRef,
    public dialogRef: MatDialogRef<GfSubscriptionInterstitialDialogComponent>
  ) {
    const isEligibleForTrial =
      !this.data.user?.subscription?.subscribedAt &&
      hasPermission(
        this.data.user?.permissions,
        permissions.updateUserSettings
      );

    const variantsCount = isEligibleForTrial
      ? GfSubscriptionInterstitialDialogComponent.VARIANTS_COUNT + 1
      : GfSubscriptionInterstitialDialogComponent.VARIANTS_COUNT;

    this.variantIndex = Math.floor(Math.random() * variantsCount);

    addIcons({ arrowForwardOutline, checkmarkCircleOutline });
  }

  public ngOnInit() {
    interval(ms('1 second'))
      .pipe(
        take(
          GfSubscriptionInterstitialDialogComponent.SKIP_BUTTON_DELAY_IN_SECONDS
        ),
        tap(() => {
          this.remainingSkipButtonDelay--;

          this.changeDetectorRef.markForCheck();
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
  }

  public closeDialog() {
    this.dialogRef.close({});
  }
}
