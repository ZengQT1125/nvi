"use client";

import useSWR from "swr";

import { MetricCard } from "@/components/dashboard/visuals";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const fetcher = async (url: string) => {
  const res = await fetch(url, { cache: "no-store" });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || "request_failed");
  }
  return data;
};

type UpstreamRuntimeEvent = {
  at: string;
  operation: string;
  operationLabel?: string;
  model?: string;
  stage: string;
  stageLabel?: string;
  sourceType?: string;
  sourceLabel?: string;
  upstreamKeyName?: string;
  success: boolean;
  httpStatus?: number;
  detail?: string;
  rawDetail?: string;
  reasoningEffort?: string;
  durationMs?: number;
  firstByteMs?: number;
};

type UpstreamRuntimeSnapshot = {
  generatedAt: string;
  summary: {
    totalKeys: number;
    activeKeys: number;
    coolingKeys: number;
    deadKeys: number;
    disabledKeys: number;
    schedulerStats?: {
      active: number;
      cooling: number;
      dead: number;
    } | null;
  };
  lastEvent?: UpstreamRuntimeEvent | null;
  recentEvents: UpstreamRuntimeEvent[];
};

export default function LogsPage() {
  const { data: runtimeData, error } = useSWR<UpstreamRuntimeSnapshot>("/api/upstream/runtime", fetcher, { refreshInterval: 5000 });

  return (
    <div className="space-y-6 text-slate-900">
      <section className="rounded-[30px] border border-slate-200/70 bg-[radial-gradient(circle_at_top_left,rgba(186,230,253,0.7),transparent_28%),linear-gradient(180deg,rgba(255,255,255,0.96),rgba(248,250,252,0.94))] p-8 shadow-sm">
        <div className="flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <div className="text-xs uppercase tracking-[0.24em] text-slate-400">调用日志</div>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900 md:text-4xl">上游池实时状态与最近转发记录</h1>
            <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-500">
              这里只读取网关内存里的实时快照，不会额外请求 NVIDIA 官方 API；每条记录来自网关实际转发上游时的尝试结果，页面每 5 秒自动刷新。
            </p>
          </div>
          <div className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm text-slate-600">
            更新时间：{runtimeData?.generatedAt ? new Date(runtimeData.generatedAt).toLocaleString() : "等待数据"}
          </div>
        </div>
      </section>

      {error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">
          读取调用日志失败：{error instanceof Error ? error.message : String(error)}
        </div>
      ) : null}
      {!runtimeData && !error ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-5 py-12 text-center text-sm text-slate-500">正在读取上游池实时状态...</div>
      ) : null}

      {runtimeData ? (
        <Card className="border border-slate-200/70 bg-white/90 shadow-sm">
          <CardHeader>
            <CardTitle>上游池实时状态</CardTitle>
            <CardDescription>只读取网关内存里的实时快照，不会额外请求 NVIDIA 官方 API。</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
              <MetricCard label="总上游 Key" value={`${runtimeData.summary.totalKeys}`} tone="neutral" />
              <MetricCard label="可用 Key" value={`${runtimeData.summary.activeKeys}`} tone="success" />
              <MetricCard label="冷却中" value={`${runtimeData.summary.coolingKeys}`} tone={runtimeData.summary.coolingKeys > 0 ? "warning" : "neutral"} />
              <MetricCard label="已隔离" value={`${runtimeData.summary.deadKeys}`} tone={runtimeData.summary.deadKeys > 0 ? "warning" : "neutral"} />
              <MetricCard label="调度池" value={`${runtimeData.summary.schedulerStats?.active ?? 0}`} delta={`冷却 ${runtimeData.summary.schedulerStats?.cooling ?? 0} / 隔离 ${runtimeData.summary.schedulerStats?.dead ?? 0}`} tone="accent" />
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
              <div className="mb-2 text-xs uppercase tracking-[0.2em] text-slate-400">最近一次上游事件</div>
              {runtimeData.lastEvent ? (
                <div className="space-y-3">
                  <div>时间：{new Date(runtimeData.lastEvent.at).toLocaleString()}</div>
                  <div>
                    操作：<span className="font-medium text-slate-900">{runtimeData.lastEvent.operationLabel || runtimeData.lastEvent.operation}</span>
                    <span className="ml-2 font-mono text-xs text-slate-500">{runtimeData.lastEvent.operation}</span>
                  </div>
                  <div>推理强度：<span className="font-medium text-slate-900">{runtimeData.lastEvent.reasoningEffort || "-"}</span></div>
                  <div>
                    延时：{formatLatency(runtimeData.lastEvent.durationMs)}
                    {runtimeData.lastEvent.firstByteMs ? ` · 首字延迟 ${formatLatency(runtimeData.lastEvent.firstByteMs)}` : ""}
                  </div>
                  <div>上游 Key：<span className="font-medium text-slate-900">{runtimeData.lastEvent.upstreamKeyName || "（还未选中任何 NVIDIA 官方 Key）"}</span></div>
                  <div>结果：{runtimeData.lastEvent.success ? "成功" : "失败"}{runtimeData.lastEvent.httpStatus ? ` / HTTP ${runtimeData.lastEvent.httpStatus}` : ""}</div>
                  {runtimeData.lastEvent.detail ? <div className="break-all text-slate-600">摘要：{runtimeData.lastEvent.detail}</div> : null}
                  {runtimeData.lastEvent.rawDetail ? (
                    <div className="rounded-xl border border-slate-200 bg-white p-3">
                      <div className="text-xs uppercase tracking-[0.2em] text-slate-400">真实上游细节 / 原始证据</div>
                      <pre className="mt-2 whitespace-pre-wrap break-all font-mono text-xs text-slate-700">{runtimeData.lastEvent.rawDetail}</pre>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-white p-3 text-xs text-slate-500">这条记录没有可展示的官方原始返回。</div>
                  )}
                </div>
              ) : (
                <div className="text-slate-500">暂时还没有上游运行事件。</div>
              )}
            </div>

            {runtimeData.recentEvents.length > 0 ? (
              <div className="max-h-[32rem] overflow-y-auto rounded-2xl border border-slate-200 bg-white">
                <table className="min-w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-slate-400">
                      <th className="px-3 py-3">时间</th>
                      <th className="px-3 py-3">操作</th>
                      <th className="px-3 py-3">模型</th>
                      <th className="px-3 py-3">推理强度</th>
                      <th className="px-3 py-3">结果</th>
                      <th className="px-3 py-3">延时</th>
                      <th className="px-3 py-3">上游 Key</th>
                      <th className="px-3 py-3">真实细节</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...runtimeData.recentEvents].reverse().map((event, index) => (
                      <tr key={`${event.at}-${event.operation}-${index}`} className="border-b border-slate-100 align-top text-slate-700">
                        <td className="px-2 py-2.5 whitespace-nowrap">{new Date(event.at).toLocaleTimeString()}</td>
                        <td className="px-2 py-2.5">
                          <div className="text-xs font-medium text-slate-900">{event.operationLabel || event.operation}</div>
                          <div className="font-mono text-[10px] text-slate-500">{event.operation}</div>
                        </td>
                        <td className="px-2 py-2.5 font-mono text-xs break-all">{event.model || "-"}</td>
                        <td className="px-2 py-2.5">
                          <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-700">{event.reasoningEffort || "-"}</span>
                        </td>
                        <td className="px-2 py-2.5">{event.success ? "成功" : "失败"}{event.httpStatus ? ` · ${event.httpStatus}` : ""}</td>
                        <td className="px-2 py-2.5 whitespace-nowrap">
                          <div className="text-xs font-medium text-slate-900">{formatLatency(event.durationMs)}</div>
                          {event.firstByteMs ? <div className="text-[11px] text-slate-500">首字延迟 {formatLatency(event.firstByteMs)}</div> : null}
                        </td>
                        <td className="px-2 py-2.5">{event.upstreamKeyName || "-"}</td>
                        <td className="px-2 py-2.5 max-w-xl whitespace-pre-wrap break-all">{event.rawDetail || event.detail || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function formatLatency(ms?: number) {
  if (!ms || ms <= 0) return "-";
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}
