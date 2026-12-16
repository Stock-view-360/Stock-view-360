# Security Specification — Stock View 360

## 1. Data Invariants
1. **Strict Ownership**: Every document under `/users/{userId}` and its subcollections (`positions`, `closedPositions`, `trades`, `watchlist`) is strictly owned by `request.auth.uid == userId` with `request.auth.token.email_verified == true`. No cross-user reads or writes are allowed.
2. **PII Isolation**: User `email` and account data live exclusively inside `/users/{userId}`, readable only by the verified owner.
3. **Immutable Identity & Timestamps**: `uid` and `createdAt` on `/users/{userId}` are immutable after creation; `createdAt`, `updatedAt`, `executedAt`, `closedAt`, and `addedAt` must equal `request.time`.
4. **Bounded Virtual Balance**: `virtualBalanceInr` must be a number in `[0, 1000000000]` and initializes to `1000000` on account creation.
5. **No Shadow Fields or Type Poisoning**: Every write enforces `keys().hasAll(...)` and `keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update, strict `isValidId()` regex checks on path IDs, and explicit `.size()` bounds on all strings.
6. **Master Gate on Subcollections**: Every subcollection write verifies parent `/users/{userId}` exists.
7. **Order Terminal State Locking**: Orders in `/users/{userId}/trades/{tradeId}` may only be created with `PENDING`, `EXECUTED`, or `REJECTED` status. Only `PENDING` orders may be updated—strictly transitioning to `CANCELLED` (with `cancelledAt == request.time`) or `EXECUTED` (with `executedAt == request.time`). Already `EXECUTED`, `CANCELLED`, or `REJECTED` orders cannot be modified or cancelled.
8. **Closed Position Archive Integrity**: Closed positions in `/users/{userId}/closedPositions/{closedId}` are append-only (`allow update: if false`), enforcing `closedAt == request.time` and strictly validated numeric fields and `closeReason` enum.

## 2. Dirty Dozen Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Cross-user wallet read**: Unauthenticated or user B reads `/users/userA`.
2. **Unverified email write**: User with `email_verified: false` attempts to create `/users/{uid}`.
3. **Shadow field injection on account create**: Payload adds `isAdmin: true` or `role: "admin"` to `/users/{uid}`.
4. **Negative or infinite balance**: User creates account with `virtualBalanceInr: -500` or `9999999999999`.
5. **Initial balance spoofing**: User creates `/users/{uid}` with `virtualBalanceInr: 99999999` instead of `1000000`.
6. **Client-forged timestamp**: User creates `/users/{uid}` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
7. **UID spoofing**: User A tries to write a position with `uid: "userB"`.
8. **ID Poisoning**: Write to `/users/{uid}/positions/invalid$id!with*badchars` or 1500-char ID.
9. **Immutable field mutation**: Update `/users/{uid}` trying to modify `uid` or `createdAt`.
10. **Executed order cancellation tampering**: Attempt to update or cancel an already `EXECUTED` order in `/users/{uid}/trades/{tradeId}` (`status: "CANCELLED"`).
11. **Invalid market enum**: Create position with `market: "casino"` instead of `india|us|forex|bitcoin|crypto`.
12. **Blanket list scraping**: User B attempts `list` on `/users/userA/trades` or `/users`.
