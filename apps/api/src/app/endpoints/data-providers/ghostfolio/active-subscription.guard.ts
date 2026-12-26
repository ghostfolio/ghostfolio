import { getRequest } from '@ghostfolio/api/helper/execution-context.helper';
import { SubscriptionType } from '@ghostfolio/common/enums';
import type { RequestWithUser } from '@ghostfolio/common/types';

import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable
} from '@nestjs/common';
import { getReasonPhrase, StatusCodes } from 'http-status-codes';

/**
 * Denies a request of a user whose subscription has expired. The reason in the
 * response lets a self-hosted instance distinguish an expired subscription
 * from an invalid API key. It has to be applied before the HasPermissionGuard,
 * which denies the request without a reason.
 */
@Injectable()
export class ActiveSubscriptionGuard implements CanActivate {
  public canActivate(context: ExecutionContext): boolean {
    const { user } = getRequest<RequestWithUser>(context) ?? {};

    if (
      user?.subscription?.subscribedAt &&
      user.subscription.type === SubscriptionType.Basic
    ) {
      throw new HttpException(
        {
          message: getReasonPhrase(StatusCodes.FORBIDDEN),
          reason: 'SUBSCRIPTION_EXPIRED',
          statusCode: StatusCodes.FORBIDDEN
        },
        StatusCodes.FORBIDDEN
      );
    }

    return true;
  }
}
