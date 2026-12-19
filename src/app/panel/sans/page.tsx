import type { Metadata } from "next";
import { ChanceHome } from "@/components/chance/chance-pages";

export const metadata: Metadata = { title: "Mənim şansım" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ hata?: string; ok?: string }> }) {
  return <ChanceHome sp={await searchParams} />;
}
