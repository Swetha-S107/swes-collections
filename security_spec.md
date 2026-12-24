# SWES COLLECTIONS – Firestore Security Specification

## 1. Data Invariants
1. **Admin Authority**: Only verified admins (`swethas07dev@gmail.com` with `email_verified == true` OR a document in `/admins/{uid}`) can create, update, or delete `/products`, `/categories`, `/settings`, and `/admins`.
2. **Product Integrity**: Product IDs must match `^[a-zA-Z0-9_-]+$` (`<= 128` chars), SKUs match `^[A-Z0-9_-]+$`, `priceInr > 0`, `stock >= 0`.
3. **Order Ownership & PII Isolation**: Every `/orders/{orderId}` contains customer PII (`customerName`, `mobile`, `email`, `houseAddress`, `street`, `pincode`). Only the order owner (`resource.data.ownerId == request.auth.uid`) or an admin can read, get, or list orders.
4. **Tamil Nadu Delivery Enforcement**: Orders must have `state == 'Tamil Nadu'` and `pincode` matching `^6[0-4][0-9]{4}$`.
5. **No Fake Payment Confirmation**: Clients may never create or update an order with `paymentStatus == 'paid_verified'` or `status == 'confirmed' | 'shipped' | 'delivered'`, nor create a `/payments/{id}` document with `status == 'verified'`.
6. **Master Gate on Line Items**: `/orders/{orderId}/items/{itemId}` verifies parent order existence and ownership via `get()`/`exists()` and enforces `incoming().ownerId == request.auth.uid`.
7. **Terminal State Locking**: Once an order reaches `delivered` or `cancelled`, non-admins cannot mutate it.
8. **Temporal Integrity**: `createdAt` must equal `request.time` on creation and remain immutable; `updatedAt` must equal `request.time` on updates.

## 2. The "Dirty Dozen" Attack Payloads
1. **Non-admin product creation** (`POST /products/hacked` as customer) → `PERMISSION_DENIED`
2. **Admin email spoof with unverified email** (`email: swethas07dev@gmail.com, email_verified: false`) → `PERMISSION_DENIED`
3. **Forged paid order on create** (`paymentStatus: "paid_verified", status: "confirmed"`) → `PERMISSION_DENIED`
4. **Cross-user order read / PII leak** (`GET /orders/userA_order` as `userB`) → `PERMISSION_DENIED`
5. **Blanket order list query** (`list /orders` without `ownerId == uid` filter as customer) → `PERMISSION_DENIED`
6. **Out-of-state pincode injection** (`state: "Karnataka", pincode: "560001"`) → `PERMISSION_DENIED`
7. **Shadow ghost field on order** (`{ ..., isVerified: true }`) → `PERMISSION_DENIED`
8. **Client timestamp forgery** (`createdAt: "2020-01-01T00:00:00Z"`) → `PERMISSION_DENIED`
9. **Identity spoofing on order item** (`ownerId: "victim_uid"` inside `/orders/{orderId}/items`) → `PERMISSION_DENIED`
10. **Self-promotion to admin** (`CREATE /admins/{selfUid}` as regular user) → `PERMISSION_DENIED`
11. **Oversized ID poisoning** (`CREATE /orders/` with 200-char ID) → `PERMISSION_DENIED`
12. **Customer modifying delivered order** (`UPDATE /orders/deliveredOrder` setting `status: "cancelled"`) → `PERMISSION_DENIED`
