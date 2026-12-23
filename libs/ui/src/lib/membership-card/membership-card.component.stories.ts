import { CommonModule } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { IonIcon } from '@ionic/angular/standalone';
import { moduleMetadata } from '@storybook/angular-vite';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { addYears } from 'date-fns';

import { GfLogoComponent } from '../logo';
import { GfMembershipCardComponent } from './membership-card.component';

export default {
  title: 'Membership Card',
  component: GfMembershipCardComponent,
  decorators: [
    moduleMetadata({
      imports: [
        CommonModule,
        GfLogoComponent,
        IonIcon,
        MatButtonModule,
        RouterModule.forChild([])
      ],
      providers: [{ provide: ActivatedRoute, useValue: {} }]
    })
  ],
  argTypes: {
    hover3d: {
      control: { type: 'boolean' }
    },
    name: {
      control: { type: 'select' },
      options: ['Basic', 'Premium']
    }
  }
} as Meta<GfMembershipCardComponent>;

type Story = StoryObj<GfMembershipCardComponent>;

export const Basic: Story = {
  args: {
    hover3d: false,
    name: 'Basic'
  }
};

export const Premium: Story = {
  args: {
    expiresAt: addYears(new Date(), 1).toLocaleDateString(),
    hasPermissionToCreateApiKey: true,
    hover3d: false,
    name: 'Premium'
  }
};
