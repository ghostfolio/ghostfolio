import { ExpressAdapter } from '@bull-board/express';

export class BullBoardExpressAdapter extends ExpressAdapter {
  public constructor() {
    super();

    // Bull Board serves its routes from a separate Express app, which sets the
    // X-Powered-By header again after helmet has removed it
    this.app.disable('x-powered-by');
  }
}
