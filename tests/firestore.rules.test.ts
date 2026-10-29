import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment
} from "@firebase/rules-unit-testing";
import { describe, it, beforeAll, afterAll, beforeEach, vi } from "vitest";
import {
  doc,
  setDoc,
  getDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  Timestamp
} from "firebase/firestore";
import { readFileSync } from "fs";
import { resolve } from "path";

let testEnv: RulesTestEnvironment;

// M6.3 D4 (owner-approved, D3 review): the first case also absorbs the rules
// environment's warm-up, which ran over the 5 s default under the full suite's
// parallel load (D3 tooling run 1). A file-level timeout only; no assertion changes.
vi.setConfig({ testTimeout: 15_000 });

beforeAll(async () => {
  const rules = readFileSync(resolve(__dirname, "../firestore.rules"), "utf8");
  testEnv = await initializeTestEnvironment({
    projectId: "demo-swaraj-agrotech",
    firestore: {
      rules,
      host: "127.0.0.1",
      port: 8080,
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

afterAll(async () => {
  await testEnv.cleanup();
});

describe("Swaraj Agrotech Firestore Rules - M1.1", () => {
  const seedUser = async (uid: string, roles: string[], status = "active", sponsorId = "sponsor1") => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "users", uid), { uid, name: uid + "_name", roles, status, sponsorId });
    });
  };

  describe("USERS & SPONSORS", () => {
    // v0.5.3 fix 1 (pre-approved): no sponsor change from the browser; a
    // superadmin uses PATCH /api/admin/users/[uid]. Was assertSucceeds.
    it("1. Superadmin cannot update sponsorId from the client SDK, even if valid", async () => {
      await seedUser("alice", ["client"]);
      await seedUser("new_sponsor", ["client"]);
      await seedUser("super1", ["superadmin"]);
      const db = testEnv.authenticatedContext("super1").firestore();
      await assertFails(updateDoc(doc(db, "users", "alice"), { sponsorId: "new_sponsor" }));
    });

    it("2. Superadmin CANNOT set self as sponsor (prevent self sponsor)", async () => {
      await seedUser("alice", ["client"]);
      await seedUser("super1", ["superadmin"]);
      const db = testEnv.authenticatedContext("super1").firestore();
      await assertFails(updateDoc(doc(db, "users", "alice"), { sponsorId: "alice" }));
    });
    
    it("3. Superadmin CANNOT set non-client as sponsor", async () => {
      await seedUser("alice", ["client"]);
      await seedUser("admin1", ["admin"]); // no client role
      await seedUser("super1", ["superadmin"]);
      const db = testEnv.authenticatedContext("super1").firestore();
      await assertFails(updateDoc(doc(db, "users", "alice"), { sponsorId: "admin1" }));
    });

    // v0.5.3 fix 1 (pre-approved): as test 1. Was assertSucceeds.
    it("4. Superadmin cannot set a null sponsor from the client SDK", async () => {
      await seedUser("alice", ["client"]);
      await seedUser("super1", ["superadmin"]);
      const db = testEnv.authenticatedContext("super1").firestore();
      await assertFails(updateDoc(doc(db, "users", "alice"), { sponsorId: null }));
    });

    it("5. Admin / Client CANNOT change sponsorId", async () => {
      await seedUser("alice", ["client"]);
      await seedUser("new_sponsor", ["client"]);
      await seedUser("admin1", ["admin"]);
      const db = testEnv.authenticatedContext("admin1").firestore();
      const dbClient = testEnv.authenticatedContext("alice").firestore();
      await assertFails(updateDoc(doc(db, "users", "alice"), { sponsorId: "new_sponsor" }));
      await assertFails(updateDoc(doc(dbClient, "users", "alice"), { sponsorId: "new_sponsor" }));
    });
  });

  describe("PRODUCT LISTINGS", () => {
    beforeEach(async () => {
      await seedUser("client1", ["client"]);
      await seedUser("client2", ["client"]);
      await seedUser("admin1", ["admin"]);
      await seedUser("admin_client", ["admin", "client"]);
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), "products", "prod1"), { active: true });
        await setDoc(doc(context.firestore(), "products", "inactive_prod"), { active: false });
      });
    });

    const listingData = (sellerId: string, sellerName: string, sponsorId: string | null = "sponsor1") => ({
      productId: "prod1",
      sellerId,
      sellerName,
      sponsorId,
      active: true,
      availableQty: 100,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    // M6.4 E3a (pre-approved, plan §6.2): listings are written by the server
    // only (X7), so L1 and L3 now fail too; L2 and L4–L6 are unchanged.
    it("L1. Client cannot create a listing from the client SDK (M6.4 E3a: server only)", async () => {
      const db = testEnv.authenticatedContext("client1").firestore();
      await assertFails(setDoc(doc(db, "productListings", "prod1_client1"), listingData("client1", "client1_name")));
    });

    it("L2. Admin-only user CANNOT create listing", async () => {
      const db = testEnv.authenticatedContext("admin1").firestore();
      await assertFails(setDoc(doc(db, "productListings", "prod1_admin1"), listingData("admin1", "admin1_name")));
    });
    
    it("L3. Admin+Client user cannot create a listing from the client SDK either (M6.4 E3a: server only)", async () => {
      const db = testEnv.authenticatedContext("admin_client").firestore();
      await assertFails(setDoc(doc(db, "productListings", "prod1_admin_client"), listingData("admin_client", "admin_client_name")));
    });

    it("L4. Deterministic ID enforced", async () => {
      const db = testEnv.authenticatedContext("client1").firestore();
      await assertFails(setDoc(doc(db, "productListings", "random_id"), listingData("client1", "client1_name")));
    });

    it("L5. Forged sellerName -> DENY", async () => {
      const db = testEnv.authenticatedContext("client1").firestore();
      await assertFails(setDoc(doc(db, "productListings", "prod1_client1"), listingData("client1", "fake_name")));
    });
    it("L6. Cannot create listing for inactive global product -> DENY", async () => {
      const db = testEnv.authenticatedContext("client1").firestore();
      const data = listingData("client1", "client1_name");
      data.productId = "inactive_prod"; // Assume this product is inactive
      await assertFails(setDoc(doc(db, "productListings", "inactive_prod_client1"), data));
    });
  });

  describe("PURCHASES", () => {
    it("P1. Buyer cannot create purchase directly (M3 Server Auth)", async () => {
      const db = testEnv.authenticatedContext("buyer1").firestore();
      await assertFails(setDoc(doc(db, "purchases", "p1"), {
        buyerId: "buyer1", amountPaise: 1000, currency: "INR", status: "pending", paymentMethod: "razorpay", createdAt: serverTimestamp()
      }));
    });
    
    it("P3. Cannot update purchase fields (deny all direct)", async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), "purchases", "p1"), { buyerId: "buyer1", amountPaise: 1000 });
      });
      const db = testEnv.authenticatedContext("buyer1").firestore();
      const adminDb = testEnv.authenticatedContext("admin1").firestore();
      await assertFails(updateDoc(doc(db, "purchases", "p1"), { amountPaise: 2000 }));
      await assertFails(updateDoc(doc(adminDb, "purchases", "p1"), { amountPaise: 2000 }));
    });
  });

  describe("ORDERS", () => {
    beforeEach(async () => {
      await seedUser("seller1", ["client"]);
      await seedUser("buyer1", ["client"]);
      await testEnv.withSecurityRulesDisabled(async (context) => {
        // Set sponsor for seller1
        await setDoc(doc(context.firestore(), "users", "seller1"), { uid: "seller1", roles: ["client"], status: "active", sponsorId: "sponsor-seller" });
        await setDoc(doc(context.firestore(), "products", "prod1"), { active: true, name: "Apple", price: 50 });
        // M6.4 E3a (pre-approved fixture, plan §6.2): sizes and offers.
        await setDoc(doc(context.firestore(), "productListings", "prod1_seller1"), { active: true, offers: { standard: { packSize: 1, availablePacks: 100, active: true } } });
        
        // Seed purchases
        await setDoc(doc(context.firestore(), "purchases", "p1"), { buyerId: "buyer1" });
      });
    });

    const validOrder = {
      purchaseId: "p1", buyerId: "buyer1", sellerId: "seller1", sponsorId: "sponsor-seller",
      items: [{ productId: "prod1", nameSnapshot: "Apple", pricePaiseSnapshot: 5000, qty: 1 }],
      amountPaise: 5000, currency: "INR", status: "pending", deliveryStatus: "pending", paymentMethod: "razorpay"
    };

    it("O1. Client CANNOT create order directly (M3 Server Auth)", async () => {
      const db = testEnv.authenticatedContext("buyer1").firestore();
      await assertFails(setDoc(doc(db, "orders", "o1"), { ...validOrder, createdAt: serverTimestamp() }));
    });

    it("O7. Direct update to order -> DENY", async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), "orders", "o1"), validOrder);
      });
      const db = testEnv.authenticatedContext("buyer1").firestore();
      const sellerDb = testEnv.authenticatedContext("seller1").firestore();
      const adminDb = testEnv.authenticatedContext("admin1").firestore();
      await assertFails(updateDoc(doc(db, "orders", "o1"), { status: "paid" }));
      await assertFails(updateDoc(doc(sellerDb, "orders", "o1"), { status: "paid" }));
      await assertFails(updateDoc(doc(adminDb, "orders", "o1"), { status: "paid" }));
    });
  });

  describe("M5.1a I-01 — invite role is constrained at signup", () => {
    const futureTs = () => Timestamp.fromDate(new Date(Date.now() + 7 * 24 * 3600 * 1000));

    const seedInvite = async (token: string, role: string | null, sponsorId: string | null = "sponsor1") => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const data: Record<string, unknown> = {
          token,
          sponsorId,
          sponsorName: "Sponsor",
          createdBy: "creator1",
          status: "pending",
          expiresAt: futureTs(),
        };
        if (role !== null) data.role = role;
        await setDoc(doc(context.firestore(), "invites", token), data);
        // v0.5.3 fix 4 (pre-approved): the invite's sponsor must exist as an
        // active client when the invite is used, so the helper seeds one.
        if (sponsorId !== null) {
          await setDoc(doc(context.firestore(), "users", sponsorId), { uid: sponsorId, roles: ["client"], status: "active" });
        }
      });
    };

    // v0.5.1 fix 1 (pre-approved): the user document must be written together
    // with the invite's consumption, as app/invite/[token] does, so the helper
    // now does both in one batch. The user document's fields are unchanged.
    // v0.5.3 fix 3 (pre-approved): the signed-in account carries the email the
    // profile states, as a real sign-up's does.
    const signup = async (uid: string, token: string, roles: string[], sponsorId: string | null = "sponsor1") => {
      const db = testEnv.authenticatedContext(uid, { email: uid + "@example.com" }).firestore();
      const { writeBatch } = await import("firebase/firestore");
      const batch = writeBatch(db);
      batch.update(doc(db, "invites", token), { status: "consumed", consumedBy: uid, consumedAt: serverTimestamp() });
      batch.set(doc(db, "users", uid), {
        uid,
        name: uid + "_name",
        email: uid + "@example.com",
        phone: "+910000000000",
        roles,
        sponsorId,
        status: "active",
        createdBy: "creator1",
        sponsorInviteToken: token,
      });
      return batch.commit();
    };

    it("R1. an invite with role 'superadmin' can no longer mint a superadmin", async () => {
      await seedInvite("tok_super", "superadmin");
      await assertFails(signup("attacker", "tok_super", ["superadmin"]));
    });

    it("R2. an invite with a junk role cannot create a user", async () => {
      await seedInvite("tok_junk", "not_a_real_role");
      await assertFails(signup("junkuser", "tok_junk", ["not_a_real_role"]));
    });

    // M6.4 E1 (pre-approved, plan §6.2): an admin invite creates Admin + client.
    it("R3. an admin invite still works (regression)", async () => {
      await seedInvite("tok_admin", "admin");
      await assertSucceeds(signup("newadmin", "tok_admin", ["admin", "client"]));
    });

    it("R4. an invite with no role still defaults to client (regression)", async () => {
      await seedInvite("tok_norole", null);
      await assertSucceeds(signup("newclient", "tok_norole", ["client"]));
    });

    it("R5. a sponsor-less invite creates a user with sponsorId null (D2)", async () => {
      await seedInvite("tok_nosponsor", "client", null);
      await assertSucceeds(signup("orphanclient", "tok_nosponsor", ["client"], null));
    });

    it("R6. roles must still match the invite exactly (regression)", async () => {
      await seedInvite("tok_client", "client");
      await assertFails(signup("liar", "tok_client", ["admin"]));
    });
  });

  describe("M5.1b §7.2 — bankAccounts is server-only (Q5)", () => {
    const seedBank = async (uid: string) => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), "bankAccounts", uid), {
          uid,
          holderName: "Cleo Client",
          accountNumber: "123456784417",
          last4: "4417",
          ifsc: "HDFC0001234",
          bankName: "HDFC Bank",
        });
      });
    };

    it("B1. The owner cannot READ their own bank account", async () => {
      await seedUser("client1", ["client"]);
      await seedBank("client1");
      const db = testEnv.authenticatedContext("client1").firestore();
      await assertFails(getDoc(doc(db, "bankAccounts", "client1")));
    });

    it("B2. The owner cannot WRITE their own bank account", async () => {
      await seedUser("client1", ["client"]);
      const db = testEnv.authenticatedContext("client1").firestore();
      await assertFails(setDoc(doc(db, "bankAccounts", "client1"), { accountNumber: "999999999" }));
    });

    it("B3. Another user cannot read or write it", async () => {
      await seedUser("client1", ["client"]);
      await seedUser("client2", ["client"]);
      await seedBank("client1");
      const db = testEnv.authenticatedContext("client2").firestore();
      await assertFails(getDoc(doc(db, "bankAccounts", "client1")));
      await assertFails(setDoc(doc(db, "bankAccounts", "client1"), { accountNumber: "999999999" }));
    });

    it("B4. An admin and a superadmin are denied as well", async () => {
      await seedUser("client1", ["client"]);
      await seedUser("admin1", ["admin"]);
      await seedUser("super1", ["superadmin"]);
      await seedBank("client1");

      for (const uid of ["admin1", "super1"]) {
        const db = testEnv.authenticatedContext(uid).firestore();
        await assertFails(getDoc(doc(db, "bankAccounts", "client1")));
        await assertFails(updateDoc(doc(db, "bankAccounts", "client1"), { last4: "0000" }));
        await assertFails(deleteDoc(doc(db, "bankAccounts", "client1")));
      }
    });

    it("B5. An unauthenticated client is denied", async () => {
      await seedBank("client1");
      const db = testEnv.unauthenticatedContext().firestore();
      await assertFails(getDoc(doc(db, "bankAccounts", "client1")));
      await assertFails(setDoc(doc(db, "bankAccounts", "client1"), { accountNumber: "999999999" }));
    });
  });

  // M6.3 D5 (pre-approved, plan §6.2): the units-sold reward system is removed,
  // and so are its two rules blocks; the catch-all now denies both collections
  // to everyone, the owner included.
  describe("M6.3 D5 — rewardProgress and rewardTransactions are now denied", () => {
    const seedOld = async (uid: string) => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), "rewardProgress", uid), { userId: uid, units: 12 });
        await setDoc(doc(context.firestore(), "rewardTransactions", `t_${uid}`), { userId: uid, unitsAdded: 1 });
      });
    };

    it("R1. The owner can no longer read their own progress or transactions", async () => {
      await seedOld("client1");
      const db = testEnv.authenticatedContext("client1").firestore();
      await assertFails(getDoc(doc(db, "rewardProgress", "client1")));
      await assertFails(getDoc(doc(db, "rewardProgress", "client1_missing")));
      await assertFails(getDoc(doc(db, "rewardTransactions", "t_client1")));
    });

    it("R2. Writes stay denied, including the owner's own", async () => {
      await seedOld("client1");
      const db = testEnv.authenticatedContext("client1").firestore();
      await assertFails(setDoc(doc(db, "rewardProgress", "client1"), { userId: "client1", units: 9999 }));
      await assertFails(updateDoc(doc(db, "rewardProgress", "client1"), { units: 1 }));
      await assertFails(deleteDoc(doc(db, "rewardTransactions", "t_client1")));
    });

    it("R3. Admins and unauthenticated clients are denied", async () => {
      await seedUser("admin1", ["admin"]);
      await seedOld("client1");
      for (const db of [testEnv.authenticatedContext("admin1").firestore(), testEnv.unauthenticatedContext().firestore()]) {
        await assertFails(getDoc(doc(db, "rewardProgress", "client1")));
        await assertFails(getDoc(doc(db, "rewardTransactions", "t_client1")));
      }
    });
  });

  describe("FINANCIAL COLLECTIONS", () => {
    const cols = ["commissions", "wallets", "walletTransactions", "payouts"];
    it("F1. Clients and Admins cannot create/update/delete any financial record", async () => {
      const dbC = testEnv.authenticatedContext("client1").firestore();
      const dbA = testEnv.authenticatedContext("admin1").firestore();
      for (const col of cols) {
        await assertFails(setDoc(doc(dbC, col, "1"), { val: 1 }));
        await assertFails(setDoc(doc(dbA, col, "1"), { val: 1 }));
        await assertFails(updateDoc(doc(dbC, col, "1"), { val: 2 }));
        await assertFails(updateDoc(doc(dbA, col, "1"), { val: 2 }));
        await assertFails(deleteDoc(doc(dbC, col, "1")));
        await assertFails(deleteDoc(doc(dbA, col, "1")));
      }
    });
  });
});

describe("M5.2 B7 — products require pricePaise and forbid price (P6 step 3)", () => {
  // Rewritten in B7 under the approved exception (ii) in plan §3/§5: this block
  // replaced the B2 transition cases, which the step-3 rules supersede.
  // M6.4 E2 (pre-approved, plan §6.2): products are written by the server only
  // (X3), so every client write now fails, P1 and P6 included; the cases that
  // already failed are unchanged.
  const seedAdmin = async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "users", "admin1"), { uid: "admin1", roles: ["admin"], status: "active" });
    });
  };

  const product = (extra: Record<string, unknown>) => ({
    name: "Seed",
    pricePaise: 1010,
    imageUrl: "",
    category: "Seeds",
    active: true,
    createdBy: "admin1",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...extra,
  });

  /** A product as the rules would never let a client write it: seeded around them. */
  const seedLegacy = async (data: Record<string, unknown>) => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "products", "p1"), {
        name: "Seed", imageUrl: "", category: "Seeds", active: true, createdBy: "admin1",
        createdAt: Timestamp.now(), updatedAt: Timestamp.now(), ...data,
      });
    });
  };

  it("P1. an admin create with an integer pricePaise is denied from the client SDK (M6.4 E2: server only)", async () => {
    await seedAdmin();
    const db = testEnv.authenticatedContext("admin1").firestore();
    await assertFails(setDoc(doc(db, "products", "p1"), product({})));
  });

  it("P2. a float, negative or missing pricePaise is denied", async () => {
    await seedAdmin();
    const db = testEnv.authenticatedContext("admin1").firestore();
    await assertFails(setDoc(doc(db, "products", "p1"), product({ pricePaise: 1010.5 })));
    await assertFails(setDoc(doc(db, "products", "p2"), product({ pricePaise: -1 })));
    const { pricePaise: _omitted, ...withoutPaise } = product({});
    void _omitted;
    await assertFails(setDoc(doc(db, "products", "p3"), withoutPaise));
  });

  it("P3. a create carrying price is denied, even alongside a valid pricePaise", async () => {
    await seedAdmin();
    const db = testEnv.authenticatedContext("admin1").firestore();
    await assertFails(setDoc(doc(db, "products", "p1"), product({ price: 10.1 })));
  });

  it("P4. an update that leaves or adds price is denied", async () => {
    await seedAdmin();
    const db = testEnv.authenticatedContext("admin1").firestore();
    await seedLegacy({ price: 10.1, pricePaise: 1010 });
    await assertFails(updateDoc(doc(db, "products", "p1"), { active: false, updatedAt: serverTimestamp() }));

    await seedLegacy({ pricePaise: 1010 });
    await assertFails(updateDoc(doc(db, "products", "p1"), { price: 10.1, updatedAt: serverTimestamp() }));
  });

  it("P5. an update may not make pricePaise a float or remove it", async () => {
    await seedAdmin();
    const db = testEnv.authenticatedContext("admin1").firestore();
    // Imported here, not at the top, so the file's pre-M5.2 import list stays untouched.
    const { deleteField } = await import("firebase/firestore");
    await seedLegacy({ pricePaise: 1010 });
    await assertFails(updateDoc(doc(db, "products", "p1"), { pricePaise: 1010.5, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, "products", "p1"), { pricePaise: deleteField(), updatedAt: serverTimestamp() }));
  });

  it("P6. toggling active on a pricePaise-only product is denied from the client SDK (M6.4 E2: server only)", async () => {
    await seedAdmin();
    const db = testEnv.authenticatedContext("admin1").firestore();
    await seedLegacy({ pricePaise: 1010 });
    await assertFails(updateDoc(doc(db, "products", "p1"), { active: false, updatedAt: serverTimestamp() }));
  });
});

describe("M5.2 B6 — refunds is server-only (P5)", () => {
  const seedRefund = async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "refunds", "refund_o1"), { orderId: "o1", buyerId: "client1", amountPaise: 1000 });
    });
  };
  const seedRole = async (uid: string, roles: string[]) => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "users", uid), { uid, roles, status: "active" });
    });
  };

  it("RF1. the buyer the refund is about cannot read or write it", async () => {
    await seedRefund();
    await seedRole("client1", ["client"]);
    const db = testEnv.authenticatedContext("client1").firestore();
    await assertFails(getDoc(doc(db, "refunds", "refund_o1")));
    await assertFails(setDoc(doc(db, "refunds", "refund_o2"), { orderId: "o2" }));
    await assertFails(updateDoc(doc(db, "refunds", "refund_o1"), { amountPaise: 1 }));
    await assertFails(deleteDoc(doc(db, "refunds", "refund_o1")));
  });

  it("RF2. an admin and a superadmin are denied as well", async () => {
    await seedRefund();
    await seedRole("admin1", ["admin"]);
    await seedRole("super1", ["superadmin"]);
    for (const uid of ["admin1", "super1"]) {
      const db = testEnv.authenticatedContext(uid).firestore();
      await assertFails(getDoc(doc(db, "refunds", "refund_o1")));
      await assertFails(setDoc(doc(db, "refunds", "refund_o2"), { orderId: "o2" }));
    }
  });

  it("RF3. an unauthenticated client is denied", async () => {
    await seedRefund();
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, "refunds", "refund_o1")));
  });
});

// M6.3 D2 (additive): the delivery statistics and the money settings are
// server-only. No rule names them, so the catch-all denies every client read
// and write, the owner's included (plan A2, "Shared"; SI-21, SI-25).
describe("M6.3 D2 — delivery statistics and money settings are server-only", () => {
  const DOCS: Array<[string, string, Record<string, unknown>]> = [
    ["deliveryStats", "order_o1", { orderId: "o1", buyerId: "client1", sellerId: "seller1", amountPaise: 1000 }],
    ["memberActivity", "client1", { firstOrderId: "o1" }],
    ["sellerTotals", "client1", { deliveredSalesPaise: 1000, deliveredOrders: 1 }],
    ["moneySettings", "ranks", { steps: [] }],
    ["moneySettingsLog", "log1", { setting: "ranks", byUid: "super1" }],
  ];
  const seed = async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      for (const [col, id, data] of DOCS) await setDoc(doc(db, col, id), data);
      for (const [uid, roles] of [["client1", ["client"]], ["admin1", ["admin"]], ["super1", ["superadmin"]]] as const) {
        await setDoc(doc(db, "users", uid), { uid, roles: [...roles], status: "active" });
      }
    });
  };

  it("M1. the member the document is about cannot read or write it", async () => {
    await seed();
    const db = testEnv.authenticatedContext("client1").firestore();
    for (const [col, id] of DOCS) {
      await assertFails(getDoc(doc(db, col, id)));
      await assertFails(setDoc(doc(db, col, `${id}_new`), { val: 1 }));
      await assertFails(updateDoc(doc(db, col, id), { val: 2 }));
      await assertFails(deleteDoc(doc(db, col, id)));
    }
  });

  it("M2. an admin and a superadmin are denied as well", async () => {
    await seed();
    for (const uid of ["admin1", "super1"]) {
      const db = testEnv.authenticatedContext(uid).firestore();
      for (const [col, id] of DOCS) {
        await assertFails(getDoc(doc(db, col, id)));
        await assertFails(setDoc(doc(db, col, id), { val: 1 }));
      }
    }
  });

  it("M3. an unauthenticated client is denied", async () => {
    await seed();
    const db = testEnv.unauthenticatedContext().firestore();
    for (const [col, id] of DOCS) await assertFails(getDoc(doc(db, col, id)));
  });
});

// M6.3 D3 (additive): team counts, rank unlocks, the reward queue and the
// refresh lease are server-only — the catch-all denies every client, the
// member the document is about included (plan A4–A6; SI-22, SI-23).
describe("M6.3 D3 — rank collections are server-only", () => {
  const DOCS: Array<[string, string, Record<string, unknown>]> = [
    ["teamStats", "client1", { activeMembers: 3, rankId: "two", rankName: "Two" }],
    ["rankUnlocks", "client1_two", { uid: "client1", stepId: "two" }],
    ["rankRewards", "client1_two", { uid: "client1", stepId: "two", status: "pending" }],
    ["rankRefresh", "state", { leaseUntil: null }],
  ];
  const seed = async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      for (const [col, id, data] of DOCS) await setDoc(doc(db, col, id), data);
      for (const [uid, roles] of [["client1", ["client"]], ["admin1", ["admin"]], ["super1", ["superadmin"]]] as const) {
        await setDoc(doc(db, "users", uid), { uid, roles: [...roles], status: "active" });
      }
    });
  };

  it("K1. the member the document is about cannot read or write it", async () => {
    await seed();
    const db = testEnv.authenticatedContext("client1").firestore();
    for (const [col, id] of DOCS) {
      await assertFails(getDoc(doc(db, col, id)));
      await assertFails(setDoc(doc(db, col, `${id}_new`), { val: 1 }));
      await assertFails(updateDoc(doc(db, col, id), { status: "credited" }));
      await assertFails(deleteDoc(doc(db, col, id)));
    }
  });

  it("K2. an admin and a superadmin are denied as well", async () => {
    await seed();
    for (const uid of ["admin1", "super1"]) {
      const db = testEnv.authenticatedContext(uid).firestore();
      for (const [col, id] of DOCS) {
        await assertFails(getDoc(doc(db, col, id)));
        await assertFails(setDoc(doc(db, col, id), { val: 1 }));
      }
    }
  });

  it("K3. an unauthenticated client is denied", async () => {
    await seed();
    const db = testEnv.unauthenticatedContext().firestore();
    for (const [col, id] of DOCS) await assertFails(getDoc(doc(db, col, id)));
  });
});

// M6.3 D6 (additive): the Special admin pool's monthly runs are server-only.
describe("M6.3 D6 — adminPoolRuns is server-only", () => {
  it("P1. clients, admins, superadmins and unauthenticated clients are all denied", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "adminPoolRuns", "2026-09"), { month: "2026-09", status: "approved" });
      for (const [uid, roles] of [["ac1", ["admin", "client"]], ["super1", ["superadmin"]]] as const) {
        await setDoc(doc(db, "users", uid), { uid, roles: [...roles], status: "active" });
      }
    });
    for (const ctx of [testEnv.authenticatedContext("ac1"), testEnv.authenticatedContext("super1"), testEnv.unauthenticatedContext()]) {
      const db = ctx.firestore();
      await assertFails(getDoc(doc(db, "adminPoolRuns", "2026-09")));
      await assertFails(setDoc(doc(db, "adminPoolRuns", "2026-10"), { status: "approved" }));
      await assertFails(updateDoc(doc(db, "adminPoolRuns", "2026-09"), { status: "draft" }));
    }
  });
});
