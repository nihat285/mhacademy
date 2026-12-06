import type { Metadata } from "next";
import { EssayIndex } from "@/components/essays/staff-pages";

export const metadata: Metadata = { title: "Esselər" };

export default function Page() {
  return <EssayIndex area="muellim" />;
}
