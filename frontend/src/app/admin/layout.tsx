import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import AdminShell from "@/components/dashboard/admin-shell";

export const metadata: Metadata = {
  title: "NVIDIA API 网关 | 管理后台",
  description: "NVIDIA API 网关管理后台",
};

export default async function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const store = await cookies();
  const token = store.get("admin_token")?.value || "";
  if (!token) {
    redirect("/login");
  }

  return <AdminShell>{children}</AdminShell>;
}
