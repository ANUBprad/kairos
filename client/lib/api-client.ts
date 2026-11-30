import { getClientEnv } from "./env";
import { readRetryAfterSeconds } from "../features/auth/lib/retry-after";

const API_BASE_URL = getClientEnv().apiUrl;

interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean | undefined>;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
    public retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiClient<T>(
  endpoint: string,
  options: RequestOptions = {}
): Promise<T> {
  const { params, headers, ...rest } = options;

  let url = `${API_BASE_URL}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;

  if (params) {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined) {
        searchParams.append(key, String(value));
      }
    });
    const queryString = searchParams.toString();
    if (queryString) {
      url += `?${queryString}`;
    }
  }

  const isFormData = rest.body instanceof FormData;

  const response = await fetch(url, {
    ...rest,
    credentials: "include",
    headers: {
      ...(!isFormData ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
  });

  if (!response.ok) {
    const retryAfterSeconds = readRetryAfterSeconds(response.headers);
    let errorMessage = `Request failed with status ${response.status}`;
    let details: unknown;
    try {
      const errorData = (await response.json()) as {
        message?: unknown;
        error?: unknown;
        details?: unknown;
      } | null;
      if (errorData && typeof errorData === "object") {
        if (typeof errorData.message === "string") {
          errorMessage = errorData.message;
        } else if (typeof errorData.error === "string") {
          errorMessage = errorData.error;
        }
        details = errorData.details;
      }
    } catch {
      // ignore json parse error
    }
    throw new ApiError(response.status, errorMessage, details, retryAfterSeconds);
  }

  // Handle empty responses
  const contentType = response.headers.get("content-type");
  if (contentType && contentType.includes("application/json")) {
    return (await response.json()) as T;
  }

  return {} as T;
}
