import { describe, expect, it } from "vitest";
import {
  bankMessageForCode,
  digitsOnly,
  stripWhitespace,
  validateBankFields,
} from "@/lib/bank/validation";

describe("client bank details validation", () => {
  const validInput = {
    holderName: "Ramesh Patil",
    bankName: "State Bank of India",
    accountNumber: "12345678901",
    confirmAccountNumber: "12345678901",
    ifsc: "SBIN0001234",
  };

  it("accepts complete, valid bank details", () => {
    expect(validateBankFields(validInput)).toEqual({
      valid: true,
      holderValid: true,
      bankNameValid: true,
      accountValid: true,
      confirmValid: true,
      ifscValid: true,
    });
  });

  it("rejects missing bank name, mismatched account numbers, or bad IFSC", () => {
    expect(validateBankFields({ ...validInput, bankName: "" }).valid).toBe(false);
    expect(validateBankFields({ ...validInput, confirmAccountNumber: "99999999999" }).confirmValid).toBe(false);
    expect(validateBankFields({ ...validInput, accountNumber: "12345" }).accountValid).toBe(false);
    expect(validateBankFields({ ...validInput, ifsc: "BADIFSC" }).ifscValid).toBe(false);
  });

  it("sanitizes digits/whitespace and maps server error codes", () => {
    expect(digitsOnly("1234-5678 90ab")).toBe("1234567890");
    expect(stripWhitespace(" hdfc 000 1234 ")).toBe("hdfc0001234");
    expect(bankMessageForCode("ACCOUNT_NUMBER_MISMATCH")).toBe("Account numbers do not match.");
    expect(bankMessageForCode("INVALID_IFSC")).toContain("IFSC");
  });
});
