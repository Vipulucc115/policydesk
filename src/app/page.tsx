import { redirect } from "next/navigation";
import { currentSession } from "@/server/auth";

export default async function Home() {
  const s = await currentSession();
  redirect(!s ? "/login" : s.role === "BROKER" ? "/broker" : "/portal");
}
