"use client";

import { useState } from "react";
import useSWR from "swr";
import { Check, Copy } from "lucide-react";

import { HorizontalBarChart, MetricCard, SparkAreaChart } from "@/components/dashboard/visuals";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { copyToClipboard } from "@/lib/clipboard";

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
  const [copiedBase, setCopiedBase] = useState(false);

  const keyWeightData = (keysData?.keys ?? [])
    .slice()
    .sort((a, b) => b.weight - a.weight)
    .map((key) => ({ label: key.name, value: Number(key.weight.toFixed(2)), meta: key.status }))
    .slice(0, 6);

  const protocols = [
    { name: "OpenAI", path: "/v1", enabled: Boolean(systemConfig?.enableOpenAI) },
    { name: "Claude", path: "/anthropic/v1", enabled: Boolean(systemConfig?.enableClaude) },
    { name: "Gemini", path: "/v1beta", enabled: Boolean(systemConfig?.enableGemini) },
  ];

  const tokenTrend = (usageStats?.series ?? []).map((point) => {
    const date = new Date(point.bucketStart * 1000);
    const label = `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, "0")}:00`;
    return { label, value: point.totalTokens };
  });

  const summary = usageStats?.summary;
  const openAIBaseURL = systemConfig?.gatewayBaseURL ? `${systemConfig.gatewayBaseURL}/v1` : "http://127.0.0.1:18080/v1";

  const handleCopyBase = async () => {
    const ok = await copyToClipboard(openAIBaseURL);
    if (!ok) return;
    setCopiedBase(true);
    window.setTimeout(() => setCopiedBase(false), 1800);
  };

  return (
    <div className="space-y-5">
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="上游 Key"
          value={`${keysData?.keys.length ?? 0}`}
          delta={`可用 ${keysData?.stats.active ?? 0} · 冷却 ${keysData?.stats.cooling ?? 0}`}
          tone="accent"
        />
        <MetricCard
          label="自定义 API Key"
          value={`${masterKeysData?.keys.length ?? 0}`}
          delta={`匿名访问：${systemConfig?.anonymousAccess ? "开启" : "关闭"}`}
          tone="neutral"
        />
        <MetricCard
          label="近 7 天请求"
          value={`${summary?.requests ?? 0}`}
          delta={`成功率 ${(summary?.successRate ?? 0).toFixed(1)}% · 失败 ${summary?.failures ?? 0}`}
          tone="success"
        />
        <MetricCard
          label="近 7 天平均延迟"
          value={`${Math.round(summary?.avgLatencyMs ?? 0)} ms`}
          delta={`输出 ${(summary?.tokensPerSecond ?? 0).toFixed(1)} tok/s`}
          tone="neutral"
        />
      </section>

      <section className="grid items-stretch gap-5 xl:grid-cols-[1.45fr_0.55fr]">
        <Card className="h-full">
          <CardHeader>
            <CardTitle>Token 消耗趋势</CardTitle>
            <CardDescription>近 7 天累计 {formatTokenCount(summary?.totalTokens ?? 0)}</CardDescription>
            {usageStats?.generatedAt ? (
              <CardAction>
                <span className="font-mono text-[11px] text-[var(--text-tertiary)]">
                  {new Date(usageStats.generatedAt).toLocaleTimeString()}
                </span>
              </CardAction>
            ) : null}
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-center">
            <SparkAreaChart data={tokenTrend} valueFormatter={formatTokenCount} />
          </CardContent>
        </Card>

        <Card className="h-full">
          <CardHeader>
            <CardTitle>协议与出口</CardTitle>
            <CardDescription>当前开放协议与 OpenAI 兼容地址</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-between gap-4">
            <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--bg-muted)]">
              {protocols.map((item) => (
                <div key={item.name} className="flex items-center justify-between px-3.5 py-2.5">
                  <div>
                    <div className="text-[13px] font-medium text-[var(--text-primary)]">{item.name}</div>
                    <div className="font-mono text-[11px] text-[var(--text-tertiary)]">{item.path}</div>
                  </div>
                  <Badge variant={item.enabled ? "default" : "secondary"}>{item.enabled ? "已开启" : "已关闭"}</Badge>
                </div>
              ))}
            </div>

            <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">OpenAI Base URL</span>
                <Button variant="ghost" size="xs" onClick={handleCopyBase}>
                  {copiedBase ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedBase ? "已复制" : "复制"}
                </Button>
              </div>
              <div className="break-all font-mono text-xs text-[var(--text-primary)]">{openAIBaseURL}</div>
            </div>
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>上游 Key 权重分布</CardTitle>
          <CardDescription>按权重降序展示前 6 个 Key</CardDescription>
        </CardHeader>
        <CardContent>
          <HorizontalBarChart data={keyWeightData} emptyLabel="暂无上游 Key" />
        </CardContent>
      </Card>
    </div>
  );
}
