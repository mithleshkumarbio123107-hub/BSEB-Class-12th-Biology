# Security Specification — BSEB Class 12 Biology Firestore Rules

## 1. Data Invariants
1. **Default Deny**: Any unmatched path is denied for both read and write.
2. **Verified Identity**: All writes and private reads require `request.auth != null && request.auth.token.email_verified == true`.
3. **Admin Authorization**: Admin access is granted strictly to the bootstrapped verified owner email (`mithleshkumarbio123107@gmail.com`) or a UID present in `/admins/{uid}` (never client-supplied claims).
4. **Result Immutability & PII Isolation**: Student marksheets in `/results/{attemptId}` are readable only by their `ownerUid` or a verified Admin. Once created with terminal `status` (`PASS` or `FAIL`), non-admin users cannot edit or delete them.
5. **Strict Schema & Bounds**: Every document enforces exact key allowlists (`hasAll` + `hasOnly`), string `.size()` bounds, integer ranges, regex ID validation (`^[a-zA-Z0-9_\-]+$`), and server timestamp equality (`request.time`).

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Write**: Writing `/results/BSEB12-CH01-1234` with `auth = null`.
2. **Unverified Email Spoofing**: Writing `/chapters/bio12-ch01` with `email = "mithleshkumarbio123107@gmail.com"` and `email_verified = false`.
3. **Self-Assigned Admin Escalation**: Regular user creating `/admins/{ownUid}` to escalate privileges.
4. **Identity Spoofing on Result Create**: User A (`uid = userA`) creating `/results/BSEB12-CH01-ABCD` with `ownerUid = "userB"`.
5. **Shadow Field Injection**: Creating `/results/BSEB12-CH01-ABCD` with an extra ghost key `isVerified: true` or `role: "admin"`.
6. **ID Poisoning**: Creating `/results/../../../hack` or a 200-character document ID.
7. **Timestamp Forgery**: Creating `/results/BSEB12-CH01-ABCD` with a client-supplied `createdAt` not equal to `request.time`.
8. **Score Tampering / Terminal State Mutation**: Student updating `marksObtained` or `status` on an existing `/results/{attemptId}` after creation.
9. **PII Blanket Read / Cross-User Read**: User B calling `get` or `list` on `/results` containing User A's student name and institute.
10. **Denial-of-Wallet String Overflow**: Submitting a 50KB string in `studentName` or `instituteName` (>100 / >140 chars).
11. **Invalid Enum / Value Poisoning**: Creating a result with `status: "CHEAT"` or `marksObtained: 9999` (> `totalMarks`).
12. **Non-Admin Chapter Tampering**: Regular student creating, updating, or deleting `/chapters/bio12-ch01`.
