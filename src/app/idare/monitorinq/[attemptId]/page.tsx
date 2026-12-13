import type { Metadata } from "next";
import { MonitorDetail } from "@/components/monitor/admin-pages";

export const metadata: Metadata = { title: "Monitorinq" };
export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ attemptId: string }> }) {
  const { attemptId } = await params;
  return <MonitorDetail attemptId={attemptId} />;
}
