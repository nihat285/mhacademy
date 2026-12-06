import type { Metadata } from "next";
import { EssayNew } from "@/components/essays/staff-pages";

export const metadata: Metadata = { title: "Yeni esse tapşırığı" };

export default function Page() {
  return <EssayNew area="muellim" />;
}
