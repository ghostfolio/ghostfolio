import type { Tag } from '@ghostfolio/prisma/browser';

export interface TagResponse extends Pick<Tag, 'id' | 'name' | 'userId'> {}
