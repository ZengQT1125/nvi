"use client";

import { useState } from "react";
import useSWR from "swr";
import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const fetcher = async (url: string) => {
  const res = await fetch(url, { cache: "no-store" });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || "request_failed");
  }
  return data;
};

type UsageStatsPoint = {
  bucketStart: number;
  requests: number;
  failures: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cachedTokens: number;
  avgLatencyMs: number;
};

type UsageStatsSummary = {
  requests: number;
  failures: number;
  successRate: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cachedTokens: number;
  uncachedTokens: number;
  cacheHitRate: number;
  avgLatencyMs: number;
  tokensPerSecond: number;
  credits: number;
};

type UsageStatsResponse = {
  generatedAt: string;
  days: number;
  bucketSeconds: number;
  summary: UsageStatsSummary;
  series: UsageStatsPoint[];
};

const RANGE_OPTIONS = [
  { value: "1", label: "近 1 天" },
  { value: "3", label: "近 3 天" },
  { value: "7", label: "近 7 天" },
  { value: "30", label: "近 30 天" },
] as const;

function formatCount(value: number): string {
  if (!Number.isFinite(value)) return "0";
  if (Math.abs(value) >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return `${Math.round(value)}`;
}

function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return "0%";
  return `${value.toFixed(1)}%`;
}

function formatSeconds(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0s";
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatBucketLabel(unixSeconds: number, bucketSeconds: number): string {
  const date = new Date(unixSeconds * 1000);
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  if (bucketSeconds >= 86400) return `${month}-${day}`;
  const hour = `${date.getHours()}`.padStart(2, "0");
  const minute = `${date.getMinutes()}`.padStart(2, "0");
  return `${month}-${day} ${hour}:${minute}`;
}

export default function UsagePage() {
  const [days, setDays] = useState("3");
  const { data, error, isLoading, isValidating, mutate } = useSWR<UsageStatsResponse>(`/api/usage/stats?days=${days}`, fetcher, {
    refreshInterval: 30000,
  });

  const summary = data?.summary;
  const series = data?.series ?? [];
  const promptShare = summary && summary.totalTokens > 0 ? (summary.promptTokens / summary.totalTokens) * 100 : 0;
  const completionShare = summary && summary.totalTokens > 0 ? (summary.completionTokens / summary.totalTokens) * 100 : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg bg-[var(--seg-track)] p-1">
          {RANGE_OPTIONS.map((option) => {
            const active = days === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => setDays(option.value)}
                className={`cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3">
          {data?.generatedAt ? (
            <span className="font-mono text-xs text-[var(--text-tertiary)]">
              更新于 {new Date(data.generatedAt).toLocaleTimeString()}
            </span>
          ) : null}
          <Button variant="outline" size="sm" onClick={() => mutate()} disabled={isValidating}>
            <RefreshCw className={isValidating ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
            刷新
          </Button>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-[13px] text-[var(--status-danger-text)]">
          读取用量统计失败：{error instanceof Error ? error.message : String(error)}
        </div>
      ) : null}

      {isLoading && !data ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-5 py-12 text-center text-sm text-[var(--text-tertiary)]">
          正在加载用量数据...
        </div>
      ) : null}

      {summary ? (
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <UsageCard title="请求数" value={formatCount(summary.requests)} sub={`失败 ${formatCount(summary.failures)} 次`} tone="accent" />
          <UsageCard
            title="总 Token"
            value={formatCount(summary.totalTokens)}
            sub={`Prompt ${promptShare.toFixed(1)}% · Completion ${completionShare.toFixed(1)}%`}
            tone="accent"
            promptShare={promptShare}
          />
          <UsageCard title="总积分" value={summary.credits.toFixed(2)} sub="1 积分 = 1.5M token" tone="neutral" />
          <UsageCard
            title="缓存命中率"
            value={formatPercent(summary.cacheHitRate)}
            sub={`命中 ${formatCount(summary.cachedTokens)} · 未命中 ${formatCount(summary.uncachedTokens)}`}
            tone="neutral"
          />
          <UsageCard title="Prompt" value={formatCount(summary.promptTokens)} sub={`占比 ${promptShare.toFixed(1)}%`} tone="neutral" />
          <UsageCard title="Completion" value={formatCount(summary.completionTokens)} sub={`占比 ${completionShare.toFixed(1)}%`} tone="success" />
          <UsageCard
            title="失败次数"
            value={formatCount(summary.failures)}
            sub={`成功率 ${formatPercent(summary.successRate)}`}
            tone={summary.failures > 0 ? "warning" : "neutral"}
          />
          <UsageCard
            title="平均延迟"
            value={formatSeconds(summary.avgLatencyMs)}
            sub={`输出 ${summary.tokensPerSecond.toFixed(1)} tok/s`}
            tone="neutral"
          />
        </section>
      ) : null}

      {data ? (
        <Card>
          <CardHeader>
            <CardTitle>Token 时序</CardTitle>
            <CardDescription>
              近 {data.days} 天 · {series.length} 个分桶
            </CardDescription>
            <CardAction>
              <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#007aff]" />
                  Prompt
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#10b981]" />
                  Completion
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-3.5 bg-[#f97316]" />
                  缓存命中率
                </span>
              </div>
            </CardAction>
          </CardHeader>
          <CardContent>
            <TokenTimelineChart series={series} bucketSeconds={data.bucketSeconds} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function UsageCard({
  title,
  value,
  sub,
  tone,
  promptShare,
}: {
  title: string;
  value: string;
  sub?: string;
  tone: "neutral" | "accent" | "success" | "warning";
  promptShare?: number;
}) {
  const valueClass = {
    neutral: "text-[var(--text-primary)]",
    accent: "text-[var(--primary)]",
    success: "text-[var(--status-success-text)]",
    warning: "text-[var(--status-warning-text)]",
  }[tone];

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-4 py-3.5 shadow-[var(--shadow-card)]">
      <div className="text-xs font-medium text-[var(--text-secondary)]">{title}</div>
      <div className={`mt-2 text-2xl font-semibold tracking-tight tabular-nums ${valueClass}`}>{value}</div>
      {typeof promptShare === "number" ? (
        <div className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--seg-track)]">
          <div className="h-full bg-[#007aff]" style={{ width: `${Math.min(100, Math.max(0, promptShare))}%` }} />
          <div className="h-full flex-1 bg-[#10b981]" />
        </div>
      ) : null}
      {sub ? <div className="mt-1.5 text-xs text-[var(--text-tertiary)] tabular-nums">{sub}</div> : null}
    </div>
  );
}

function TokenTimelineChart({ series, bucketSeconds }: { series: UsageStatsPoint[]; bucketSeconds: number }) {
  if (series.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-[var(--border-strong)] px-4 py-10 text-center text-sm text-[var(--text-tertiary)]">
        暂无用量数据
      </div>
    );
  }
  const width = 1100;
  const height = 310;
  const padding = { left: 58, right: 52, top: 20, bottom: 36 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const step = plotWidth / series.length;
  const barWidth = Math.max(step * 0.56, 2);

  const maxTotal = Math.max(...series.map((point) => point.totalTokens), 1);
  const niceMax = niceCeil(maxTotal);
  const avgTotal = series.reduce((sum, point) => sum + point.totalTokens, 0) / series.length;
  const peak = Math.max(...series.map((point) => point.totalTokens));

  const barX = (index: number) => padding.left + index * step + (step - barWidth) / 2;
  const barY = (value: number) => padding.top + plotHeight - (value / niceMax) * plotHeight;
  const lineY = (percent: number) => padding.top + plotHeight - (Math.max(0, Math.min(100, percent)) / 100) * plotHeight;
  const hitRate = (point: UsageStatsPoint) => (point.promptTokens > 0 ? Math.min(100, (point.cachedTokens / point.promptTokens) * 100) : 0);

  const linePath = series
    .map((point, index) => `${index === 0 ? "M" : "L"}${padding.left + index * step + step / 2},${lineY(hitRate(point))}`)
    .join(" ");

  const leftTicks = [0, 0.25, 0.5, 0.75, 1];
  const rightTicks = [0, 25, 50, 75, 100];
  const labelEvery = Math.max(1, Math.ceil(series.length / 8));

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-tertiary)] tabular-nums">
        <span>峰值 {formatCount(peak)}</span>
        <span>均值 {formatCount(avgTotal)}</span>
      </div>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-76 w-full min-w-[680px]">
          {leftTicks.map((ratio) => {
            const y = padding.top + plotHeight - ratio * plotHeight;
            return (
              <g key={`left-${ratio}`}>
                <line x1={padding.left} x2={width - padding.right} y1={y} y2={y} stroke="var(--chart-grid)" strokeWidth="1" />
                <text x={padding.left - 8} y={y + 4} textAnchor="end" fontSize="11" fill="var(--chart-label)">
                  {formatCount(niceMax * ratio)}
                </text>
              </g>
            );
          })}
          {rightTicks.map((tick) => {
            const y = padding.top + plotHeight - (tick / 100) * plotHeight;
            return (
              <text key={`right-${tick}`} x={width - padding.right + 8} y={y + 4} textAnchor="start" fontSize="11" fill="var(--chart-label)">
                {`${tick}%`}
              </text>
            );
          })}
          {series.map((point, index) => {
            const x = barX(index);
            const promptTop = barY(point.promptTokens);
            const completionTop = barY(point.promptTokens + point.completionTokens);
            const promptHeight = Math.max(0, padding.top + plotHeight - promptTop);
            const completionHeight = Math.max(0, promptTop - completionTop);
            return (
              <g key={point.bucketStart}>
                <rect x={x} y={promptTop} width={barWidth} height={promptHeight} rx="1.5" fill="#007aff" opacity="0.88">
                  <title>{`${formatBucketLabel(point.bucketStart, bucketSeconds)} Prompt ${formatCount(point.promptTokens)}`}</title>
                </rect>
                <rect x={x} y={completionTop} width={barWidth} height={completionHeight} rx="1.5" fill="#10b981" opacity="0.9">
                  <title>{`${formatBucketLabel(point.bucketStart, bucketSeconds)} Completion ${formatCount(point.completionTokens)}`}</title>
                </rect>
              </g>
            );
          })}
          <line
            x1={padding.left}
            x2={width - padding.right}
            y1={barY(avgTotal)}
            y2={barY(avgTotal)}
            stroke="#f59e0b"
            strokeWidth="1"
            strokeDasharray="4 4"
            opacity="0.7"
          />
          <path d={linePath} fill="none" stroke="#f97316" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
          {series.map((point, index) => (
            <circle
              key={`dot-${point.bucketStart}`}
              cx={padding.left + index * step + step / 2}
              cy={lineY(hitRate(point))}
              r={series.length > 60 ? 1.5 : 2.8}
              fill="#f97316"
            />
          ))}
          {series.map((point, index) => {
            if (index % labelEvery !== 0) return null;
            return (
              <text
                key={`label-${point.bucketStart}`}
                x={padding.left + index * step + step / 2}
                y={height - 12}
                textAnchor="middle"
                fontSize="10.5"
                fill="var(--chart-label)"
              >
                {formatBucketLabel(point.bucketStart, bucketSeconds)}
              </text>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function niceCeil(value: number): number {
  if (value <= 0) return 1;
  const exponent = Math.floor(Math.log10(value));
  const base = Math.pow(10, exponent);
  const fraction = value / base;
  const niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return niceFraction * base;
}
