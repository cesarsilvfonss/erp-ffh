import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { QuickBatchImportClient } from "./QuickBatchImportClient";

export const dynamic = "force-dynamic";

export default async function QuickBatchImportPage() {
  const session = await getServerSession(authOptions);

  if (!session?.user) {
    redirect("/login");
  }

  if (session.user.role !== "ADMIN" && session.user.role !== "ADMINISTRATION") {
    redirect("/operaciones/lotes");
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <QuickBatchImportClient />
    </div>
  );
}
