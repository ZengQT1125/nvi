"use client";

import { useState } from "react";
import useSWR from "swr";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";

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
];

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
  const { data, error, isLoading, mutate } = useSWR<UsageStatsResponse>(`/api/usage/stats?days=${days}`, fetcher, {
    refreshInterval: 30000,
  });

  const summary = data?.summary;
  const series = data?.series ?? [];
  const promptShare = summary && summary.totalTokens > 0 ? (summary.promptTokens / summary.totalTokens) * 100 : 0;
  const completionShare = summary && summary.totalTokens > 0 ? (summary.completionTokens / summary.totalTokens) * 100 : 0;

  return (
    <div className="space-y-6 text-slate-900">
      <Card className="border border-slate-200/70 bg-white/90 shadow-sm">
        <CardHeader className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <CardTitle>用量总览</CardTitle>
            <CardDescription>
              {data
                ? `近 ${data.days} 天 · ${series.length} 个分桶 · 数据自 ${new Date(series[0]?.bucketStart * 1000 || Date.now()).toLocaleString()}`
                : "正在读取用量统计..."}
            </CardDescription>
          </div>
          <div className="flex items-center gap-3">
            <Select value={days} onChange={(e) => setDays(e.target.value)}>
              {RANGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </Select>
            <Button variant="outline" onClick={() => mutate()}>刷新</Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {error ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">
              读取用量统计失败：{error instanceof Error ? error.message : String(error)}
            </div>
          ) : null}
          {isLoading && !data ? (
            <div className="rounded-2xl border border-slate-200 bg-white px-5 py-12 text-center text-sm text-slate-500">正在读取用量统计...</div>
          ) : null}

          {summary ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              <UsageCard title="请求数" value={formatCount(summary.requests)} sub={`其中失败 ${formatCount(summary.failures)} 次`} accent="text-sky-600" />
              <UsageCard title="总 token" value={formatCount(summary.totalTokens)} sub={`prompt ${promptShare.toFixed(1)}% · completion ${completionShare.toFixed(1)}%`} accent="text-sky-600" progress={100} />
              <UsageCard title="总积分" value={summary.credits.toFixed(2)} sub="1 积分 = 1.5M token" accent="text-sky-600" />
              <UsageCard title="平均缓存命中率" value={formatPercent(summary.cacheHitRate)} sub={`命中 ${formatCount(summary.cachedTokens)} · 未命中 ${formatCount(summary.uncachedTokens)}`} accent="text-sky-600" />
              <UsageCard title="prompt" value={formatCount(summary.promptTokens)} sub={`占比 ${promptShare.toFixed(1)}%`} accent="text-indigo-600" />
              <UsageCard title="completion" value={formatCount(summary.completionTokens)} sub={`占比 ${completionShare.toFixed(1)}%`} accent="text-emerald-600" />
              <UsageCard title="失败尝试" value={formatCount(summary.failures)} sub={`成功率 ${formatPercent(summary.successRate)}`} accent="text-amber-600" />
              <UsageCard title="平均延迟" value={formatSeconds(summary.avgLatencyMs)} sub={`吐字 ${summary.tokensPerSecond.toFixed(1)} tok/s`} accent="text-sky-600" />
            </div>
          ) : null}
        </CardContent>
      </Card>

      {data ? (
        <Card className="border border-slate-200/70 bg-white/90 shadow-sm">
          <CardHeader>
            <CardTitle>Token 时序</CardTitle>
            <CardDescription>按时间分桶的 prompt / completion 堆叠柱与缓存命中率折线。</CardDescription>
          </CardHeader>
          <CardContent>
            <TokenTimelineChart series={series} bucketSeconds={data.bucketSeconds} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function UsageCard({ title, value, sub, accent, progress }: { title: string; value: string; sub?: string; accent: string; progress?: number }) {
  return (
    <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm">
      <div className="text-xs font-medium tracking-wide text-slate-500">{title}</div>
      <div className={`mt-2 text-2xl font-semibold tracking-tight ${accent}`}>{value}</div>
      {typeof progress === "number" ? (
        <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100">
          <div className="h-1.5 rounded-full bg-sky-500" style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} />
        </div>
      ) : null}
      {sub ? <div className="mt-2 text-xs text-slate-500">{sub}</div> : null}
    </div>
  );
}

function TokenTimelineChart({ series, bucketSeconds }: { series: UsageStatsPoint[]; bucketSeconds: number }) {
  if (series.length === 0) {
    return <div className="rounded-xl border border-dashed border-slate-200 px-4 py-10 text-center text-sm text-slate-400">暂无用量数据</div>;
  }
  const width = 1100;
  const height = 320;
  const padding = { left: 64, right: 56, top: 24, bottom: 40 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const step = plotWidth / series.length;
  const barWidth = Math.max(step * 0.55, 2);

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
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500">
        <span>点数 {series.length}</span>
        <span>峰值 {formatCount(peak)}</span>
        <span>均值 {formatCount(avgTotal)}</span>
        <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-sky-500" />prompt</span>
        <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />completion</span>
        <span className="inline-flex items-center gap-1"><span className="h-0.5 w-4 bg-orange-500" />缓存命中率</span>
      </div>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-80 w-full min-w-[720px]">
          {leftTicks.map((ratio) => {
            const y = padding.top + plotHeight - ratio * plotHeight;
            return (
              <g key={`left-${ratio}`}>
                <line x1={padding.left} x2={width - padding.right} y1={y} y2={y} stroke="#e2e8f0" strokeWidth="1" />
                <text x={padding.left - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#64748b">{formatCount(niceMax * ratio)}</text>
              </g>
            );
          })}
          {rightTicks.map((tick) => {
            const y = padding.top + plotHeight - (tick / 100) * plotHeight;
            return (
              <text key={`right-${tick}`} x={width - padding.right + 8} y={y + 4} textAnchor="start" fontSize="11" fill="#94a3b8">{`${tick}%`}</text>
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
                <rect x={x} y={promptTop} width={barWidth} height={promptHeight} fill="#3b82f6" opacity="0.85">
                  <title>{`${formatBucketLabel(point.bucketStart, bucketSeconds)} prompt ${formatCount(point.promptTokens)}`}</title>
                </rect>
                <rect x={x} y={completionTop} width={barWidth} height={completionHeight} fill="#10b981" opacity="0.9">
                  <title>{`${formatBucketLabel(point.bucketStart, bucketSeconds)} completion ${formatCount(point.completionTokens)}`}</title>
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
          <path d={linePath} fill="none" stroke="#f97316" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
          {series.map((point, index) => (
            <circle
              key={`dot-${point.bucketStart}`}
              cx={padding.left + index * step + step / 2}
              cy={lineY(hitRate(point))}
              r={series.length > 60 ? 1.5 : 3}
              fill="#f97316"
            />
          ))}
          {series.map((point, index) => {
            if (index % labelEvery !== 0) return null;
            return (
              <text
                key={`label-${point.bucketStart}`}
                x={padding.left + index * step + step / 2}
                y={height - 14}
                textAnchor="middle"
                fontSize="10"
                fill="#64748b"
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
