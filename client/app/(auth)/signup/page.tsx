import { redirect } from "next/navigation";

// Authentication has been removed from Kairos.
// Visitors are directed to the dashboard directly.

export default function SignupPage() {
  redirect("/dashboard");
  return null;
}