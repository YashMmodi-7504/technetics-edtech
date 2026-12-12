import Image from "next/image";
import { cn } from "cn";

/**
 * Branding: Technetics EdTech (the product) by Technetics IT Services (the company).
 * The company logo is the official artwork, served unaltered from
 * public/images/Technetics_logo.jpeg (1024×360, white background). It is always placed on a
 * white surface, so it needs no frame and is never edited, cropped or recoloured.
 */
export const PRODUCT_NAME = "Technetics EdTech";
export const COMPANY_NAME = "Technetics IT Services";
const LOGO_SRC = "/images/Technetics_logo.jpeg";
const LOGO_WIDTH = 1024;
const LOGO_HEIGHT = 360;

/** The official company logo, aspect ratio preserved (`object-contain`). */
export function CompanyLogo({ className, priority = false, sizes }: { className?: string; priority?: boolean; sizes?: string }) {
  return (
    <Image
      src={LOGO_SRC}
      alt={COMPANY_NAME}
      width={LOGO_WIDTH}
      height={LOGO_HEIGHT}
      priority={priority}
      sizes={sizes}
      unoptimized // serve the original file as supplied (no re-encoding)
      className={cn("h-auto object-contain", className)}
    />
  );
}

/** Sidebar / mobile-menu header (white): the company logo with the portal name centred below. */
export function SidebarBrand({ portalName }: { portalName: string }) {
  return (
    <div className="flex flex-col items-center border-b px-6 pt-6 pb-5 text-center">
      <CompanyLogo className="w-[176px]" sizes="176px" priority />
      <p className="mt-3 flex items-center gap-2 font-heading text-[13px] font-semibold tracking-[0.04em] text-foreground/75">
        <span aria-hidden="true" className="h-px w-5 bg-border-strong" />
        {portalName} Portal
        <span aria-hidden="true" className="h-px w-5 bg-border-strong" />
      </p>
    </div>
  );
}

/** Compact brand for the white top bar on small screens. */
export function HeaderBrand() {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <CompanyLogo className="w-[88px] shrink-0" sizes="88px" />
      <span className="hidden truncate border-l pl-2.5 font-heading text-sm font-semibold tracking-tight min-[420px]:inline">{PRODUCT_NAME}</span>
    </div>
  );
}

/** Inside the white card of sign-in, registration and other public pages. */
export function AuthBrand() {
  return (
    <div className="flex flex-col items-center gap-2 border-b pb-5 text-center">
      <CompanyLogo className="w-[184px] sm:w-[200px]" sizes="200px" priority />
      <div>
        <p className="font-heading text-lg font-semibold tracking-tight text-foreground">{PRODUCT_NAME}</p>
        <p className="text-xs text-muted-foreground">Career-readiness platform</p>
      </div>
    </div>
  );
}
