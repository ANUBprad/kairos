export class AppError extends Error {
    constructor(
        public readonly statusCode: number,
        message: string,
        public readonly details?: unknown,
    ) {
        super(message);
        this.name = "AppError";
    }
}

export class NotFoundError extends AppError {
    constructor(message = "Resource not found") {
        super(404, message);
        this.name = "NotFoundError";
    }
}

export class ValidationError extends AppError {
    constructor(message = "Validation failed", details?: unknown) {
        super(400, message, details);
        this.name = "ValidationError";
    }
}

export class UnauthorizedError extends AppError {
    constructor(message = "Unauthorized") {
        super(401, message);
        this.name = "UnauthorizedError";
    }
}

/**
 * A provider rejected an upstream request. The HTTP status mirrors the
 * provider status while `details` carries only allowlisted, actionable metadata.
 */
export class ProviderError extends AppError {
    constructor(
        provider: string,
        status: number,
        message: string,
        details: Record<string, unknown> = {},
    ) {
        super(status, message, { ...details, provider, status });
        this.name = "ProviderError";
    }
}

export class ConflictError extends AppError {
    constructor(message = "Conflict") {
        super(409, message);
        this.name = "ConflictError";
    }
}

export class ForbiddenError extends AppError {
    constructor(message = "Forbidden", details?: unknown) {
        super(403, message, details);
        this.name = "ForbiddenError";
    }
}

export class InsufficientCreditsError extends AppError {
    constructor(
        message = "Insufficient credits for this action. Please top up your account.",
        details?: unknown,
    ) {
        super(402, message, details);
        this.name = "InsufficientCreditsError";
    }
}