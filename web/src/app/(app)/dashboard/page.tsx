import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";

export default async function Dashboard() {
  const user = await requireUser();
  if (user.isAdmin) redirect("/admin");
  redirect(user.accountType === "teacher" ? "/teacher" : user.accountType === "parent" ? "/parent" : "/student");
}
