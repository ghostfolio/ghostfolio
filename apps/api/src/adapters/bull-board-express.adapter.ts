import { ExpressAdapter } from '@bull-board/express';

export class BullBoardExpressAdapter extends ExpressAdapter {
  public constructor() {
    super();

    this.app.disable('x-powered-by');
  }
}
