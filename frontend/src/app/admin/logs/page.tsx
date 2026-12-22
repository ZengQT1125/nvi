"use client";

import useSWR from "swr";

import { MetricCard } from "@/components/dashboard/visuals";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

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
    <div className="space-y-5">
      {error ? (
        <div className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-[13px] text-[var(--status-danger-text)]">
          读取调用日志失败：{error instanceof Error ? error.message : String(error)}
        </div>
      ) : null}

      {!runtimeData && !error ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] px-5 py-12 text-center text-sm text-[var(--text-tertiary)]">
          正在加载运行快照...
        </div>
      ) : null}

      {runtimeData ? (
        <>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <MetricCard label="上游 Key 总数" value={`${runtimeData.summary.totalKeys}`} tone="neutral" />
            <MetricCard label="可用" value={`${runtimeData.summary.activeKeys}`} tone="success" />
            <MetricCard
              label="冷却中"
              value={`${runtimeData.summary.coolingKeys}`}
              tone={runtimeData.summary.coolingKeys > 0 ? "warning" : "neutral"}
            />
            <MetricCard
              label="已隔离"
              value={`${runtimeData.summary.deadKeys}`}
              tone={runtimeData.summary.deadKeys > 0 ? "danger" : "neutral"}
            />
            <MetricCard
              label="调度池活跃"
              value={`${runtimeData.summary.schedulerStats?.active ?? 0}`}
              delta={`冷却 ${runtimeData.summary.schedulerStats?.cooling ?? 0} · 隔离 ${runtimeData.summary.schedulerStats?.dead ?? 0}`}
              tone="accent"
            />
          </section>

          {runtimeData.lastEvent ? (
            <Card>
              <CardHeader>
                <CardTitle>最近一次上游事件</CardTitle>
                <CardDescription className="font-mono">{new Date(runtimeData.lastEvent.at).toLocaleString()}</CardDescription>
                <CardAction>
                  <Badge variant={runtimeData.lastEvent.success ? "default" : "destructive"}>
                    {runtimeData.lastEvent.success ? "成功" : "失败"}
                    {runtimeData.lastEvent.httpStatus ? ` · ${runtimeData.lastEvent.httpStatus}` : ""}
                  </Badge>
                </CardAction>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] p-3.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <div className="text-[var(--text-tertiary)]">操作</div>
                    <div className="mt-1 font-medium text-[var(--text-primary)]">
                      {runtimeData.lastEvent.operationLabel || runtimeData.lastEvent.operation}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-tertiary)]">上游 Key</div>
                    <div className="mt-1 font-medium text-[var(--text-primary)]">{runtimeData.lastEvent.upstreamKeyName || "-"}</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-tertiary)]">推理强度</div>
                    <div className="mt-1 font-mono text-[var(--text-primary)]">{runtimeData.lastEvent.reasoningEffort || "-"}</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-tertiary)]">延时</div>
                    <div className="mt-1 font-mono text-[var(--text-primary)] tabular-nums">
                      {formatLatency(runtimeData.lastEvent.durationMs)}
                      {runtimeData.lastEvent.firstByteMs ? ` / TTFT ${formatLatency(runtimeData.lastEvent.firstByteMs)}` : ""}
                    </div>
                  </div>
                </div>

                {runtimeData.lastEvent.detail ? (
                  <div className="break-all text-xs text-[var(--text-secondary)]">{runtimeData.lastEvent.detail}</div>
                ) : null}

                {runtimeData.lastEvent.rawDetail ? (
                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-[var(--border)] bg-[var(--code-bg)] p-3 font-mono text-xs text-[var(--text-primary)]">
                    {runtimeData.lastEvent.rawDetail}
                  </pre>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>转发记录</CardTitle>
              <CardDescription>每 5 秒自动刷新 · 共 {runtimeData.recentEvents.length} 条</CardDescription>
              <CardAction>
                <span className="font-mono text-[11px] text-[var(--text-tertiary)]">
                  {new Date(runtimeData.generatedAt).toLocaleTimeString()}
                </span>
              </CardAction>
            </CardHeader>
            <CardContent>
              {runtimeData.recentEvents.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--border-strong)] px-4 py-10 text-center text-sm text-[var(--text-tertiary)]">
                  暂无上游调用记录
                </div>
              ) : (
                <div className="max-h-[34rem] overflow-auto rounded-lg border border-[var(--border)]">
                  <table className="min-w-full border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-[var(--bg-muted)] text-left text-[var(--text-secondary)]">
                      <tr className="border-b border-[var(--border)]">
                        <th className="px-3 py-2.5 font-medium">时间</th>
                        <th className="px-3 py-2.5 font-medium">操作</th>
                        <th className="px-3 py-2.5 font-medium">模型</th>
                        <th className="px-3 py-2.5 font-medium">推理强度</th>
                        <th className="px-3 py-2.5 font-medium">结果</th>
                        <th className="px-3 py-2.5 font-medium">延时</th>
                        <th className="px-3 py-2.5 font-medium">上游 Key</th>
                        <th className="px-3 py-2.5 font-medium">上游返回</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)] bg-[var(--bg-surface)]">
                      {[...runtimeData.recentEvents].reverse().map((event, index) => (
                        <tr key={`${event.at}-${event.operation}-${index}`} className="align-top transition-colors hover:bg-[var(--bg-hover)]">
                          <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[var(--text-secondary)] tabular-nums">
                            {new Date(event.at).toLocaleTimeString()}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <div className="font-medium text-[var(--text-primary)]">{event.operationLabel || event.operation}</div>
                            <div className="font-mono text-[10px] text-[var(--text-tertiary)]">{event.operation}</div>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[var(--text-primary)] break-all">{event.model || "-"}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span className="inline-flex rounded border border-[var(--border)] bg-[var(--bg-muted)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                              {event.reasoningEffort || "-"}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <Badge variant={event.success ? "default" : "destructive"}>
                              {event.success ? "成功" : "失败"}
                              {event.httpStatus ? ` ${event.httpStatus}` : ""}
                            </Badge>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap font-mono tabular-nums">
                            <div className="text-[var(--text-primary)]">{formatLatency(event.durationMs)}</div>
                            {event.firstByteMs ? (
                              <div className="text-[10px] text-[var(--text-tertiary)]">TTFT {formatLatency(event.firstByteMs)}</div>
                            ) : null}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap text-[var(--text-secondary)]">{event.upstreamKeyName || "-"}</td>
                          <td className="max-w-md px-3 py-2.5 whitespace-pre-wrap break-all font-mono text-[11px] text-[var(--text-secondary)]">
                            {event.rawDetail || event.detail || "-"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}

function formatLatency(ms?: number) {
  if (!ms || ms <= 0) return "-";
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}
