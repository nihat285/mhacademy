import type { Metadata } from "next";
import { MonitorIndex } from "@/components/monitor/admin-pages";

export const metadata: Metadata = { title: "Sınaq monitorinqi" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ sinaq?: string; qerar?: string; seviyye?: string }> }) {
  return <MonitorIndex sp={await searchParams} />;
}
