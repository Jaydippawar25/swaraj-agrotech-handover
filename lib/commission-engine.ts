import type { CommissionConfig } from "./types";

/**
 * Commission Engine Core Logic
 */

export interface CommissionDistribution {
  recipientId: string;
  sponsorPosition: number; // 1 = Seller, 2 = Sponsor 1, 3 = Sponsor 2, etc.
  amountPaise: number;
}

/**
 * Distributes a pool of paise among a chain of recipients based on percentage distributions.
 * Validates the percentages total exactly 100.
 * Uses integer math to distribute exactly the pool amount, assigning any rounding remainder to the seller (position 1).
 */
export function calculateCommissionDistribution(
  commissionPoolPaise: number,
  chainRecipientIds: string[], // Ordered from Seller [0] to highest sponsor
  distributions: number[] // e.g. [60, 40]
): CommissionDistribution[] {
  if (chainRecipientIds.length === 0) return [];
  if (chainRecipientIds.length !== distributions.length) {
    throw new Error('Chain length does not match distribution length');
  }
  
  // Validate total is 100% exactly
  const totalPercentage = distributions.reduce((sum, p) => sum + p, 0);
  if (totalPercentage !== 100) {
    throw new Error('Commission distribution must total exactly 100%');
  }

  const results: CommissionDistribution[] = [];
  let allocatedPaise = 0;

  for (let i = 0; i < chainRecipientIds.length; i++) {
    // Math.floor to ensure we don't invent money due to floating points
    const share = Math.floor((commissionPoolPaise * distributions[i]) / 100);
    results.push({
      recipientId: chainRecipientIds[i],
      sponsorPosition: i + 1,
      amountPaise: share,
    });
    allocatedPaise += share;
  }

  // Handle rounding remainders (usually 1 or 2 paise max)
  // Give the remainder to the seller (position 1, index 0)
  const remainder = commissionPoolPaise - allocatedPaise;
  if (remainder > 0 && results.length > 0) {
    results[0].amountPaise += remainder;
  }

  return results;
}

/**
 * Calculates the total commission pool from an order total using the overall commission percentage.
 */
export function calculateCommissionPool(orderTotalPaise: number, overallPercentage: number): number {
  return Math.floor((orderTotalPaise * overallPercentage) / 100);
}

/**
 * Resolves the appropriate distribution array based on the chain length.
 */
export function getDistributionForChainLength(chainLength: number, config: CommissionConfig): number[] {
  switch (chainLength) {
    case 1: return config.distributions.length1;
    case 2: return config.distributions.length2;
    case 3: return config.distributions.length3;
    case 4: return config.distributions.length4;
    case 5: return config.distributions.length5;
    default:
      if (chainLength > 5) return config.distributions.length5;
      throw new Error('Invalid chain length');
  }
}

