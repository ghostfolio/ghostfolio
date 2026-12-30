import type { PortfolioDetails } from '../portfolio-details.interface';

export interface PortfolioDetailsResponse extends PortfolioDetails {
  hasError: boolean;
}
