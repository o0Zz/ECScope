import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const inputClass =
    "rounded-md border border-border bg-background px-3 py-1.5 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary";

/** A setting: its name and explanation on the left, the control on the right. */
export function SettingRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
    return (
        <div className="flex items-start justify-between gap-6 border-b border-border py-3 last:border-b-0">
            <div className="min-w-0">
                <div className="text-sm text-foreground">{label}</div>
                {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
            </div>
            <div className="shrink-0">{children}</div>
        </div>
    );
}

/** Buttons side by side, one of them selected. */
export function Segmented<T extends string>({
    value,
    options,
    onChange,
    disabled,
}: {
    value: T;
    options: [T, string][];
    onChange: (value: T) => void;
    disabled?: boolean;
}) {
    return (
        <div className="flex rounded-md border border-border p-0.5">
            {options.map(([option, label]) => (
                <button
                    key={option}
                    disabled={disabled}
                    onClick={() => option !== value && onChange(option)}
                    className={cn(
                        "rounded px-3 py-1 text-xs transition-colors disabled:opacity-50",
                        option === value
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                >
                    {label}
                </button>
            ))}
        </div>
    );
}
