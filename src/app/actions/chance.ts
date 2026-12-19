"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ChanceError, addTarget, removeTarget, saveProfile } from "@/lib/chance/service";
import { isProfileId, parseGraduation } from "@/lib/chance/rules";
import { getCurrentUser } from "@/lib/session";

const HOME = "/panel/sans";
const text = (fd: FormData, k: string) => String(fd.get(k) ?? "");

async function student() {
  const user = await getCurrentUser();
  if (!user || user.role !== "student") redirect("/giris?next=/panel/sans");
  return user;
}

/** Errors travel back to the page as ?hata=…; nothing about the student is put in the url. */
const back = (path: string, hata: string): never => redirect(`${path}?hata=${encodeURIComponent(hata)}`);

export async function saveProfileAction(fd: FormData): Promise<void> {
  const user = await student();
  const profile = text(fd, "profile");
  if (!isProfileId(profile)) return back(HOME, "Qrupu seçin.");
  const grad = parseGraduation(text(fd, "graduation"));
  if (grad === "invalid") return back(HOME, "Buraxılış balı 0 ilə 300 arasında rəqəm olmalıdır.");
  await saveProfile(user.id, profile, grad);
  revalidatePath(HOME);
  redirect(`${HOME}?ok=1`);
}

export async function addTargetAction(fd: FormData): Promise<void> {
  const user = await student();
  const code = text(fd, "code").slice(0, 8);
  const lang = text(fd, "lang").slice(0, 2);
  try {
    await addTarget(user.id, code, lang);
  } catch (e) {
    if (e instanceof ChanceError) return back(e.code === "limit" ? HOME : `${HOME}/sec`, e.message);
    throw e;
  }
  revalidatePath(HOME);
  redirect(HOME);
}

export async function removeTargetAction(fd: FormData): Promise<void> {
  const user = await student();
  await removeTarget(user.id, text(fd, "code").slice(0, 8), text(fd, "lang").slice(0, 2));
  revalidatePath(HOME);
  redirect(HOME);
}
