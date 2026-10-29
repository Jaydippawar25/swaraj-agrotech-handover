import { db, FieldValue } from '../lib/firebase-admin';
import type { CommissionConfig } from './types';
import { 
  calculateCommissionDistribution, 
  calculateCommissionPool, 
  getDistributionForChainLength 
} from './commission-engine';

/**
 * Traverses up the sponsor chain starting from the seller.
 * Fetches up to 5 users.
 * Returns an array of user IDs starting with the seller at index 0.
 */
export async function resolveSponsorChain(transaction: FirebaseFirestore.Transaction, sellerId: string): Promise<string[]> {
  const chain: string[] = [];
  const seen = new Set<string>();
  let currentId: string | null = sellerId;

  while (currentId && chain.length < 5) {
    // SI-6: defend against a corrupt sponsor graph. A cycle would otherwise
    // put the same recipient in the chain twice, and because commission IDs
    // are `comm_{orderId}_{recipientId}` the duplicate writes would collapse
    // onto one document — silently under-distributing the pool.
    // Truncating here yields a shorter chain, which the engine already handles
    // exactly like a genuinely short chain.
    if (seen.has(currentId)) {
      console.error("[commission] sponsor cycle detected; chain truncated", {
        sellerId,
        chain,
        repeated: currentId,
      });
      break;
    }
    seen.add(currentId);
    chain.push(currentId);

    // Read the user document to find their sponsor
    const userRef: FirebaseFirestore.DocumentReference = db.collection('users').doc(currentId);
    const userDoc: FirebaseFirestore.DocumentSnapshot = await transaction.get(userRef);
    
    if (!userDoc.exists) {
      break;
    }
    
    const userData: FirebaseFirestore.DocumentData | undefined = userDoc.data();
    currentId = userData?.sponsorId || null;
  }
  
  return chain;
}

/**
 * M6.4 E2 (SI-29): the amount the commission pool is computed from.
 * v0.7.0 (SI-29 amended, SI-35), in order:
 *   1. the order's private record (`orderCommissionBases/{orderId}`, the base
 *      price minus GST), when verify read one: `privateBases` has the order;
 *   2. else the order's own `commissionBasePaise` (orders from M6.4 to v0.6.0:
 *      the selling price minus GST);
 *   3. else `amountPaise` (before M6.4: every product was 0% then).
 * A base that is present but not a safe integer from 0 to `amountPaise`
 * throws, so nothing is written.
 */
function orderCommissionBasePaise(
  order: FirebaseFirestore.DocumentData,
  privateBases?: ReadonlyMap<string, unknown>
): number {
  let base: unknown;
  if (privateBases?.has(order.id)) base = privateBases.get(order.id);
  else if (order.commissionBasePaise !== undefined) base = order.commissionBasePaise;
  else return order.amountPaise;
  if (!Number.isSafeInteger(base) || (base as number) < 0 || (base as number) > order.amountPaise) {
    throw new Error(`Order ${order.id} has an invalid commission base`);
  }
  return base as number;
}

/**
 * Creates pending commission records for an array of orders within a transaction.
 * MUST BE CALLED BEFORE ANY WRITES IN THE TRANSACTION to obey Firestore rules.
 */
export async function generatePendingCommissionsForOrders(
  transaction: FirebaseFirestore.Transaction,
  orders: FirebaseFirestore.DocumentData[], // Array of Order data objects that include id, amountPaise, sellerId, purchaseId, buyerId
  commissionConfigData: CommissionConfig,
  // v0.7.0: each order's base from its private record, by order id (read by verify).
  privateBases?: ReadonlyMap<string, unknown>
) {
  // We need to resolve chains for each unique seller.
  // We'll cache them in memory for this transaction in case multiple orders have the same seller.
  const sellerChains = new Map<string, string[]>();
  
  for (const order of orders) {
    if (!sellerChains.has(order.sellerId)) {
      const chain = await resolveSponsorChain(transaction, order.sellerId);
      sellerChains.set(order.sellerId, chain);
    }
  }
  
  const commissionWrites: { ref: FirebaseFirestore.DocumentReference; data: FirebaseFirestore.DocumentData }[] = [];
  
  for (const order of orders) {
    const chain = sellerChains.get(order.sellerId)!;
    if (chain.length === 0) continue;
    
    const basePaise = orderCommissionBasePaise(order, privateBases);
    const pool = calculateCommissionPool(basePaise, commissionConfigData.overallPercentage);
    if (pool <= 0) continue;
    
    const distribution = getDistributionForChainLength(chain.length, commissionConfigData);
    const distributions = calculateCommissionDistribution(pool, chain, distribution);
    
    for (const dist of distributions) {
      const commId = `comm_${order.id}_${dist.recipientId}`;
      const commRef = db.collection('commissions').doc(commId);
      
      // We check if it exists for idempotency, though in a fresh payment it shouldn't.
      const commDoc = await transaction.get(commRef);
      if (!commDoc.exists) {
        commissionWrites.push({
          ref: commRef,
          data: {
            orderId: order.id,
            purchaseId: order.purchaseId,
            sellerId: order.sellerId,
            buyerId: order.buyerId,
            recipientId: dist.recipientId,
            sponsorPosition: dist.sponsorPosition,
            orderTotalPaise: order.amountPaise,
            commissionPoolPaise: pool,
            amountPaise: dist.amountPaise,
            status: 'pending',
            createdAt: FieldValue.serverTimestamp(),
            availableAt: null,
            reversedAt: null,
            snapshot: {
              overallPercentage: commissionConfigData.overallPercentage,
              distributionUsed: distribution
            }
          }
        });
      }
    }
  }
  
  return commissionWrites;
}
