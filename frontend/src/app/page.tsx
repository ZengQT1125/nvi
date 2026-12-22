import Link from "next/link";
import { ArrowRight, BarChart3, Cpu, KeyRound, ShieldCheck, Terminal } from "lucide-react";

const modules = [
  { title: "上游密钥", desc: "权重调度、批量导入与状态探测", href: "/admin/keys", icon: KeyRound },
  { title: "自定义 API Key", desc: "下游鉴权、速率与配额控制", href: "/admin/master-keys", icon: ShieldCheck },
  { title: "用量统计", desc: "Token 消耗、缓存命中率与延迟时序", href: "/admin/usage", icon: BarChart3 },
  { title: "接口调试", desc: "OpenAI / Claude / Gemini 协议在线测试", href: "/admin/debug", icon: Terminal },
] as const;

export default function Home() {
  return (
    <div className="flex min-h-screen items-center justify-center px-6 py-12 text-[var(--text-primary)]">
      <div className="w-full max-w-4xl space-y-8">
        <div className="ios-glass flex flex-col gap-5 rounded-[28px] p-7 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-3">
            <div className="ios-glass-soft inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-xs font-medium text-[var(--text-secondary)]">
              <Cpu className="h-3.5 w-3.5 text-[var(--primary)]" />
              NVIDIA API Gateway
            </div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">统一协议网关控制台</h1>
          </div>
          <div className="flex items-center gap-2.5">
            <Link
              href="/admin"
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--primary)] px-5 text-[13px] font-medium text-[var(--primary-foreground)] shadow-[0_8px_20px_-6px_rgba(0,122,255,0.55)] transition-all hover:brightness-105"
            >
              进入控制台
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/admin/usage"
              className="ios-glass-soft inline-flex h-10 items-center rounded-full px-5 text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              用量统计
            </Link>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {modules.map(({ title, desc, href, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="ios-glass group flex items-start gap-4 rounded-[24px] p-5 transition-all duration-200 hover:-translate-y-0.5"
            >
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[15px] border border-[var(--glass-border)] bg-gradient-to-br from-[#007aff]/18 to-[#5856d6]/12 text-[var(--primary)]">
                <Icon className="h-4.5 w-4.5" strokeWidth={1.85} />
              </div>
              <div className="min-w-0">
                <div className="text-[15px] font-semibold text-[var(--text-primary)]">{title}</div>
                <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">{desc}</p>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
