import { UpdateUserSettingDto } from '@ghostfolio/common/dtos';
import type {
  PortfolioReportRule,
  RuleSettings,
  XRayRulesSettings
} from '@ghostfolio/common/interfaces';

import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  input,
  output
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatMenuModule } from '@angular/material/menu';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  addCircleOutline,
  checkmarkCircleOutline,
  ellipsisHorizontal,
  optionsOutline,
  removeCircleOutline,
  warningOutline
} from 'ionicons/icons';
import { DeviceDetectorService } from 'ngx-device-detector';
import { NgxSkeletonLoaderModule } from 'ngx-skeleton-loader';

import { RuleSettingsDialogParams } from './rule-settings-dialog/interfaces/interfaces';
import { GfRuleSettingsDialogComponent } from './rule-settings-dialog/rule-settings-dialog.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonIcon, MatButtonModule, MatMenuModule, NgxSkeletonLoaderModule],
  selector: 'gf-rule',
  styleUrls: ['./rule.component.scss'],
  templateUrl: './rule.component.html'
})
export class GfRuleComponent {
  public readonly categoryName = input<string>();
  public readonly hasPermissionToUpdateUserSettings = input(false);
  public readonly isLoading = input(false);
  public readonly locale = input<string>();
  public readonly rule = input<PortfolioReportRule>();
  public readonly settings =
    input<XRayRulesSettings['AccountClusterRiskCurrentInvestment']>();

  public readonly ruleUpdated = output<UpdateUserSettingDto>();

  private readonly deviceType = computed(() => {
    return this.deviceDetectorService.deviceInfo().deviceType;
  });

  public constructor(
    private destroyRef: DestroyRef,
    private deviceDetectorService: DeviceDetectorService,
    private dialog: MatDialog
  ) {
    addIcons({
      addCircleOutline,
      checkmarkCircleOutline,
      ellipsisHorizontal,
      optionsOutline,
      removeCircleOutline,
      warningOutline
    });
  }

  protected onCustomizeRule(rule: PortfolioReportRule) {
    const dialogRef = this.dialog.open<
      GfRuleSettingsDialogComponent,
      RuleSettingsDialogParams
    >(GfRuleSettingsDialogComponent, {
      autoFocus: 'first-tabbable',
      data: {
        rule,
        categoryName: this.categoryName(),
        locale: this.locale(),
        settings: this.settings()
      },
      width: this.deviceType() === 'mobile' ? '100vw' : '50rem'
    });

    dialogRef
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((settings: RuleSettings) => {
        if (settings) {
          this.ruleUpdated.emit({
            xRayRules: {
              [rule.key]: settings
            }
          });
        }
      });
  }

  protected onUpdateRule(rule: PortfolioReportRule) {
    const settings: UpdateUserSettingDto = {
      xRayRules: {
        [rule.key]: { isActive: !rule.isActive }
      }
    };

    this.ruleUpdated.emit(settings);
  }
}
