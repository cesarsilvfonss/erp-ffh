import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getPurchasesReportData } from "@/lib/purchases-report";
import { PurchasesReportClient } from "./PurchasesReportClient";

export const dynamic = "force-dynamic";

export default async function ReporteComprasPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const session = await getServerSession(authOptions);
  if (!session) {
    redirect("/login");
  }
  if (session.user.role !== "ADMIN" && session.user.role !== "ADMINISTRATION") {
    redirect("/");
  }

  const resolved = await searchParams;
  const report = await getPurchasesReportData({
    from: resolved.from,
    to: resolved.to,
  });

  return (
    <div className="max-w-[1600px] mx-auto space-y-6">
      <PurchasesReportClient report={report} />
    </div>
  );
}
