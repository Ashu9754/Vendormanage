import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary" | "danger" | "ghost" | "success";
type Size = "sm" | "md";

const variants: Record<Variant, string> = {
  primary: "bg-sunrise text-navy font-semibold shadow-[var(--shadow-glow),inset_0_1px_0_rgb(255_255_255/0.25)] hover:brightness-110 active:brightness-95 disabled:bg-none disabled:bg-brand-300 disabled:shadow-none disabled:text-navy/70",
  secondary: "bg-transparent text-pearl ring-1 ring-inset ring-pearl/30 hover:bg-pearl/5 hover:ring-pearl/60 disabled:text-slate-400 disabled:ring-pearl/10",
  danger: "bg-transparent text-red-600 ring-1 ring-inset ring-red-600/50 hover:bg-red-600/10 hover:ring-red-600 disabled:text-red-300 disabled:ring-red-300/30",
  success: "bg-emerald-600 text-navy font-semibold shadow-[inset_0_1px_0_rgb(255_255_255/0.2)] hover:bg-emerald-700 disabled:bg-emerald-300",
  ghost: "text-slate-600 hover:bg-pearl/5 hover:text-pearl",
};
const sizes: Record<Size, string> = { sm: "h-8 px-3 text-xs gap-1.5", md: "h-9 px-4 text-sm gap-2" };

export const buttonClass = (variant: Variant = "primary", size: Size = "md", extra = "") =>
  `inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-[var(--radius-control)] font-medium transition disabled:cursor-not-allowed ${variants[variant]} ${sizes[size]} ${extra}`;

export function Button({
  variant = "primary",
  size = "md",
  loading,
  className = "",
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean }) {
  return (
    <button className={buttonClass(variant, size, className)} disabled={loading || rest.disabled} {...rest}>
      {loading && <span className="size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden />}
      {children}
    </button>
  );
}

export function LinkButton({ href, variant = "primary", size = "md", className = "", children }: { href: string; variant?: Variant; size?: Size; className?: string; children: ReactNode }) {
  return (
    <Link href={href} className={buttonClass(variant, size, className)}>
      {children}
    </Link>
  );
}
