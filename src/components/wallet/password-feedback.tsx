import { passwordAssessment } from "@/lib/wallet/password";

export function PasswordFeedback({ password }: { password: string }) {
  const { score, acceptable } = passwordAssessment(password);
  return <p className={`mt-2 text-xs ${password && !acceptable ? "text-destructive" : "text-muted-foreground"}`} aria-live="polite">
    {password ? `Password strength: ${["Very weak", "Weak", "Fair", "Strong", "Very strong"][score]}. ` : ""}
    Use 12–128 characters and several unrelated words. This protects the wallet saved on this device.
  </p>;
}