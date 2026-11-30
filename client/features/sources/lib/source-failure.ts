import type { Source } from "./types";

export type SourceFailureCode =
  | "REFUND_REQUIRED"
  | "RATE_LIMIT"
  | "AUTH"
  | "CONFIGURATION"
  | "TIMEOUT"
  | "UNAVAILABLE"
  | "VECTOR_INDEX_FAILED"
  | "QUEUE_FAILED"
  | "EXTRACTION_FAILED"
  | "EMPTY_CONTENT"
  | "UNKNOWN";

export type SourceFailureExplanation = {
  code: SourceFailureCode;
  /** Full, provider-agnostic explanation safe to render anywhere. */
  message: string;
  /** Short label for dense source lists. */
  shortMessage: string;
  /** Whether another processing attempt could plausibly succeed. */
  retryable: boolean;
};

type FailureSource = Pick<
  Source,
  "status" | "metadata" | "refunded" | "canReprocess"
>;

const EXPLANATIONS: Record<
  SourceFailureCode,
  Omit<SourceFailureExplanation, "code">
> = {
  REFUND_REQUIRED: {
    message:
      "This source was refunded after a terminal failure. Re-import it to be charged and processed again.",
    shortMessage: "Refunded — re-import required",
    retryable: true,
  },
  RATE_LIMIT: {
    message:
      "The embedding provider's rate limit was reached. Wait for the quota to reset or increase the provider quota, then try again.",
    shortMessage: "Embedding quota limit reached",
    retryable: true,
  },
  AUTH: {
    message:
      "The embedding provider rejected the server credentials. Ask an administrator to check the provider API key.",
    shortMessage: "Embedding credentials rejected",
    retryable: false,
  },
  CONFIGURATION: {
    message:
      "The embedding provider rejected its configuration. Ask an administrator to check the embedding model and dimensions.",
    shortMessage: "Embedding configuration error",
    retryable: false,
  },
  TIMEOUT: {
    message:
      "The provider timed out while indexing this source. Try again shortly.",
    shortMessage: "Provider timeout",
    retryable: true,
  },
  UNAVAILABLE: {
    message:
      "The embedding service is temporarily unavailable. Try again shortly.",
    shortMessage: "Provider unavailable",
    retryable: true,
  },
  VECTOR_INDEX_FAILED: {
    message:
      "The vector database could not store this source's embeddings. Try again shortly.",
    shortMessage: "Vector indexing failed",
    retryable: true,
  },
  QUEUE_FAILED: {
    message:
      "This source could not be queued for processing. No charge was kept; try again.",
    shortMessage: "Queue failed",
    retryable: true,
  },
  EXTRACTION_FAILED: {
    message:
      "The source text could not be extracted. Check the original file or URL, then try again.",
    shortMessage: "Extraction failed",
    retryable: true,
  },
  EMPTY_CONTENT: {
    message:
      "This page has no readable text. It may require JavaScript or block automated access.",
    shortMessage: "No readable text",
    retryable: true,
  },
  UNKNOWN: {
    message:
      "Processing stopped before this source was ready for grounded answers. Try again.",
    shortMessage: "Processing failed",
    retryable: true,
  },
};

export const PERMANENT_SOURCE_FAILURE_CODES: ReadonlySet<SourceFailureCode> =
  new Set<SourceFailureCode>(["AUTH", "CONFIGURATION"]);

function metadataRecord(source: FailureSource): Record<string, unknown> {
  return source.metadata && typeof source.metadata === "object"
    ? (source.metadata as Record<string, unknown>)
    : {};
}

/**
 * Maps a worker-reported failure to a stable, sanitized category. Provider
 * response text is only inspected to choose a category; it is never rendered.
 */
export function sourceFailureCode(source: FailureSource): SourceFailureCode {
  if (source.status !== "FAILED") return "UNKNOWN";

  const metadata = metadataRecord(source);
  const refunded =
    source.refunded === true ||
    metadata.refunded === true ||
    typeof metadata.refundedAt === "string";
  if (refunded) return "REFUND_REQUIRED";

  const explicit = metadata.processingErrorCode;
  if (typeof explicit === "string") {
    const code = explicit.toUpperCase();
    if (code in EXPLANATIONS && code !== "REFUND_REQUIRED") {
      return code as SourceFailureCode;
    }
  }

  const raw =
    typeof metadata.processingError === "string"
      ? metadata.processingError.toLowerCase()
      : "";
  if (!raw) return "UNKNOWN";
  if (/429|quota|rate.?limit/.test(raw)) return "RATE_LIMIT";
  if (/401|403|unauthor|credentials|api.?key/.test(raw)) return "AUTH";
  if (/400|422|configuration|dimensions?/.test(raw)) return "CONFIGURATION";
  if (/timeout|timed.?out|abort|etimedout/.test(raw)) return "TIMEOUT";
  if (/pinecone|vector|upsert|index/.test(raw)) return "VECTOR_INDEX_FAILED";
  if (/queue|enqueue/.test(raw)) return "QUEUE_FAILED";
  if (/no readable|empty content|no extractable content/.test(raw)) {
    return "EMPTY_CONTENT";
  }
  if (/extract|parse|ocr|pdf|image/.test(raw)) return "EXTRACTION_FAILED";
  return "UNKNOWN";
}

export function describeSourceFailure(
  source: FailureSource,
): SourceFailureExplanation | null {
  if (source.status !== "FAILED") return null;
  const code = sourceFailureCode(source);
  return { code, ...EXPLANATIONS[code] };
}

export function isPermanentSourceFailure(source: FailureSource): boolean {
  return PERMANENT_SOURCE_FAILURE_CODES.has(sourceFailureCode(source));
}
