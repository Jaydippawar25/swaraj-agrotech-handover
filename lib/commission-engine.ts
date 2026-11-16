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
 * Model 1: Calculates direct referral commission (Stage 1).
 * Paid to the direct sponsor when a member makes a qualifying purchase.
 * Default: 10% of the commission base paise.
 */
export function calculateDirectCommission(
  basePaise: number,
  directPercentage: number = 10
): number {
  if (!Number.isFinite(basePaise) || basePaise <= 0) return 0;
  if (!Number.isFinite(directPercentage) || directPercentage <= 0) return 0;
  return Math.floor((basePaise * directPercentage) / 100);
}

/**
 * Model 1: Calculates chain completion bonus (Stage 2).
 * Paid to the sponsor when an independent 5-person active chain completes
 * under a direct referral leg.
 * Calculated as 10% of the direct referral member's qualifying purchase paise.
 */
export function calculateChainCompletionBonus(
  directMemberQualifyingPaise: number,
  chainBonusPercentage: number = 10
): number {
  if (!Number.isFinite(directMemberQualifyingPaise) || directMemberQualifyingPaise <= 0) return 0;
  if (!Number.isFinite(chainBonusPercentage) || chainBonusPercentage <= 0) return 0;
  return Math.floor((directMemberQualifyingPaise * chainBonusPercentage) / 100);
}

/**
 * Model 1: Calculates the sponsor's total allowed direct referral capacity based on
 * how many 5-member chains (legs) they have completed.
 *
 * Rules:
 * - Starts with an initial limit (e.g. 30 direct members).
 * - For every milestone of completed 5-member chains (e.g. every 10 completed chains),
 *   unlocks an additional batch of direct slots (e.g. +10 slots).
 *
 * Examples:
 * - 0 completed chains  -> 30 slots (members 1 to 30)
 * - 9 completed chains  -> 30 slots (member 31 is blocked)
 * - 10 completed chains -> 40 slots (members 31 to 40 unlocked!)
 * - 20 completed chains -> 50 slots (members 41 to 50 unlocked!)
 */
export function calculateDirectMemberCapacity(
  completedChainsCount: number,
  initialLimit: number = 30,
  completedLegsRequired: number = 10,
  slotsUnlockedPerMilestone: number = 10
): number {
  if (!Number.isFinite(initialLimit) || initialLimit <= 0) return 0;
  if (!Number.isFinite(completedLegsRequired) || completedLegsRequired <= 0) return initialLimit;
  if (!Number.isFinite(slotsUnlockedPerMilestone) || slotsUnlockedPerMilestone <= 0) return initialLimit;

  const validChainsCount = Math.max(0, Math.floor(completedChainsCount));
  const milestones = Math.floor(validChainsCount / completedLegsRequired);
  return initialLimit + (milestones * slotsUnlockedPerMilestone);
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

