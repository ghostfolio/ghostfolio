import type { Meta, StoryObj } from '@storybook/angular-vite';

import { GfLogoCarouselComponent } from './logo-carousel.component';

const meta: Meta<GfLogoCarouselComponent> = {
  title: 'Logo Carousel',
  component: GfLogoCarouselComponent
};

export default meta;
type Story = StoryObj<GfLogoCarouselComponent>;

export const Default: Story = {};
