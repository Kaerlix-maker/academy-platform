import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";

export default async function Dashboard() {
  const user = await requireUser();
  redirect(user.accountType === "teacher" ? "/teacher" : "/student");
}
