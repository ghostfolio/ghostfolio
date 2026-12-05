import type { AppViewRoute } from '@bull-board/api/typings/app';
import { ExpressAdapter } from '@bull-board/express';
import { NextFunction, Request, Response } from 'express';

const GOOGLE_FONTS_STYLESHEET_REGEX =
  /<link[^>]+href="https:\/\/fonts\.googleapis\.com\/[^"]*"[^>]*>\s*/g;

export class BullBoardExpressAdapter extends ExpressAdapter {
  public constructor() {
    super();

    // Bull Board serves its routes from a separate Express app, which sets the
    // X-Powered-By header again after helmet has removed it
    this.app.disable('x-powered-by');
  }

  // Render the entry page without the Google Fonts stylesheet: the content
  // security policy blocks it, and without the policy, each visit sends the IP
  // address of the user to Google. The page falls back to the system font.
  public override setEntryRoute(routeDef: AppViewRoute) {
    this.app[routeDef.method](
      routeDef.route,
      (_request: Request, response: Response, next: NextFunction) => {
        const { name, params } = routeDef.handler({
          basePath: this.basePath,
          uiConfig: this.uiConfig
        });

        response.render(name, params, (error, html) => {
          if (error) {
            return next(error);
          }

          response.send(html.replace(GOOGLE_FONTS_STYLESHEET_REGEX, ''));
        });
      }
    );

    return this;
  }
}
