import { db, FieldValue } from '../lib/firebase-admin';
import type { CommissionConfig } from './types';
import { 
  calculateCommissionDistribution, 
  calculateCommissionPool, 
  getDistributionForChainLength,
  calculateDirectCommission,
  calculateChainCompletionBonus,
  calculateDirectMemberCapacity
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

export interface BuyerUplineHop {
  uid: string;
  status: string;
  sponsorId: string | null;
  hasPurchased?: boolean;
  qualifyingPurchasePaise?: number;
}

/**
 * Traverses up the sponsor chain starting from the buyer's direct sponsor.
 * Fetches up to maxHops (default: 5) upline sponsors.
 */
export async function resolveBuyerUpline(
  transaction: FirebaseFirestore.Transaction,
  buyerId: string,
  userDocCache: Map<string, FirebaseFirestore.DocumentData | null>,
  maxHops: number = 5
): Promise<BuyerUplineHop[]> {
  const upline: BuyerUplineHop[] = [];
  const seen = new Set<string>([buyerId]);
  let currentId: string | null = buyerId;

  while (currentId && upline.length < maxHops) {
    let userData: FirebaseFirestore.DocumentData | null | undefined = userDocCache.get(currentId);
    if (userData === undefined) {
      const userDocSnap: FirebaseFirestore.DocumentSnapshot = await transaction.get(db.collection('users').doc(currentId));
      userData = userDocSnap.exists ? (userDocSnap.data() || null) : null;
      userDocCache.set(currentId, userData);
    }
    if (!userData || !userData.sponsorId) break;

    const nextSponsorId: string = userData.sponsorId;
    if (seen.has(nextSponsorId)) {
      console.error("[commission] sponsor cycle detected in buyer upline; chain truncated", {
        buyerId,
        upline: upline.map(u => u.uid),
        repeated: nextSponsorId,
      });
      break;
    }
    seen.add(nextSponsorId);

    let sponsorData: FirebaseFirestore.DocumentData | null | undefined = userDocCache.get(nextSponsorId);
    if (sponsorData === undefined) {
      const sponsorDocSnap: FirebaseFirestore.DocumentSnapshot = await transaction.get(db.collection('users').doc(nextSponsorId));
      sponsorData = sponsorDocSnap.exists ? (sponsorDocSnap.data() || null) : null;
      userDocCache.set(nextSponsorId, sponsorData);
    }
    if (!sponsorData) break;

    upline.push({
      uid: nextSponsorId,
      status: sponsorData.status || "active",
      sponsorId: sponsorData.sponsorId || null,
      hasPurchased: sponsorData.hasPurchased,
      qualifyingPurchasePaise: sponsorData.qualifyingPurchasePaise,
    });

    currentId = nextSponsorId;
  }

  return upline;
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
 * Supports Model 1 (10% direct commission + 10% 5-person chain completion bonus)
 * and legacy multi-level distribution.
 */
export async function generatePendingCommissionsForOrders(
  transaction: FirebaseFirestore.Transaction,
  orders: FirebaseFirestore.DocumentData[], // Array of Order data objects that include id, amountPaise, sellerId, purchaseId, buyerId
  commissionConfigData: CommissionConfig,
  // v0.7.0: each order's base from its private record, by order id (read by verify).
  privateBases?: ReadonlyMap<string, unknown>
) {
  const isModel1 =
    commissionConfigData.model === "model1" ||
    (commissionConfigData.directPercentage !== undefined && commissionConfigData.model !== "legacy");

  if (!isModel1) {
    // --- Legacy Multi-Level Distribution (Backward compatible for tests) ---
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

  // --- Model 1: Swaraj 2-Stage Referral Commission ---
  const directPercentage = commissionConfigData.directPercentage ?? 10;
  const chainBonusPercentage = commissionConfigData.chainBonusPercentage ?? 10;
  const chainDepth = commissionConfigData.chainDepth ?? 5;

  const commissionWrites: { ref: FirebaseFirestore.DocumentReference; data: FirebaseFirestore.DocumentData }[] = [];
  const userDocCache = new Map<string, FirebaseFirestore.DocumentData | null>();
  const memberPurchasesCache = new Map<string, FirebaseFirestore.DocumentData | null>();
  const completedChainsInTxn = new Set<string>();
  const sponsorQuotaCache = new Map<string, { completedChainsCount: number; sortedDirectUids: string[] }>();

  for (const order of orders) {
    const basePaise = orderCommissionBasePaise(order, privateBases);
    if (basePaise <= 0) continue;

    const buyerId = order.buyerId;
    if (!buyerId) continue;

    // 1. Fetch or cache buyer profile
    let buyerData = userDocCache.get(buyerId);
    if (buyerData === undefined) {
      const buyerDoc = await transaction.get(db.collection('users').doc(buyerId));
      buyerData = buyerDoc.exists ? (buyerDoc.data() || null) : null;
      userDocCache.set(buyerId, buyerData);
    }

    // 2. Fetch or cache buyer purchase record (memberPurchases collection)
    let buyerPurchase = memberPurchasesCache.get(buyerId);
    if (buyerPurchase === undefined) {
      const bpDoc = await transaction.get(db.collection('memberPurchases').doc(buyerId));
      buyerPurchase = bpDoc.exists ? (bpDoc.data() || null) : null;
      memberPurchasesCache.set(buyerId, buyerPurchase);
    }

    // Record qualifying purchase for buyer
    const buyerQualifyingPaise = buyerPurchase?.qualifyingPurchasePaise || basePaise;
    const bpRef = db.collection('memberPurchases').doc(buyerId);
    commissionWrites.push({
      ref: bpRef,
      data: {
        buyerId,
        hasPurchased: true,
        qualifyingPurchasePaise: buyerQualifyingPaise,
        updatedAt: FieldValue.serverTimestamp()
      }
    });
    memberPurchasesCache.set(buyerId, { hasPurchased: true, qualifyingPurchasePaise: buyerQualifyingPaise });

    // 3. Resolve buyer's upline sponsors (up to chainDepth)
    const upline = await resolveBuyerUpline(transaction, buyerId, userDocCache, chainDepth);
    if (upline.length === 0) continue;

    const directSponsor = upline[0]; // Hop 1: Direct sponsor of the buyer

    // --- STAGE 1: Direct Referral Commission (10%) ---
    // Check if the leg has already concluded (chain completed)
    const directChainMarkerId = `chain_${directSponsor.uid}_${buyerId}`;
    const directChainRef = db.collection('chainCompletions').doc(directChainMarkerId);
    const directChainDoc = await transaction.get(directChainRef);
    const legConcluded = directChainDoc.exists || completedChainsInTxn.has(directChainMarkerId);

    // Direct referral quota check:
    // By default, sponsor earns 10% on first 30 direct members.
    // Completing 10 legs of 5-member chains unlocks +10 additional direct member slots.
    let sponsorQuota = sponsorQuotaCache.get(directSponsor.uid);
    if (!sponsorQuota) {
      // 1. Fetch completed chains count for directSponsor
      const compChainsSnap = await transaction.get(
        db.collection('chainCompletions').where('sponsorId', '==', directSponsor.uid)
      );
      let completedChainsCount = compChainsSnap?.size ?? (compChainsSnap?.docs?.length ?? 0);
      for (const compId of completedChainsInTxn) {
        if (compId.startsWith(`chain_${directSponsor.uid}_`)) {
          completedChainsCount++;
        }
      }

      // 2. Fetch direct referrals of directSponsor to calculate buyer's position
      const directUsersSnap = await transaction.get(
        db.collection('users').where('sponsorId', '==', directSponsor.uid)
      );
      const docs = directUsersSnap?.docs || [];
      const sortedDirects = docs.map((d: FirebaseFirestore.DocumentSnapshot) => {
        const dData = d.data();
        let ts = 0;
        if (dData?.createdAt?.toMillis) ts = dData.createdAt.toMillis();
        else if (typeof dData?.createdAt === 'number') ts = dData.createdAt;
        else if (typeof dData?.createdAt === 'string') ts = new Date(dData.createdAt).getTime();
        return { uid: d.id, ts };
      }).sort((a: { ts: number }, b: { ts: number }) => a.ts - b.ts);

      sponsorQuota = {
        completedChainsCount,
        sortedDirectUids: sortedDirects.map((d: { uid: string }) => d.uid),
      };
      sponsorQuotaCache.set(directSponsor.uid, sponsorQuota);
    }

    const bDirectIdx = sponsorQuota.sortedDirectUids.indexOf(buyerId);
    const buyerDirectPosition = bDirectIdx !== -1 ? bDirectIdx + 1 : sponsorQuota.sortedDirectUids.length + 1;

    const initialDirectLimit = commissionConfigData.initialDirectLimit ?? 30;
    const completedLegsRequired = commissionConfigData.completedLegsRequired ?? 10;
    const slotsUnlockedPerMilestone = commissionConfigData.slotsUnlockedPerMilestone ?? 10;
    const directCapacity = calculateDirectMemberCapacity(
      sponsorQuota.completedChainsCount,
      initialDirectLimit,
      completedLegsRequired,
      slotsUnlockedPerMilestone
    );

    const isDirectQuotaAllowed = buyerDirectPosition <= directCapacity;

    if (!legConcluded && isDirectQuotaAllowed && directSponsor.status === 'active' && directPercentage > 0) {
      const directPaise = calculateDirectCommission(basePaise, directPercentage);
      if (directPaise > 0) {
        const directCommId = `comm_${order.id}_${directSponsor.uid}`;
        const directCommRef = db.collection('commissions').doc(directCommId);
        const directCommDoc = await transaction.get(directCommRef);
        if (!directCommDoc.exists) {
          commissionWrites.push({
            ref: directCommRef,
            data: {
              orderId: order.id,
              purchaseId: order.purchaseId,
              sellerId: order.sellerId,
              buyerId: order.buyerId,
              recipientId: directSponsor.uid,
              sponsorPosition: 1,
              orderTotalPaise: order.amountPaise,
              commissionPoolPaise: directPaise,
              amountPaise: directPaise,
              status: 'pending',
              createdAt: FieldValue.serverTimestamp(),
              availableAt: null,
              reversedAt: null,
              commissionType: 'direct',
              snapshot: {
                overallPercentage: commissionConfigData.overallPercentage,
                model: 'model1',
                commissionType: 'direct',
                directPercentage,
                directPosition: buyerDirectPosition,
                directCapacity,
              }
            }
          });
        }
      }
    }

    // --- STAGE 2: Chain Completion Bonus (10%) ---
    // Triggered when an independent chainDepth (5) active chain forms:
    // e.g. Sponsor (hop 5) -> DirectChild (hop 4) -> Hop3 -> Hop2 -> Hop1 -> Buyer
    if (upline.length >= chainDepth && chainBonusPercentage > 0) {
      const chainSponsor = upline[chainDepth - 1]; // Sponsor at hop 5 (e.g. A)
      const directChild = upline[chainDepth - 2];  // Direct child of sponsor on this leg (e.g. B)

      const chainMarkerId = `chain_${chainSponsor.uid}_${directChild.uid}`;
      if (!completedChainsInTxn.has(chainMarkerId)) {
        const chainRef = db.collection('chainCompletions').doc(chainMarkerId);
        const chainDoc = await transaction.get(chainRef);

        if (!chainDoc.exists) {
          // Check that all chainDepth (5) members in this leg [directChild down to buyer] are active
          const chainMemberUids = [
            ...upline.slice(0, chainDepth - 1).map(u => u.uid),
            buyerId
          ];

          let allActive = true;
          for (const mUid of chainMemberUids) {
            if (mUid === buyerId) continue; // Buyer is active right now
            let mPurchase = memberPurchasesCache.get(mUid);
            if (mPurchase === undefined) {
              const mpDoc = await transaction.get(db.collection('memberPurchases').doc(mUid));
              mPurchase = mpDoc.exists ? (mpDoc.data() || null) : null;
              memberPurchasesCache.set(mUid, mPurchase);
            }
            const mUser = userDocCache.get(mUid);
            const isActiveMember = mPurchase?.hasPurchased === true || mUser?.hasPurchased === true;
            if (!isActiveMember) {
              allActive = false;
              break;
            }
          }

          if (allActive && chainSponsor.status === 'active') {
            // Get directChild's qualifying purchase paise
            let childPurchase = memberPurchasesCache.get(directChild.uid);
            if (childPurchase === undefined) {
              const cpDoc = await transaction.get(db.collection('memberPurchases').doc(directChild.uid));
              childPurchase = cpDoc.exists ? (cpDoc.data() || null) : null;
              memberPurchasesCache.set(directChild.uid, childPurchase);
            }
            const childQualifyingPaise =
              childPurchase?.qualifyingPurchasePaise ||
              directChild.qualifyingPurchasePaise ||
              basePaise;

            const bonusPaise = calculateChainCompletionBonus(childQualifyingPaise, chainBonusPercentage);
            if (bonusPaise > 0) {
              // 1. Mark chain completed
              commissionWrites.push({
                ref: chainRef,
                data: {
                  sponsorId: chainSponsor.uid,
                  legChildId: directChild.uid,
                  completedAt: FieldValue.serverTimestamp(),
                  triggerOrderId: order.id,
                  triggerBuyerId: order.buyerId,
                  bonusPaise,
                  qualifyingBasePaise: childQualifyingPaise,
                }
              });
              completedChainsInTxn.add(chainMarkerId);

              // 2. Generate chain completion commission record
              const bonusCommId = `comm_${order.id}_${chainSponsor.uid}_chain`;
              const bonusCommRef = db.collection('commissions').doc(bonusCommId);
              const bonusCommDoc = await transaction.get(bonusCommRef);
              if (!bonusCommDoc.exists) {
                commissionWrites.push({
                  ref: bonusCommRef,
                  data: {
                    orderId: order.id,
                    purchaseId: order.purchaseId,
                    sellerId: order.sellerId,
                    buyerId: order.buyerId,
                    recipientId: chainSponsor.uid,
                    sponsorPosition: chainDepth,
                    orderTotalPaise: order.amountPaise,
                    commissionPoolPaise: bonusPaise,
                    amountPaise: bonusPaise,
                    status: 'pending',
                    createdAt: FieldValue.serverTimestamp(),
                    availableAt: null,
                    reversedAt: null,
                    commissionType: 'chain_completion',
                    legChildId: directChild.uid,
                    snapshot: {
                      overallPercentage: commissionConfigData.overallPercentage,
                      model: 'model1',
                      commissionType: 'chain_completion',
                      legChildId: directChild.uid,
                      bonusPercentage: chainBonusPercentage,
                      chainDepth,
                    }
                  }
                });
              }
            }
          }
        }
      }
    }
  }

  return commissionWrites;
}
