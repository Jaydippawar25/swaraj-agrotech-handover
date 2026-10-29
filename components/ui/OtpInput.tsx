import React from "react";

export interface OtpInputProps {
  label?: string;
  helperText?: React.ReactNode;
  value: string;
  onChange?: (val: string) => void;
  length?: number;
}

export function OtpInput({ label, helperText, value, onChange, length = 6 }: OtpInputProps) {
  return (
    <div className="flex flex-col gap-1.5 col-span-full">
      {label && <span className="text-label font-medium text-text">{label}</span>}
      <div role="group" aria-label={label || "One-time code"} className="flex justify-between gap-1 sm:gap-2">
        {Array.from({ length }).map((_, i) => (
          <input
            key={i}
            aria-label={`Digit ${i + 1}`}
            inputMode="numeric"
            maxLength={1}
            value={value[i] || ""}
            onChange={(e) => {
              if (!onChange) return;
              const newVal = value.split("");
              newVal[i] = e.target.value;
              onChange(newVal.join(""));
            }}
            className={`
              flex-1 min-w-0 max-w-11 h-12 sm:h-13 text-center border border-border rounded-md bg-surface text-text font-sans text-lg font-semibold tabular-nums outline-none
              focus-visible:border-primary focus-visible:shadow-focus-soft
              transition-[border-color,box-shadow] duration-fast ease-out
            `}
          />
        ))}
      </div>
      {helperText && <span className="text-meta text-text-muted">{helperText}</span>}
    </div>
  );
}
