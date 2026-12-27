import { CommonModule } from '@angular/common';
import { RouterTestingModule } from '@angular/router/testing';
import { moduleMetadata } from '@storybook/angular-vite';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { GfPremiumIndicatorComponent } from './premium-indicator.component';

export default {
  title: 'Premium Indicator',
  component: GfPremiumIndicatorComponent,
  decorators: [
    moduleMetadata({
      imports: [CommonModule, RouterTestingModule]
    })
  ]
} as Meta<GfPremiumIndicatorComponent>;

type Story = StoryObj<GfPremiumIndicatorComponent>;

export const Default: Story = {
  args: {}
};

export const WithoutLink = {
  args: {
    enableLink: false
  }
};
