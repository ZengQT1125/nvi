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
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] px-6 py-12 text-[var(--text-primary)]">
      <div className="w-full max-w-4xl space-y-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-secondary)]">
              <Cpu className="h-3.5 w-3.5 text-[var(--primary)]" />
              NVIDIA API Gateway
            </div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">统一协议网关控制台</h1>
          </div>
          <div className="flex items-center gap-2.5">
            <Link
              href="/admin"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--primary)] px-4 text-[13px] font-medium text-[var(--primary-foreground)] transition-opacity hover:opacity-90"
            >
              进入控制台
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/admin/usage"
              className="inline-flex h-9 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              用量统计
            </Link>
          </div>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          {modules.map(({ title, desc, href, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="group flex items-start gap-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-card)] transition-colors hover:border-[var(--border-strong)]"
            >
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[var(--status-accent-border)] bg-[var(--status-accent-bg)] text-[var(--primary)]">
                <Icon className="h-4 w-4" strokeWidth={1.8} />
              </div>
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-[var(--text-primary)]">{title}</div>
                <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">{desc}</p>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
