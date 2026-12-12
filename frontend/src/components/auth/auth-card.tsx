import Link from "next/link";
import type { ReactNode } from "react";
import { AuthBrand } from "@/components/shared/brand";

export function AuthCard({
  title,
  description,
  children,
  footer,
  wide = false,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={`w-full animate-fade-up ${wide ? "max-w-2xl" : "max-w-md"}`}>
      <div className="rounded-2xl border bg-white p-5 shadow-card-hover sm:p-8">
        <Link href="/" className="mb-6 block rounded-xl focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <AuthBrand />
        </Link>
        <div className="mb-6 space-y-1.5">
          <h1 className="text-xl font-semibold sm:text-2xl">{title}</h1>
          {description ? <div className="text-sm text-muted-foreground">{description}</div> : null}
        </div>
        {children}
      </div>
      {footer ? <div className="mt-4 text-center text-sm text-muted-foreground">{footer}</div> : null}
    </div>
  );
}

export function SuccessPanel({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div role="status" className="space-y-2 rounded-xl border border-success/30 bg-success-bg p-4">
      <p className="font-semibold text-success">{title}</p>
      {children ? <div className="text-sm text-foreground/80">{children}</div> : null}
    </div>
  );
}
