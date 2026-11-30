import { AlertCircle } from "lucide-react";

export function SessionRateLimitNotice({
  retryAfterSeconds,
}: {
  retryAfterSeconds?: number | null;
}) {
  const detail =
    retryAfterSeconds && retryAfterSeconds > 0
      ? `Try again in ${retryAfterSeconds} seconds.`
      : "Try again shortly.";

  return (
    <div
      role="status"
      className="flex min-h-screen w-full items-center justify-center bg-background px-6 text-foreground"
    >
      <div className="kairos-inset max-w-md space-y-2 p-6 text-center">
        <AlertCircle className="mx-auto size-5 text-warning" aria-hidden="true" />
        <p className="text-sm font-semibold">Session check is rate limited.</p>
        <p className="text-xs text-muted-foreground">{detail}</p>
      </div>
    </div>
  );
}
