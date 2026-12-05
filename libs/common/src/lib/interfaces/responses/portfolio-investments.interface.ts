import { InvestmentItem } from '../investment-item.interface';

export interface PortfolioInvestmentsResponse {
  investments: InvestmentItem[];
  savingsRate?: number | null;
  streaks: { currentStreak: number; longestStreak: number };
}
