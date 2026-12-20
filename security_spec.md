# Security Specification — OnlineEarning Firestore Rules

## 1. Data Invariants
- `users/{userId}` holds only operational member data; PII (`email`, `phone`, `upiId`, `bankAccount`, `bankIfsc`, `voucherEmail`) is strictly isolated inside `users/{userId}/private/info`.
- Only `isOwner(userId)` or `isAdmin()` can read/list user profiles or private info.
- Regular users can NEVER increase their own `balance`, `totalEarned`, `verifiedGmails`, or `activeReferrals`.
- `submissions`, `withdrawals`, `complaints`, `affiliateVideos` must reference `userId == request.auth.uid` on create and must start in initial status (`Pending` or `Open`).
- `allow list` queries MUST enforce ownership (`resource.data.userId == request.auth.uid || isAdmin()`) for all user-owned collections.
- Public `get`/`list` is strictly restricted to non-PII `notices` and `settings/portal`.
- `createdAt` and `updatedAt` timestamps must match `request.time`.
- Admin privileges require verified email matching `onlineearning.cv@gmail.com` (`email_verified == true`) OR existence of `/admins/{request.auth.uid}`.

## 2. Dirty Dozen Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Identity Spoofing on Submission Create**: User A sends `submissions/s1` with `userId: "userB"`.
2. **Self-Approve Task**: User A creates `submissions/s2` with `status: "Approved"`.
3. **Balance Inflation**: User A updates `users/userA` with `balance: 999999`.
4. **Ghost Shadow Field**: User A updates `users/userA` with `{ name: "Hack", isAdmin: true }`.
5. **Email Spoofing Admin**: Unverified token (`email_verified: false`) with `email: "onlineearning.cv@gmail.com"` attempts to write `notices/n1`.
6. **PII Cross-Read**: User A attempts `get` on `users/userB/private/info`.
7. **Unscoped List Scrape**: User A runs `list` on `withdrawals` without `where('userId', '==', userA)`.
8. **ID Poisoning**: User A writes `submissions/` with 200-char ID or invalid chars (`../bad`).
9. **Terminal State Tampering**: User A tries to update `withdrawals/w1` after `status == 'Paid'`.
10. **Fake Timestamp**: User A creates `complaints/c1` with client timestamp instead of `request.time`.
11. **Oversized Array**: User A updates `users/userA` with `specialLoginBoxes` length `> 100`.
12. **Public Notice Vandalism**: Regular signed-in user attempts to delete `notices/nt_1`.
