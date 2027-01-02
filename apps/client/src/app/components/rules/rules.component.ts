import { GfRuleComponent } from '@ghostfolio/client/components/rule/rule.component';
import { UpdateUserSettingDto } from '@ghostfolio/common/dtos';
import type {
  PortfolioReportRule,
  XRayRulesSettings
} from '@ghostfolio/common/interfaces';

import {
  ChangeDetectionStrategy,
  Component,
  input,
  output
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [GfRuleComponent, MatButtonModule, MatCardModule],
  selector: 'gf-rules',
  styleUrls: ['./rules.component.scss'],
  templateUrl: './rules.component.html'
})
export class GfRulesComponent {
  public readonly categoryName = input<string>();
  public readonly hasPermissionToUpdateUserSettings = input.required<boolean>();
  public readonly isLoading = input.required<boolean>();
  public readonly locale = input<string>();
  public readonly rules = input.required<PortfolioReportRule[]>();
  public readonly settings = input<XRayRulesSettings>();

  public readonly rulesUpdated = output<UpdateUserSettingDto>();

  protected onRuleUpdated(event: UpdateUserSettingDto) {
    this.rulesUpdated.emit(event);
  }
}
