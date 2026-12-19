import type { Metadata } from "next";
import { QuestionStatsPage } from "@/components/qstats/qstats-pages";

export const metadata: Metadata = { title: "Sual statistikası" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ imtahan?: string }> }) {
  return <QuestionStatsPage sp={await searchParams} />;
}
