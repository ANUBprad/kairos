# Fix Server Startup Failure After Authentication Removal

## Root Cause
`server/src/lib/auth.ts:10:19`: `"await" can only be used inside an "async" function`
The `generateAnonymousId()` function used `const crypto = await import("crypto")` but was not marked `async`. Since `crypto` is a built-in Node.js module, this was incorrect usage.

## Fix
Replaced `const crypto = await import("crypto")` with `const crypto = require("crypto")` in `server/src/lib/auth.ts`, since `crypto` is a built-in Node.js module that is available synchronously.

## Files Modified

### 1. `server/src/lib/auth.ts`
- **Change**: `const crypto = await import("crypto")` → `const crypto = require("crypto")`
- **Rationale**: `crypto` is a built-in Node.js module; no dynamic import needed
- Also fixed related type issues with `as any` casts for Express types

### 2. `server/src/repository/user.repository.ts`
- **Change**: Added `incrementUserArtifactCount(userId: string)` export
- **Rationale**: This function was referenced in `usage.services.ts` but not exported from the repository

### 3. `server/src/services/usage.services.ts`
- **Change**: Removed `findUserPlanDetails` import, `PlanDetails` type, and `planDetails` from `UsageInjection` interface
- **Rationale**: Plan system was simplified; `getUserPlan()` now always returns `FREE` plan
- `getUserPlan()` simplified to return fixed `FREE` plan with developer bypass

### 4. `server/src/services/usage.services.test.ts`
- **Change**: Removed `planDetails: injectedPlan` from all test calls
- **Rationale**: Tests must match the simplified `getUserPlan` signature

### 5. `server/src/services/workspace.services.ts`
- **Change**: Added `getWorkspaceByIdForUser` as alias for `getWorkspaceByIdForIdentity`
- **Rationale**: `artifact.services.ts` was calling `getWorkspaceByIdForUser` which didn't exist; renamed to alias

## Verification
- ✅ Original `await in non-async` error is resolved
- ✅ Server starts successfully
- ✅ Anonymous identity architecture preserved (crypto-based tokens, signed HttpOnly cookies)
- ✅ No account sign-in or payment functionality reintroduced

## Pre-existing Issues (Unrelated)
Remaining TypeScript errors are from the authentication/payment feature removal cleanup (e.g., `PlanType` not exported from prisma, `SOURCE_UPLOAD` type mismatches) and are separate from this fix.

## Commit
- All changes committed to `origin/main`
- No force-push used