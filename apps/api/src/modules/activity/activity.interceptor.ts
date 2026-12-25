import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { catchError, concatMap, from, throwError, type Observable } from 'rxjs';
import type { RequestContext } from '../../common/request-context';
import type { AccessClaims } from '../auth/token.types';
import { moduleOfPath, type ActivityActionType } from './activity.config';
import { ACTIVITY_ACTION_KEY, AUDIT_READ_KEY, type AuditReadMeta } from './activity.decorators';
import { ActivityService } from './activity.service';
import { refusalCodes, type RefusalCodes } from './refusal-codes';

type AuthedRequest = {
  method?: string;
  route?: { path?: string };
  baseUrl?: string;
  params?: Record<string, string | undefined>;
  auth?: AccessClaims;
  hospigoContext?: RequestContext;
};

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * THE central log (global, so no route can skip it): every write of a signed-in person writes one activity line,
 * success or failure, and every route marked @AuditRead writes one when a sensitive record is opened. A feature
 * that already wrote its own line for the request is not logged twice. Nothing of the body is ever read; a
 * refused request keeps only the codes of its refusal (see refusal-codes).
 * A failed line of a hospital request never breaks the request (it is reported to the server log); a failed
 * line of an HQ request does, like every HQ action.
 */
@Injectable()
export class ActivityInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly activity: ActivityService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const ctx = req.hospigoContext;
    if (!ctx || !req.auth || ctx.kind === 'PATIENT') {
      return next.handle();
    }
    const facts = this.activity.factsOf(req);
    // the database stamps this module on every audit line the request writes
    ctx.activityModule = moduleOfPath(facts.routePath);

    const read = this.reflector.getAllAndOverride<AuditReadMeta | undefined>(AUDIT_READ_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const isWrite = !READ_METHODS.has(facts.method);
    if (!isWrite && !read) {
      return next.handle();
    }
    const kind = this.reflector.getAllAndOverride<ActivityActionType | undefined>(
      ACTIVITY_ACTION_KEY,
      [context.getHandler(), context.getClass()],
    );

    const log = (result: 'SUCCESS' | 'FAILURE', statusCode: number, why: RefusalCodes = {}) =>
      this.activity.failOpen(ctx, () =>
        this.activity.recordRequest(ctx, facts, {
          result,
          statusCode,
          metadata: why,
          source: read ? 'READ' : 'AUTO',
          ...(read
            ? {
                action: read.action,
                entityType: read.entityType,
                actionType: read.actionType,
                ownLine: read.ownLine,
              }
            : kind
              ? { actionType: kind }
              : {}),
        }),
      );

    return next.handle().pipe(
      concatMap((value) => from(log('SUCCESS', 200).then(() => value))),
      catchError((error: unknown) => {
        const status = error instanceof HttpException ? error.getStatus() : 500;
        return from(log('FAILURE', status, refusalCodes(error))).pipe(
          concatMap(() => throwError(() => error)),
        );
      }),
    );
  }
}
