"use client";

import Link from "next/link";
import useSWR from "swr";

import { HorizontalBarChart, MetricCard, SparkAreaChart } from "@/components/dashboard/visuals";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const fetcher = async (url: string) => {
  const res = await fetch(url, { cache: "no-store" });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || "request_failed");
  }
  return data;
};

type KeysData = {
  keys: Array<{ id: number; name: string; weight: number; status: string; updatedAt: string }>;
  stats: { active: number; cooling: number; dead: number };
};

type MasterKeysData = {
  keys: Array<{ id: number; name: string; status: string; rpm: number; tpm: number; quota: number }>;
};

type SystemConfig = {
  upstreamBaseURL: string;
  gatewayBaseURL: string;
  maxRetries: number;
  maxConcurrency: number;
  enableOpenAI: boolean;
  enableClaude: boolean;
  enableGemini: boolean;
  anonymousAccess: boolean;
};

type UsageStatsResponse = {
  generatedAt: string;
  days: number;
  bucketSeconds: number;
  summary: {
    requests: number;
    failures: number;
    successRate: number;
    totalTokens: number;
    promptTokens: number;
    completionTokens: number;
    cacheHitRate: number;
    avgLatencyMs: number;
    tokensPerSecond: number;
  };
  series: Array<{ bucketStart: number; totalTokens: number; requests: number }>;
};

const quickLinks = [
  {
    title: "API 密钥",
    description: "添加、批量导入、探测状态和调整权重。",
    href: "/admin/keys",
  },
  {
    title: "自定义 API Key",
    description: "给下游客户端分配网关鉴权 Key，并支持轮换。",
    href: "/admin/master-keys",
  },
  {
    title: "用量统计",
    description: "查看请求量、token 消耗、缓存命中率与延迟趋势。",
    href: "/admin/usage",
  },
  {
    title: "调用日志",
    description: "实时查看上游池状态与最近转发请求记录。",
    href: "/admin/logs",
  },
  {
    title: "接口调试",
    description: "获取全部模型，逐模型测试 OpenAI / Claude / Gemini。",
    href: "/admin/debug",
  },
];

function formatTokenCount(value: number): string {
  if (!Number.isFinite(value)) return "0";
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return `${Math.round(value)}`;
}

export default function AdminOverview() {
  const { data: keysData } = useSWR<KeysData>("/api/keys", fetcher);
  const { data: masterKeysData } = useSWR<MasterKeysData>("/api/master-keys", fetcher);
  const { data: systemConfig } = useSWR<SystemConfig>("/api/system/config", fetcher);
  const { data: usageStats } = useSWR<UsageStatsResponse>("/api/usage/stats?days=7", fetcher, { refreshInterval: 30000 });

  const keyWeightData = (keysData?.keys ?? [])
    .slice()
    .sort((a, b) => b.weight - a.weight)
    .map((key) => ({ label: key.name, value: Number(key.weight.toFixed(2)), meta: key.status }))
    .slice(0, 6);

  const protocolData = [
    { label: "OpenAI", value: systemConfig?.enableOpenAI ? 1 : 0, meta: systemConfig?.enableOpenAI ? "已开启" : "已关闭" },
    { label: "Claude", value: systemConfig?.enableClaude ? 1 : 0, meta: systemConfig?.enableClaude ? "已开启" : "已关闭" },
    { label: "Gemini", value: systemConfig?.enableGemini ? 1 : 0, meta: systemConfig?.enableGemini ? "已开启" : "已关闭" },
  ];

  const tokenTrend = (usageStats?.series ?? []).map((point) => {
    const date = new Date(point.bucketStart * 1000);
    const label = `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, "0")}:00`;
    return { label, value: point.totalTokens };
  });

  const summary = usageStats?.summary;

  return (
    <div className="space-y-6">
      <section className="rounded-[30px] border border-slate-200/70 bg-[radial-gradient(circle_at_top_left,rgba(191,219,254,0.7),transparent_28%),linear-gradient(180deg,rgba(255,255,255,0.95),rgba(248,250,252,0.92))] p-8 shadow-sm">
        <div className="flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <div className="text-xs uppercase tracking-[0.28em] text-slate-400">今日概览</div>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900 md:text-5xl">网关运行情况</h1>
            <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-500">
              这里集中展示上游 key、自定义 API Key、协议开关和最近 7 天的用量统计。日常运维时，先看这一页就能快速判断网关是否正常。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm text-slate-600 shadow-sm">
              统计更新：{usageStats ? new Date(usageStats.generatedAt).toLocaleTimeString() : "暂未加载"}
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="上游 Key" value={`${keysData?.keys.length ?? 0}`} delta={`可用 ${keysData?.stats.active ?? 0}`} tone="accent" />
        <MetricCard label="自定义 API Key" value={`${masterKeysData?.keys.length ?? 0}`} delta={`匿名访问：${systemConfig?.anonymousAccess ? "开启" : "关闭"}`} tone="neutral" />
        <MetricCard label="近 7 天请求数" value={`${summary?.requests ?? 0}`} delta={`失败 ${summary?.failures ?? 0} 次 · 成功率 ${(summary?.successRate ?? 0).toFixed(1)}%`} tone="success" />
        <MetricCard label="近 7 天平均延迟" value={`${Math.round(summary?.avgLatencyMs ?? 0)} ms`} delta={`吐字 ${(summary?.tokensPerSecond ?? 0).toFixed(1)} tok/s`} tone="accent" />
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
        <Card className="border border-slate-200/70 bg-white/90 shadow-sm">
          <CardHeader>
            <CardTitle>Token 消耗趋势</CardTitle>
            <CardDescription>最近 7 天各时间分桶的 token 总量，总计 {formatTokenCount(summary?.totalTokens ?? 0)}。</CardDescription>
          </CardHeader>
          <CardContent>
            <SparkAreaChart data={tokenTrend} valueFormatter={(value) => formatTokenCount(value)} stroke="#38bdf8" fill="rgba(56, 189, 248, 0.15)" />
          </CardContent>
        </Card>

        <Card className="border border-slate-200/70 bg-white/90 shadow-sm">
          <CardHeader>
            <CardTitle>协议开关</CardTitle>
            <CardDescription>当前开放给下游调用的协议类型。</CardDescription>
          </CardHeader>
          <CardContent>
            <HorizontalBarChart data={protocolData} barColor="from-sky-400 via-cyan-400 to-indigo-400" emptyLabel="暂无协议配置" />
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-6 xl:grid-cols-2">
        <Card className="border border-slate-200/70 bg-white/90 shadow-sm">
          <CardHeader>
            <CardTitle>Key 权重分布</CardTitle>
            <CardDescription>看看当前哪些上游 key 承担的流量更多。</CardDescription>
          </CardHeader>
          <CardContent>
            <HorizontalBarChart data={keyWeightData} barColor="from-cyan-400 via-sky-400 to-indigo-500" emptyLabel="当前还没有 key 数据" />
          </CardContent>
        </Card>

        <Card className="border border-slate-200/70 bg-white/90 shadow-sm">
          <CardHeader>
            <CardTitle>真实网关出口</CardTitle>
            <CardDescription>给 OpenAI/Claude/Gemini 客户端填写的真实调用地址。</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm leading-7 text-slate-700">
              <div>OpenAI 客户端 <span className="font-mono">base_url</span> 请填写：</div>
              <div className="mt-2 break-all font-mono text-slate-900">{systemConfig?.gatewayBaseURL ? `${systemConfig.gatewayBaseURL}/v1` : "http://127.0.0.1:18080/v1"}</div>
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        {quickLinks.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="rounded-[24px] border border-slate-200/70 bg-white/90 p-5 text-slate-900 shadow-sm transition-all hover:-translate-y-0.5 hover:border-sky-200 hover:shadow-md"
          >
            <div className="text-sm font-semibold">{item.title}</div>
            <p className="mt-3 text-sm leading-6 text-slate-500">{item.description}</p>
            <div className="mt-4 text-xs uppercase tracking-[0.2em] text-sky-500">打开</div>
          </Link>
        ))}
      </section>
    </div>
  );
}
