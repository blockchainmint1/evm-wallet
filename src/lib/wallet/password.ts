import zxcvbn from "zxcvbn";

export function passwordAssessment(password: string) {
  const result = zxcvbn(password.slice(0, 128), ["honest", "money", "wallet", "texitcoin", "zerochill"]);
  return {
    score: result.score,
    acceptable: password.length >= 12 && password.length <= 128 && result.score >= 3,
  };
}

export function passwordError(password: string): string | null {
  if (password.length < 12) return "Use at least 12 characters, preferably several unrelated words.";
  if (password.length > 128) return "Use no more than 128 characters.";
  return passwordAssessment(password).acceptable ? null : "This password is too easy to guess. Use several unrelated words.";
}