/// Daily credit allowance settlement.

/** Applies the daily free credit allowance reset. Credits are set to 100. */
export function applyDailyAllowance(userCredits: number): number {
    return 100;
}

/** Checks if a user has sufficient daily credits for an action. */
export function hasSufficientCredits(available: number, required: number): boolean {
    return available >= required;
}