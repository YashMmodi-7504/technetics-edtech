import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-surface-subtle p-6 text-center">
      <p className="text-sm font-semibold text-primary">404</p>
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="max-w-md text-sm text-muted-foreground">The page you were looking for doesn&apos;t exist or has moved.</p>
      <Link href="/" className="text-sm font-medium text-primary underline">
        Go to your dashboard
      </Link>
    </main>
  );
}
