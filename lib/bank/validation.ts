export const HOLDER_MIN = 2;
export const HOLDER_MAX = 100;
export const BANK_NAME_MIN = 2;
export const BANK_NAME_MAX = 80;
export const ACCOUNT_MIN = 9;
export const ACCOUNT_MAX = 18;
export const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export function stripWhitespace(value: string): string {
  return value.replace(/\s+/g, "");
}

export function digitsOnly(value: string): string {
  return stripWhitespace(value).replace(/\D/g, "");
}

export function bankMessageForCode(code: string | undefined, fallback?: string): string {
  switch (code) {
    case "ACCOUNT_NUMBER_MISMATCH":
      return "Account numbers do not match.";
    case "INVALID_ACCOUNT_NUMBER":
      return `Account number must be ${ACCOUNT_MIN} to ${ACCOUNT_MAX} digits.`;
    case "INVALID_IFSC":
      return "Enter a valid IFSC, for example HDFC0001234.";
    case "INVALID_BANK_NAME":
      return `Bank name must be ${BANK_NAME_MAX} characters or fewer.`;
    case "INVALID_BANK_DETAILS":
      return fallback || "Check the details and try again.";
    case "ACCOUNT_SUSPENDED":
      return "Your account is suspended, so bank details can't be changed.";
    case "FORBIDDEN":
      return "Bank details are only available to client accounts.";
    default:
      return fallback || "Couldn't save your bank details.";
  }
}

export interface BankFormValues {
  holderName: string;
  bankName: string;
  accountNumber: string;
  confirmAccountNumber: string;
  ifsc: string;
}

export function validateBankFields(values: BankFormValues): {
  valid: boolean;
  holderValid: boolean;
  bankNameValid: boolean;
  accountValid: boolean;
  confirmValid: boolean;
  ifscValid: boolean;
} {
  const holderTrimmed = values.holderName.trim();
  const bankTrimmed = values.bankName.trim();
  const holderValid = holderTrimmed.length >= HOLDER_MIN && holderTrimmed.length <= HOLDER_MAX;
  const bankNameValid = bankTrimmed.length >= BANK_NAME_MIN && bankTrimmed.length <= BANK_NAME_MAX;
  const accountValid =
    /^\d+$/.test(values.accountNumber) &&
    values.accountNumber.length >= ACCOUNT_MIN &&
    values.accountNumber.length <= ACCOUNT_MAX;
  const confirmValid = accountValid && values.confirmAccountNumber === values.accountNumber;
  const ifscValid = IFSC_PATTERN.test(values.ifsc.trim().toUpperCase());

  return {
    valid: holderValid && bankNameValid && accountValid && confirmValid && ifscValid,
    holderValid,
    bankNameValid,
    accountValid,
    confirmValid,
    ifscValid,
  };
}
