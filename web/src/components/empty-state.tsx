import Link from "next/link";

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: { href: string; label: string };
}) {
  return (
    <div className="rounded-lg border border-dashed border-line bg-surface/60 px-6 py-10 text-center">
      <p className="font-serif text-lg font-semibold">{title}</p>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted">{description}</p>
      {action ? (
        <Link
          href={action.href}
          className="mt-4 inline-block rounded-md bg-accent px-3 py-2 text-sm font-semibold text-white"
        >
          {action.label}
        </Link>
      ) : null}
    </div>
  );
}

export function ForbiddenPanel({
  requiredRole,
  currentRole,
}: {
  requiredRole: "teacher" | "student";
  currentRole: string;
}) {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <div className="rounded-lg border border-danger/30 bg-red-50 p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-danger">
          403 Forbidden
        </p>
        <h1 className="mt-2 font-serif text-2xl font-semibold">
          This area is for the {requiredRole} role.
        </h1>
        <p className="mt-2 text-sm text-muted">
          The current dev role is <strong>{currentRole}</strong>. Use the role
          switcher in the header to continue.
        </p>
        <Link
          href={`/api/dev/session?role=${requiredRole}&next=/${requiredRole}`}
          className="mt-4 inline-block rounded-md bg-accent px-3 py-2 text-sm font-semibold text-white"
        >
          Switch to {requiredRole}
        </Link>
      </div>
    </main>
  );
}
