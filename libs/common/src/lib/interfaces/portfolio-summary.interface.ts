import { FireWealth } from './fire-wealth.interface';
import { PortfolioPerformance } from './portfolio-performance.interface';

export interface PortfolioSummary extends PortfolioPerformance {
  activityCount: number;
  annualizedPerformancePercent: number;
  annualizedPerformancePercentWithCurrencyEffect: number;
  cash?: number;
  dateOfFirstActivity?: Date;
  dividendYieldPercent: number;
  dividendYieldPercentWithCurrencyEffect: number;
  emergencyFund: {
    assets: number;
    cash: number;
    total: number;
  };
  excludedAccountsAndActivities: number;
  fees: number;
  filteredValueInBaseCurrency?: number;
  filteredValueInPercentage?: number;
  fireWealth: FireWealth;
  grossPerformance: number;
  grossPerformanceWithCurrencyEffect: number;
  hasMissingExchangeRates?: boolean;
  interestInBaseCurrency: number;
  liabilitiesInBaseCurrency: number;
  totalAssetsInBaseCurrency: number;
  totalBuy: number;
  totalCashInBaseCurrency: number;
  totalSell: number;
  totalValueInBaseCurrency?: number;
}
