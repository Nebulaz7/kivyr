import { Sidebar } from "@/components/dashboard/sidebar";

/**
 * Shell for the signed-in app: a persistent rail plus the content column.
 * Deliberately reads no session; each page fetches what it needs under RLS.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen text-neutral-900">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
