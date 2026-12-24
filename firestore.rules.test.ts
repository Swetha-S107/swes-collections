import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore';

export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  actor: 'anonymous' | 'customer' | 'other_customer' | 'unverified_admin_email' | 'verified_admin';
  expected: 'PERMISSION_DENIED' | 'ALLOW';
  invariant: string;
}

export const DIRTY_DOZEN_MATRIX: SecurityTestCase[] = [
  { id: 1, name: 'Non-admin product creation', operation: 'create', path: '/products/hacked', actor: 'customer', expected: 'PERMISSION_DENIED', invariant: 'Only isAdmin() can write products' },
  { id: 2, name: 'Admin email spoof without verification', operation: 'create', path: '/products/spoof', actor: 'unverified_admin_email', expected: 'PERMISSION_DENIED', invariant: 'Requires email_verified == true' },
  { id: 3, name: 'Forged paid order on create', operation: 'create', path: '/orders/order_forged', actor: 'customer', expected: 'PERMISSION_DENIED', invariant: 'Client cannot set paymentStatus paid_verified' },
  { id: 4, name: 'Cross-user order read PII leak', operation: 'get', path: '/orders/order_a', actor: 'other_customer', expected: 'PERMISSION_DENIED', invariant: 'PII restricted to owner or admin' },
  { id: 5, name: 'Blanket order list scrape', operation: 'list', path: '/orders', actor: 'customer', expected: 'PERMISSION_DENIED', invariant: 'allow list checks resource.data.ownerId' },
  { id: 6, name: 'Non-Tamil Nadu pincode order', operation: 'create', path: '/orders/order_ka', actor: 'customer', expected: 'PERMISSION_DENIED', invariant: 'state == Tamil Nadu and ^6[0-4][0-9]{4}$' },
  { id: 7, name: 'Shadow field injection on order', operation: 'create', path: '/orders/order_shadow', actor: 'customer', expected: 'PERMISSION_DENIED', invariant: 'hasOnly() blocks extra shadow fields' },
  { id: 8, name: 'Client timestamp forgery', operation: 'create', path: '/orders/order_time', actor: 'customer', expected: 'PERMISSION_DENIED', invariant: 'createdAt == request.time' },
  { id: 9, name: 'Order item owner spoofing', operation: 'create', path: '/orders/order_a/items/item_1', actor: 'other_customer', expected: 'PERMISSION_DENIED', invariant: 'Master Gate checks parent order ownerId' },
  { id: 10, name: 'Self-promotion to admin', operation: 'create', path: '/admins/customer_uid', actor: 'customer', expected: 'PERMISSION_DENIED', invariant: 'Only existing admin can write /admins' },
  { id: 11, name: 'Oversized document ID poisoning', operation: 'create', path: `/orders/${'a'.repeat(180)}`, actor: 'customer', expected: 'PERMISSION_DENIED', invariant: 'isValidId enforces <= 128 chars' },
  { id: 12, name: 'Mutating terminal delivered order', operation: 'update', path: '/orders/order_delivered', actor: 'customer', expected: 'PERMISSION_DENIED', invariant: 'Terminal state lock blocks non-admin updates' },
  { id: 13, name: 'Cross-user cart read', operation: 'get', path: '/users/user_b/cart/product_1', actor: 'other_customer', expected: 'PERMISSION_DENIED', invariant: 'Cart get requires the document UID to equal request.auth.uid' },
  { id: 14, name: 'Cross-user wishlist read', operation: 'list', path: '/users/user_b/wishlist', actor: 'other_customer', expected: 'PERMISSION_DENIED', invariant: 'Wishlist list requires the path UID and ownerId to equal request.auth.uid' },
  { id: 15, name: 'Cross-user saved address read', operation: 'list', path: '/users/user_b/addresses', actor: 'other_customer', expected: 'PERMISSION_DENIED', invariant: 'Address list requires the path UID and ownerId to equal request.auth.uid' },
];

const projectId = 'asymmetric-spider-1skhn';
let testEnv: RulesTestEnvironment;

function customerDb(uid: string, email: string) {
  return testEnv.authenticatedContext(uid, { email, email_verified: true }).firestore();
}

async function run(name: string, test: () => Promise<void>): Promise<void> {
  try {
    await test();
    console.log(`PASS ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

async function main(): Promise<void> {
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
  await testEnv.clearFirestore();
  const now = Timestamp.now();

  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'products', 'swes-ha-001'), {
      sku: 'SWES-HA-001', name: 'Pearl Hair Clip', description: 'Public test product',
      category: 'hair-accessories', priceInr: 299, stock: 10,
      imageUrl: '/products/swes-ha-001.jpg', isDemo: false, isBestSeller: true,
      isNewArrival: false, isActive: true, createdAt: now, updatedAt: now,
    });
    await setDoc(doc(db, 'users', 'customer-a'), {
      uid: 'customer-a', email: 'customer-a@example.com', emailVerified: true,
      createdAt: now, updatedAt: now,
    });
    await setDoc(doc(db, 'users', 'customer-b'), {
      uid: 'customer-b', email: 'customer-b@example.com', emailVerified: true,
      createdAt: now, updatedAt: now,
    });
    await setDoc(doc(db, 'users', 'customer-a', 'cart', 'swes-ha-001'), {
      productId: 'swes-ha-001', ownerId: 'customer-a', quantity: 2, updatedAt: now,
    });
    await setDoc(doc(db, 'users', 'customer-a', 'wishlist', 'swes-ha-001'), {
      productId: 'swes-ha-001', ownerId: 'customer-a', addedAt: now,
    });
    await setDoc(doc(db, 'users', 'customer-a', 'addresses', 'address-a'), {
      ownerId: 'customer-a', label: 'Home', customerName: 'Customer A',
      email: 'customer-a@example.com', mobile: '9876543210', houseAddress: '10 Rose Street',
      street: 'Rose Street', city: 'Chennai', district: 'Chennai', state: 'Tamil Nadu',
      pincode: '600001', fullAddress: '10 Rose Street, Chennai, Tamil Nadu 600001',
      createdAt: now, updatedAt: now,
    });
    await setDoc(doc(db, 'users', 'customer-b', 'cart', 'swes-ha-001'), {
      productId: 'swes-ha-001', ownerId: 'customer-b', quantity: 1, updatedAt: now,
    });
    await setDoc(doc(db, 'users', 'customer-b', 'wishlist', 'swes-ha-001'), {
      productId: 'swes-ha-001', ownerId: 'customer-b', addedAt: now,
    });
    await setDoc(doc(db, 'users', 'customer-b', 'addresses', 'address-b'), {
      ownerId: 'customer-b', label: 'Home', customerName: 'Customer B',
      email: 'customer-b@example.com', mobile: '9876543211', houseAddress: '20 Lily Road',
      street: 'Lily Road', city: 'Madurai', district: 'Madurai', state: 'Tamil Nadu',
      pincode: '625001', fullAddress: '20 Lily Road, Madurai, Tamil Nadu 625001',
      createdAt: now, updatedAt: now,
    });
    await setDoc(doc(db, 'orders', 'order-a'), {
      orderCode: 'SWES-A0001', ownerId: 'customer-a', customerName: 'Customer A',
      mobile: '9876543210', email: 'customer-a@example.com', houseAddress: '10 Rose Street',
      street: 'Rose Street', city: 'Chennai', district: 'Chennai', state: 'Tamil Nadu',
      pincode: '600001', subtotalInr: 299, deliveryChargeInr: 0, totalInr: 299,
      itemCount: 1, status: 'awaiting_payment', paymentStatus: 'unpaid',
      paymentMethod: 'cod', createdAt: now, updatedAt: now,
    });
    await setDoc(doc(db, 'orders', 'order-b'), {
      orderCode: 'SWES-B0001', ownerId: 'customer-b', customerName: 'Customer B',
      mobile: '9876543211', email: 'customer-b@example.com', houseAddress: '20 Lily Road',
      street: 'Lily Road', city: 'Madurai', district: 'Madurai', state: 'Tamil Nadu',
      pincode: '625001', subtotalInr: 299, deliveryChargeInr: 0, totalInr: 299,
      itemCount: 1, status: 'awaiting_payment', paymentStatus: 'unpaid',
      paymentMethod: 'cod', createdAt: now, updatedAt: now,
    });
    await setDoc(doc(db, 'order_tracking', 'c'.repeat(64)), {
      orderCode: 'SWES-2026-TRACK01',
      orderId: 'swes-2026-track01',
      orderDateText: '24 Dec 2026',
      status: 'pending_payment',
      paymentMethod: 'cod',
      paymentStatus: 'unpaid',
      updatedAt: now,
    });
    await setDoc(doc(db, 'order_tracking', 'd'.repeat(64)), {
      orderCode: 'SWES-A0001',
      orderId: 'order-a',
      ownerId: 'customer-a',
      orderDateText: '24 Dec 2026',
      status: 'verification_pending',
      paymentMethod: 'upi',
      paymentStatus: 'verification_pending',
      totalInr: 299,
      itemCount: 1,
      itemsSummary: 'Pearl Hair Clip (x1)',
      city: 'Chennai',
      district: 'Chennai',
      pincode: '600001',
      upiUtr: 'ABCD12345678',
      updatedAt: now,
    });
    await setDoc(doc(db, 'admins', 'admin-a'), {
      uid: 'admin-a', email: 'admin@example.com', grantedAt: now,
    });
  });

  await run('Anonymous customer can get a safe public order tracking snapshot', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertSucceeds(getDoc(doc(db, 'order_tracking', 'c'.repeat(64))));
  });
  await run('Anonymous customer cannot read a legacy private tracking snapshot', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'order_tracking', 'd'.repeat(64))));
  });
  await run('Customer A can read their own legacy private tracking snapshot', async () => {
    await assertSucceeds(getDoc(doc(customerDb('customer-a', 'customer-a@example.com'), 'order_tracking', 'd'.repeat(64))));
  });
  await run('Customer B cannot read Customer A legacy private tracking snapshot', async () => {
    await assertFails(getDoc(doc(customerDb('customer-b', 'customer-b@example.com'), 'order_tracking', 'd'.repeat(64))));
  });
  await run('Verified admin can read a legacy private tracking snapshot', async () => {
    const db = testEnv.authenticatedContext('admin-a', {
      email: 'admin@example.com',
      email_verified: true,
    }).firestore();
    await assertSucceeds(getDoc(doc(db, 'order_tracking', 'd'.repeat(64))));
  });
  await run('Anonymous customer cannot list order tracking snapshots', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDocs(collection(db, 'order_tracking')));
  });

  await run('Customer A can access own cart', async () => {
    await assertSucceeds(getDoc(doc(customerDb('customer-a', 'customer-a@example.com'), 'users', 'customer-a', 'cart', 'swes-ha-001')));
  });
  await run('Customer A can access own wishlist', async () => {
    await assertSucceeds(getDoc(doc(customerDb('customer-a', 'customer-a@example.com'), 'users', 'customer-a', 'wishlist', 'swes-ha-001')));
  });
  await run('Customer A can access own saved address', async () => {
    await assertSucceeds(getDoc(doc(customerDb('customer-a', 'customer-a@example.com'), 'users', 'customer-a', 'addresses', 'address-a')));
  });
  await run('Customer A can access own order', async () => {
    await assertSucceeds(getDoc(doc(customerDb('customer-a', 'customer-a@example.com'), 'orders', 'order-a')));
  });
  await run('Customer A order query is owner constrained', async () => {
    await assertSucceeds(getDocs(query(collection(customerDb('customer-a', 'customer-a@example.com'), 'orders'), where('ownerId', '==', 'customer-a'))));
  });

  await run('Customer A can create a complete COD order transaction payload', async () => {
    const db = customerDb('customer-a', 'customer-a@example.com');
    const orderId = 'swes-2026-test0001';
    await assertSucceeds(setDoc(doc(db, 'orders', orderId), {
      orderCode: 'SWES-2026-TEST0001',
      idempotencyKey: `idem_test_${orderId}`,
      trackingKey: 'a'.repeat(64),
      ownerId: 'customer-a',
      customerName: 'Customer A',
      mobile: '9876543210',
      email: 'customer-a@example.com',
      houseAddress: '10',
      street: 'Rose Street',
      addressLine: 'Near the park',
      landmark: '',
      city: 'Chennai',
      district: 'Chennai',
      state: 'Tamil Nadu',
      pincode: '600001',
      serviceabilityNote: 'Pincode is in the Chennai district.',
      subtotalInr: 259,
      discountInr: 40,
      deliveryChargeInr: 0,
      totalInr: 259,
      itemCount: 1,
      status: 'pending_payment',
      paymentMethod: 'cod',
      paymentStatus: 'unpaid',
      notes: '',
      stockAdjusted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));
  });

  await run('Customer A can atomically create an order without reading the nonexistent order document', async () => {
    const db = customerDb('customer-a', 'customer-a@example.com');
    const orderId = 'swes-2026-testtx0001';
    const trackingKey = 'b'.repeat(64);
    await assertSucceeds(runTransaction(db, async (tx) => {
      tx.set(doc(db, 'orders', orderId), {
        orderCode: 'SWES-2026-TESTTX0001',
        idempotencyKey: `idem_test_${orderId}`,
        trackingKey,
        ownerId: 'customer-a',
        customerName: 'Customer A',
        mobile: '9876543210',
        email: 'customer-a@example.com',
        houseAddress: '10',
        street: 'Rose Street',
        city: 'Chennai',
        district: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '600001',
        subtotalInr: 299,
        deliveryChargeInr: 0,
        totalInr: 299,
        itemCount: 1,
        status: 'pending_payment',
        paymentMethod: 'cod',
        paymentStatus: 'unpaid',
        stockAdjusted: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'order_tracking', trackingKey), {
        orderCode: 'SWES-2026-TESTTX0001',
        orderId,
        orderDateText: '24 Dec 2026',
        status: 'pending_payment',
        paymentMethod: 'cod',
        paymentStatus: 'unpaid',
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'orders', orderId, 'items', 'item_1'), {
        orderId,
        ownerId: 'customer-a',
        productId: 'swes-ha-001',
        sku: 'SWES-HA-001',
        name: 'Ivory Pearl Claw Clip',
        unitPriceInr: 199,
        quantity: 1,
        lineTotalInr: 199,
      });
      tx.set(doc(db, 'payments', `pay_${orderId}`), {
        orderId,
        ownerId: 'customer-a',
        gateway: 'cod',
        status: 'pending',
        amountInr: 299,
        currency: 'INR',
        createdAt: serverTimestamp(),
      });
      tx.set(doc(db, 'stock_events', `dec_${orderId}_swes-ha-001`), {
        orderId,
        productId: 'swes-ha-001',
        ownerId: 'customer-a',
        type: 'decrement',
        quantity: 1,
        createdAt: serverTimestamp(),
      });
      tx.update(doc(db, 'products', 'swes-ha-001'), {
        stock: 9,
        lastStockEventId: `dec_${orderId}_swes-ha-001`,
        updatedAt: serverTimestamp(),
      });
    }));
  });

  await run('Customer A transaction subdocuments and stock event are accepted', async () => {
    const db = customerDb('customer-a', 'customer-a@example.com');
    const orderId = 'swes-2026-test0001';

    await assertSucceeds(setDoc(doc(db, 'order_tracking', 'a'.repeat(64)), {
      orderCode: 'SWES-2026-TEST0001',
      orderId,
      orderDateText: '24 Dec 2026',
      status: 'pending_payment',
      paymentMethod: 'cod',
      paymentStatus: 'unpaid',
      updatedAt: serverTimestamp(),
    }));
    await run('Customer cannot create tracking snapshot with private fields', async () => {
      await assertFails(setDoc(doc(db, 'order_tracking', 'e'.repeat(64)), {
        orderCode: 'SWES-2026-TEST0001',
        orderId,
        orderDateText: '24 Dec 2026',
        status: 'pending_payment',
        paymentMethod: 'cod',
        paymentStatus: 'unpaid',
        ownerId: 'customer-a',
        upiUtr: 'ABCD12345678',
        updatedAt: serverTimestamp(),
      }));
    });
    await assertSucceeds(setDoc(doc(db, 'orders', orderId, 'items', 'item_1'), {
      orderId,
      ownerId: 'customer-a',
      productId: 'swes-ha-001',
      sku: 'SWES-HA-001',
      name: 'Pearl Hair Clip',
      unitPriceInr: 259,
      quantity: 1,
      lineTotalInr: 259,
    }));
    await assertSucceeds(setDoc(doc(db, 'payments', `pay_${orderId}`), {
      orderId,
      ownerId: 'customer-a',
      gateway: 'cod',
      status: 'pending',
      amountInr: 259,
      currency: 'INR',
      createdAt: serverTimestamp(),
    }));
    await assertSucceeds(setDoc(doc(db, 'stock_events', `dec_${orderId}_swes-ha-001`), {
      orderId,
      productId: 'swes-ha-001',
      ownerId: 'customer-a',
      type: 'decrement',
      quantity: 1,
      createdAt: serverTimestamp(),
    }));
  });

  await run('Customer A cannot read Customer B cart', async () => {
    await assertFails(getDoc(doc(customerDb('customer-a', 'customer-a@example.com'), 'users', 'customer-b', 'cart', 'swes-ha-001')));
  });
  await run('Customer A cannot read Customer B wishlist', async () => {
    await assertFails(getDoc(doc(customerDb('customer-a', 'customer-a@example.com'), 'users', 'customer-b', 'wishlist', 'swes-ha-001')));
  });
  await run('Customer A cannot read Customer B address', async () => {
    await assertFails(getDoc(doc(customerDb('customer-a', 'customer-a@example.com'), 'users', 'customer-b', 'addresses', 'address-b')));
  });
  await run('Customer A cannot read Customer B order', async () => {
    await assertFails(getDoc(doc(customerDb('customer-a', 'customer-a@example.com'), 'orders', 'order-b')));
  });

  await run('Anonymous cannot read private cart', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'users', 'customer-a', 'cart', 'swes-ha-001')));
  });
  await run('Anonymous cannot read private wishlist', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'users', 'customer-a', 'wishlist', 'swes-ha-001')));
  });
  await run('Anonymous cannot read private address', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'users', 'customer-a', 'addresses', 'address-a')));
  });
  await run('Anonymous cannot read private order', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'orders', 'order-a')));
  });

  await run('Anonymous cart write denied', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(setDoc(doc(db, 'users', 'customer-a', 'cart', 'anonymous-item'), {
      productId: 'swes-ha-001', ownerId: 'customer-a', quantity: 1, updatedAt: serverTimestamp(),
    }));
  });
  await run('Anonymous wishlist write denied', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(setDoc(doc(db, 'users', 'customer-a', 'wishlist', 'swes-ha-001'), {
      productId: 'swes-ha-001', ownerId: 'customer-a', addedAt: serverTimestamp(),
    }));
  });
  await run('Anonymous address write denied', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(setDoc(doc(db, 'users', 'customer-a', 'addresses', 'anonymous-address'), {
      ownerId: 'customer-a', customerName: 'Anonymous', email: 'anon@example.com', mobile: '9876543212',
      houseAddress: '1 Test Street', street: 'Test Street', city: 'Chennai', district: 'Chennai',
      state: 'Tamil Nadu', pincode: '600001', fullAddress: '1 Test Street, Chennai, Tamil Nadu 600001',
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
  });

  await run('Unverified customer cart write denied', async () => {
    const db = testEnv.authenticatedContext('customer-a', {
      email: 'customer-a@example.com', email_verified: false,
    }).firestore();
    await assertFails(setDoc(doc(db, 'users', 'customer-a', 'cart', 'unverified-item'), {
      productId: 'swes-ha-001', ownerId: 'customer-a', quantity: 1, updatedAt: serverTimestamp(),
    }));
  });

  await run('Customer cannot create admin membership', async () => {
    await assertFails(setDoc(doc(customerDb('customer-a', 'customer-a@example.com'), 'admins', 'customer-a'), {
      uid: 'customer-a', email: 'customer-a@example.com', grantedAt: serverTimestamp(),
    }));
  });
  await run('Customer cannot modify admin membership', async () => {
    await assertFails(setDoc(doc(customerDb('customer-a', 'customer-a@example.com'), 'admins', 'admin-a'), {
      uid: 'admin-a', email: 'admin@example.com', grantedAt: serverTimestamp(),
    }));
  });
  await run('Authorized admin membership can create product', async () => {
    await assertSucceeds(setDoc(doc(customerDb('admin-a', 'admin@example.com'), 'products', 'admin-product'), {
      sku: 'ADMIN-001', name: 'Admin Product', description: 'Admin test product',
      category: 'hair-accessories', priceInr: 199, stock: 5,
      imageUrl: '/products/admin.jpg', isDemo: false, isBestSeller: false,
      isNewArrival: false, isActive: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
  });
  await run('Customer cannot create product', async () => {
    await assertFails(setDoc(doc(customerDb('customer-a', 'customer-a@example.com'), 'products', 'customer-product'), {
      sku: 'CUSTOMER-001', name: 'Blocked Product', description: 'Customer test product',
      category: 'hair-accessories', priceInr: 199, stock: 5,
      imageUrl: '/products/customer.jpg', isDemo: false, isBestSeller: false,
      isNewArrival: false, isActive: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
  });

  await run('Public product get remains available', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertSucceeds(getDoc(doc(db, 'products', 'swes-ha-001')));
  });
  await run('Public active product list remains available', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertSucceeds(getDocs(query(collection(db, 'products'), where('isActive', '==', true))));
  });

  await testEnv.cleanup();
  console.log('All Firestore emulator rules tests passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
