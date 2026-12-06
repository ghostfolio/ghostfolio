import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor
} from '@nestjs/common';

@Injectable()
export class ValidateTargetAllocationsKeysInterceptor implements NestInterceptor {
  public intercept(context: ExecutionContext, next: CallHandler) {
    const { body } = context.switchToHttp().getRequest();
    const targets = body?.targetAllocations;

    // Nest's ValidationPipe strips these keys before DTO validation runs.
    if (
      targets &&
      ['__proto__', 'constructor', 'prototype'].some((key) => {
        return Object.hasOwn(targets, key);
      })
    ) {
      throw new BadRequestException('Invalid target allocation identifier');
    }

    return next.handle();
  }
}
