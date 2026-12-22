"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Cpu } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export default function AdminLoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error || "登录失败。");
        return;
      }
      router.push("/admin");
      router.refresh();
    } catch {
      setError("登录失败，请稍后重试。");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <Card className="w-full max-w-sm rounded-[28px] py-6">
        <CardHeader className="space-y-3">
          <div className="grid h-12 w-12 place-items-center rounded-[18px] border border-[var(--glass-border)] bg-gradient-to-br from-[#007aff]/20 to-[#5856d6]/15 text-[var(--primary)] shadow-[var(--glass-shadow-sm)]">
            <Cpu className="h-5.5 w-5.5" strokeWidth={1.85} />
          </div>
          <div>
            <CardTitle className="text-lg">NVIDIA API 网关</CardTitle>
            <CardDescription className="mt-1">输入管理密码以继续</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="管理密码"
              autoFocus
            />
            {error ? <p className="text-xs text-[var(--status-danger-text)]">{error}</p> : null}
            <Button type="submit" size="lg" className="w-full" disabled={loading || !password}>
              {loading ? "登录中..." : "登录"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
