import type { Property } from '@ghostfolio/prisma/browser';

export interface UpdatePropertyResponse extends Pick<
  Property,
  'key' | 'value'
> {}
