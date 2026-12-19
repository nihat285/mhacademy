import type { Metadata } from "next";
import { ChancePicker } from "@/components/chance/chance-pages";

export const metadata: Metadata = { title: "Hədəf ixtisas seç" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; hata?: string }> }) {
  return <ChancePicker sp={await searchParams} />;
}
