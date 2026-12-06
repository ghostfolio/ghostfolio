import { BrokerSourceRow } from '@ghostfolio/common/interfaces/broker-import.interface';

import { Big } from 'big.js';

import { BrokerAdapter } from './broker-adapter';

/** Candidate eligibility is independent of source ordering and of earlier assignments. */
export function compatibleCost(
  cost: BrokerSourceRow,
  activity: BrokerSourceRow,
  adapter: BrokerAdapter
): boolean {
  if (
    !['BUY', 'SELL', 'DIVIDEND'].includes(activity.kind) ||
    !new Big(cost.amount).lt(0) ||
    cost.currency !== activity.currency ||
    cost.operationDate !== activity.operationDate
  )
    return false;
  if (cost.isin && cost.isin !== activity.isin) return false;
  const referenced =
    !!cost.orderReference && cost.orderReference === activity.orderReference;
  if (cost.orderReference && !referenced) return false;
  if (!cost.isin && !referenced) return false;
  if (cost.kind === 'FEE') return ['BUY', 'SELL'].includes(activity.kind);
  if (cost.attachment === 'SALE') return activity.kind === 'SELL';
  if (cost.attachment === 'TRADE')
    return ['BUY', 'SELL'].includes(activity.kind);
  if (cost.attachment === 'DIVIDEND') {
    const family = adapter.incomeGroup?.(cost);
    return (
      activity.kind === 'DIVIDEND' &&
      !!family &&
      family === adapter.incomeGroup?.(activity) &&
      cost.valueDate === activity.valueDate &&
      new Big(activity.amount).gt(0) &&
      new Big(cost.amount).abs().lte(activity.amount)
    );
  }
  return false;
}
export function automaticallyMatchesCost(
  cost: BrokerSourceRow,
  activity: BrokerSourceRow,
  adapter: BrokerAdapter
): boolean {
  if (!compatibleCost(cost, activity, adapter)) return false;
  if (cost.orderReference)
    return cost.orderReference === activity.orderReference;
  // The complete compound identity, family, two dates, currency and amount are
  // mandatory. Adjacency and a date alone never establish a tax relationship.
  return (
    cost.attachment === 'DIVIDEND' && !!cost.isin && cost.isin === activity.isin
  );
}
