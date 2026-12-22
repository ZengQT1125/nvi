"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Save } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { copyToClipboard } from "@/lib/clipboard";

interface SystemConfig {
  upstreamBaseURL: string;
  bypassProxyModels: string[];
  schedulerStrategy: string;
  maxRetries: number;
  maxConcurrency: number;
  requestTimeoutSecond: number;
  gatewayBaseURL: string;
  firstByteTimeoutMs: number;
  healthProbeTimeoutSecond: number;
  streamIdleTimeoutSecond: number;
  streamKeepAliveSecond: number;
  transportRetryCount: number;
  transportRetryBackoffMs: number;
  enableOpenAI: boolean;
  enableClaude: boolean;
  enableGemini: boolean;
  anonymousAccess: boolean;
  paramOverrides: string;
}

const defaultConfig: SystemConfig = {
  upstreamBaseURL: "https://integrate.api.nvidia.com/v1",
  bypassProxyModels: [],
  schedulerStrategy: "weighted_round_robin",
  maxRetries: 5,
  maxConcurrency: 3,
  requestTimeoutSecond: 600,
  gatewayBaseURL: "http://127.0.0.1:18080",
  firstByteTimeoutMs: 90000,
  healthProbeTimeoutSecond: 45,
  streamIdleTimeoutSecond: 600,
  streamKeepAliveSecond: 15,
  transportRetryCount: 2,
  transportRetryBackoffMs: 300,
  enableOpenAI: true,
  enableClaude: true,
  enableGemini: true,
  anonymousAccess: false,
  paramOverrides: "",
};

const apiRoutes = [
  { label: "OpenAI Models", path: "/v1/models" },
  { label: "OpenAI Chat", path: "/v1/chat/completions" },
  { label: "OpenAI Responses", path: "/v1/responses" },
  { label: "OpenAI Embeddings", path: "/v1/embeddings" },
  { label: "Claude Messages", path: "/anthropic/v1/messages" },
  { label: "Gemini Stream", path: "/v1beta/models/{model}:streamGenerateContent" },
] as const;

function parseModelList(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const piece of raw.split(/[\n,;]+/)) {
    const model = piece.trim();
    if (!model || seen.has(model)) continue;
    seen.add(model);
    result.push(model);
  }
  return result;
}

function joinModelList(models?: string[]): string {
  return Array.isArray(models) ? models.join("\n") : "";
}

function validateParamOverrides(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return "参数覆盖不是合法 JSON，请检查格式。";
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return '参数覆盖必须是 JSON 对象，例如 {"reasoning_effort":"high"}。';
  }
  return null;
}

export default function SystemConfigPage() {
  const [config, setConfig] = useState<SystemConfig>(defaultConfig);
  const [bypassText, setBypassText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const configRes = await fetch("/api/system/config", { cache: "no-store" });
        const configData = await configRes.json().catch(() => null);
        if (!configRes.ok) {
          setError(configData?.error || "读取系统设置失败。");
          return;
        }
        setConfig({ ...defaultConfig, ...configData });
        setBypassText(joinModelList(configData?.bypassProxyModels));
      } catch {
        setError("读取系统设置失败。");
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  const updateField = <K extends keyof SystemConfig>(key: K, value: SystemConfig[K]) => {
    setConfig((current) => ({ ...current, [key]: value }));
  };

  const saveConfig = async (nextConfig: SystemConfig, successMessage?: string) => {
    const payload: Record<string, unknown> = { ...nextConfig, bypassProxyModels: parseModelList(bypassText) };
    const res = await fetch("/api/system/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(data?.error || "保存失败。");
    }
    const normalized = { ...defaultConfig, ...(data?.config || nextConfig) };
    setConfig(normalized);
    setBypassText(joinModelList(normalized.bypassProxyModels));
    setMessage(successMessage || data?.message || "系统设置已保存。");
  };

  const save = async () => {
    const paramError = validateParamOverrides(config.paramOverrides);
    if (paramError) {
      setMessage(null);
      setError(paramError);
      return;
    }
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      await saveConfig(config);
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败。");
    } finally {
      setSaving(false);
    }
  };

  const handleCopyPath = async (routePath: string) => {
    const ok = await copyToClipboard(`${config.gatewayBaseURL}${routePath}`);
    if (!ok) return;
    setCopiedPath(routePath);
    window.setTimeout(() => setCopiedPath(null), 1600);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-[var(--text-secondary)]">保存后立即生效</div>
        <Button size="sm" onClick={save} disabled={loading || saving}>
          <Save className="h-3.5 w-3.5" />
          {saving ? "保存中..." : "保存设置"}
        </Button>
      </div>

      {(message || error) && (
        <div
          className={`rounded-xl border px-4 py-3 text-[13px] ${
            error
              ? "border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]"
              : "border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]"
          }`}
        >
          {error || message}
        </div>
      )}

      {config.anonymousAccess ? (
        <div className="rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-4 py-3 text-[13px] text-[var(--status-warning-text)]">
          匿名访问已开启，建议配置自定义 API Key 后关闭。
        </div>
      ) : null}

      <section className="grid items-start gap-5 xl:grid-cols-[1.35fr_0.65fr]">
        <Card>
          <CardHeader>
            <CardTitle>上游与调度参数</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-secondary)]">网关出口地址</span>
                <Input value={config.gatewayBaseURL} disabled className="font-mono text-xs" />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-secondary)]">上游地址</span>
                <Input
                  value={config.upstreamBaseURL}
                  onChange={(e) => updateField("upstreamBaseURL", e.target.value)}
                  placeholder="https://integrate.api.nvidia.com/v1"
                  disabled={loading}
                  className="font-mono text-xs"
                />
              </label>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-secondary)]">调度策略</span>
                <Input
                  value={config.schedulerStrategy}
                  onChange={(e) => updateField("schedulerStrategy", e.target.value)}
                  disabled={loading}
                  className="font-mono text-xs"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-secondary)]">首包切换超时（毫秒）</span>
                <Input
                  type="number"
                  min="500"
                  value={String(config.firstByteTimeoutMs)}
                  onChange={(e) => updateField("firstByteTimeoutMs", Number(e.target.value))}
                  disabled={loading}
                />
              </label>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-secondary)]">最大重试</span>
                <Input
                  type="number"
                  min="0"
                  value={String(config.maxRetries)}
                  onChange={(e) => updateField("maxRetries", Number(e.target.value))}
                  disabled={loading}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-secondary)]">单 Key 并发</span>
                <Input
                  type="number"
                  min="1"
                  value={String(config.maxConcurrency)}
                  onChange={(e) => updateField("maxConcurrency", Number(e.target.value))}
                  disabled={loading}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-secondary)]">请求超时（秒）</span>
                <Input
                  type="number"
                  min="30"
                  value={String(config.requestTimeoutSecond)}
                  onChange={(e) => updateField("requestTimeoutSecond", Number(e.target.value))}
                  disabled={loading}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-secondary)]">健康探测超时（秒）</span>
                <Input
                  type="number"
                  min="5"
                  value={String(config.healthProbeTimeoutSecond)}
                  onChange={(e) => updateField("healthProbeTimeoutSecond", Number(e.target.value))}
                  disabled={loading}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-secondary)]">流式空闲超时（秒）</span>
                <Input
                  type="number"
                  min="30"
                  value={String(config.streamIdleTimeoutSecond)}
                  onChange={(e) => updateField("streamIdleTimeoutSecond", Number(e.target.value))}
                  disabled={loading}
                />
                <span className="block text-[11px] text-[var(--text-tertiary)]">长任务建议 ≥600s</span>
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-secondary)]">流式心跳间隔（秒）</span>
                <Input
                  type="number"
                  min="0"
                  value={String(config.streamKeepAliveSecond)}
                  onChange={(e) => updateField("streamKeepAliveSecond", Number(e.target.value))}
                  disabled={loading}
                />
                <span className="block text-[11px] text-[var(--text-tertiary)]">0 为关闭，建议 10~30s</span>
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">直连放行模型</span>
              <Textarea
                value={bypassText}
                onChange={(e) => setBypassText(e.target.value)}
                placeholder={"每行一个模型名，如：\ngoogle/diffusiongemma-26b-a4b-it"}
                disabled={loading}
                className="min-h-20 font-mono text-xs"
              />
              <span className="block text-[11px] text-[var(--text-tertiary)]">命中模型跳过自定义上游地址，直连 NVIDIA 官方接口</span>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">默认参数覆盖（JSON）</span>
              <Textarea
                value={config.paramOverrides}
                onChange={(e) => updateField("paramOverrides", e.target.value)}
                placeholder={'{\n  "reasoning_effort": "high"\n}'}
                className="min-h-28 font-mono text-xs leading-5"
                spellCheck={false}
                disabled={loading}
              />
              <span className="block text-[11px] text-[var(--text-tertiary)]">对话请求缺省补全，客户端已传字段优先</span>
            </label>
          </CardContent>
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>协议与访问控制</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              <Toggle label="OpenAI 出口" checked={config.enableOpenAI} onChange={(value) => updateField("enableOpenAI", value)} />
              <Toggle label="Claude 出口" checked={config.enableClaude} onChange={(value) => updateField("enableClaude", value)} />
              <Toggle label="Gemini 出口" checked={config.enableGemini} onChange={(value) => updateField("enableGemini", value)} />
              <Toggle
                label="允许匿名访问"
                description="无需自定义 API Key 即可调用"
                checked={config.anonymousAccess}
                onChange={(value) => updateField("anonymousAccess", value)}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>接口路径</CardTitle>
              <CardDescription>点击复制完整地址</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {apiRoutes.map((route) => {
                const copied = copiedPath === route.path;
                return (
                  <button
                    key={route.path}
                    type="button"
                    onClick={() => handleCopyPath(route.path)}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] text-[var(--text-tertiary)]">{route.label}</div>
                      <div className="truncate font-mono text-xs text-[var(--text-primary)]">{route.path}</div>
                    </div>
                    <span className="shrink-0 text-[var(--text-tertiary)]">
                      {copied ? <Check className="h-3.5 w-3.5 text-[var(--status-success-text)]" /> : <Copy className="h-3.5 w-3.5" />}
                    </span>
                  </button>
                );
              })}
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  );
}

function Toggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5">
      <div>
        <div className="text-[13px] font-medium text-[var(--text-primary)]">{label}</div>
        {description ? <div className="text-[11px] text-[var(--text-tertiary)]">{description}</div> : null}
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}
