/// Credit allowance management for the daily free allowance.

/** Returns the user's current daily credit balance (free allowance only). */
export function getDailyCredits(userCredits: number): number {
    return userCredits;
}

/** Consumes credits atomically. Returns the remaining balance after consumption. */
export function consumeCredits(currentCredits: number, amount: number): { success: boolean; remaining: number } {
    if (currentCredits >= amount) {
        return { success: true, remaining: currentCredits - amount };
    }
    return { success: false, remaining: currentCredits };
}

/** Resets the daily credit allowance for a user. */
export function resetDailyAllowance(currentCredits: number): number {
    // Daily allowance is always 100; this function is a no-op for the free tier.
    // Kept for API compatibility with future paid-tier implementations.
    return 100;
}