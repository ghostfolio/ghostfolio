import { WHERE_ACCOUNT_NOT_EXCLUDED } from '@ghostfolio/api/helper/account.helper';
import {
  NON_INVESTMENT_ACTIVITY_TYPES,
  TAG_ID_DRAFT,
  TAG_ID_EXCLUDE_FROM_ANALYSIS
} from '@ghostfolio/common/config';

import { Prisma, Type as ActivityType } from '@prisma/client';
import { endOfToday, isAfter } from 'date-fns';
import { uniqBy } from 'lodash-es';

export const WHERE_ACTIVITY_NOT_DRAFT: Prisma.OrderWhereInput = {
  tags: {
    none: {
      id: TAG_ID_DRAFT
    }
  }
};

export const WHERE_ACTIVITY_NOT_EXCLUDED: Prisma.OrderWhereInput = {
  OR: [{ account: null }, { account: WHERE_ACCOUNT_NOT_EXCLUDED }],
  tags: {
    none: {
      id: TAG_ID_EXCLUDE_FROM_ANALYSIS
    }
  }
};

export function getTagsWithDraftTag<T extends { id: string }>({
  date,
  draftTag,
  endOfTodayDate = endOfToday(),
  originalDate,
  tags,
  type
}: {
  date: Date;
  draftTag: T;
  endOfTodayDate?: Date;
  originalDate?: Date;
  tags: T[];
  type: ActivityType;
}) {
  if (!isDraftTagToBeAssigned({ date, endOfTodayDate, originalDate, type })) {
    return tags;
  }

  return uniqBy([...tags, draftTag], 'id');
}

export function isActivityInFuture({
  date,
  endOfTodayDate = endOfToday()
}: {
  date: Date;
  endOfTodayDate?: Date;
}) {
  return isAfter(date, endOfTodayDate);
}

export function isDraftTagToBeAssigned({
  date,
  endOfTodayDate = endOfToday(),
  originalDate,
  type
}: {
  date: Date;
  endOfTodayDate?: Date;
  originalDate?: Date;
  type: ActivityType;
}) {
  if (NON_INVESTMENT_ACTIVITY_TYPES.includes(type)) {
    return false;
  }

  if (!isActivityInFuture({ date, endOfTodayDate })) {
    return false;
  }

  // Assign only when the date newly moves into the future, so that a tag the
  // user has removed is not restored by an unrelated change
  return originalDate
    ? !isActivityInFuture({ endOfTodayDate, date: originalDate })
    : true;
}
