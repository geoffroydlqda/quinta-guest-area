import { useEffect } from "react";
import { Navigate } from "react-router-dom";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { AdminGuard } from "@/lib/adminGuard";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { TermsAdminPage } from "@/components/admin/TermsAdminPage";
import { useAllowedTabs } from "@/hooks/useAllowedTabs";

/** Route /admin/terms (29 déc 2026) — édition et publication des CGV. */
function AdminTermsContent() {
  const { allowed, loaded } = useAllowedTabs();
  useEffect(() => { document.title = "Terms — Quinta do Amor"; }, []);
  if (loaded && allowed && !allowed.has("terms")) return <Navigate to="/admin" replace />;
  return (
    <AdminLayout>
      <main className="px-4 md:px-6 py-6 max-w-[1400px]">
        <div className="mb-5">
          <h1 className="text-xl font-semibold">Terms &amp; Conditions</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            The single source for your terms. Publishing here updates guest.quintamor.com/terms, and everything that links to it.
          </p>
        </div>
        <TermsAdminPage />
      </main>
    </AdminLayout>
  );
}

const AdminTerms = () => (
  <ProtectedRoute>
    <AdminGuard>
      <AdminTermsContent />
    </AdminGuard>
  </ProtectedRoute>
);

export default AdminTerms;
