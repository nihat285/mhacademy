import type { Metadata } from "next";
import { EssayDetail } from "@/components/essays/staff-pages";

export const metadata: Metadata = { title: "Esse tapşırığı" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EssayDetail area="muellim" id={id} />;
}
