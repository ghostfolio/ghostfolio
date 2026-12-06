import { CommonModule } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';
import { MatPaginatorModule } from '@angular/material/paginator';
import { MatSortModule } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { moduleMetadata } from '@storybook/angular-vite';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { NgxSkeletonLoaderModule } from 'ngx-skeleton-loader';

import { GfEntityLogoComponent } from '../entity-logo';
import { EntityLogoImageSourceService } from '../entity-logo/entity-logo-image-source.service';
import { EntityLogoImageSourceServiceMock } from '../mocks/entity-logo-image-source.service.mock';
import { holdings } from '../mocks/holdings';
import { GfValueComponent } from '../value';
import { GfHoldingsTableComponent } from './holdings-table.component';

export default {
  title: 'Holdings Table',
  component: GfHoldingsTableComponent,
  decorators: [
    moduleMetadata({
      imports: [
        CommonModule,
        GfEntityLogoComponent,
        GfValueComponent,
        MatButtonModule,
        MatDialogModule,
        MatPaginatorModule,
        MatSortModule,
        MatTableModule,
        NgxSkeletonLoaderModule
      ],
      providers: [
        {
          provide: EntityLogoImageSourceService,
          useValue: new EntityLogoImageSourceServiceMock()
        }
      ]
    })
  ]
} as Meta<GfHoldingsTableComponent>;

type Story = StoryObj<GfHoldingsTableComponent>;

export const Loading: Story = {
  args: {
    hasPermissionToOpenDetails: false,
    hasPermissionToShowQuantities: true,
    hasPermissionToShowValues: true,
    holdings: undefined,
    locale: 'en-US',
    pageSize: Number.MAX_SAFE_INTEGER
  }
};

export const Default: Story = {
  args: {
    holdings,
    hasPermissionToOpenDetails: false,
    hasPermissionToShowQuantities: true,
    hasPermissionToShowValues: true,
    locale: 'en-US',
    pageSize: Number.MAX_SAFE_INTEGER
  }
};

export const Simple: Story = {
  args: {
    ...Default.args,
    mode: 'simple'
  }
};
