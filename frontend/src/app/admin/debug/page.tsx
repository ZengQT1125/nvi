"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import { Copy, Play, RefreshCw, Search, Zap } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { copyToClipboard } from "@/lib/clipboard";

const fetcher = async (url: string) => {
  const res = await fetch(url, { cache: "no-store" });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || "request_failed");
  }
  return data;
};

type TokenHeader = "authorization" | "x-api-key" | "x-goog-api-key";
type TestMode = "models" | "chat" | "responses" | "embeddings" | "claude" | "gemini_generate" | "gemini_stream";
type ResponseTab = "json" | "raw" | "headers";

type MasterKeyItem = {
  id: number;
  name: string;
  maskedKey: string;
  status: string;
};

type MasterKeyResponse = {
  keys: MasterKeyItem[];
};

type SystemConfig = {
  gatewayBaseURL: string;
};

type UpstreamModelsResponse = {
  generatedAt: string;
  probeKeyName: string;
  models: Array<{
    id: string;
    supportsChatCandidate: boolean;
    supportsEmbeddingsCandidate: boolean;
  }>;
  cached?: boolean;
  warning?: string;
};

type DebugResult = {
  ok: boolean;
  status: number;
  statusText: string;
  contentType: string;
  durationMs: number;
  headers: Record<string, string>;
  bodyText: string;
  bodyJson: unknown;
  error?: string;
};

type UpstreamDebugInfo = {
  operation: string;
  keyName: string;
  keyChain: string;
  attempts: string;
  switched: string;
  lastError: string;
};

type BatchItem = {
  mode: TestMode;
  label: string;
  ok: boolean;
  status: number;
  statusText: string;
  durationMs: number;
  contentType: string;
  headers: Record<string, string>;
  bodyText: string;
  bodyJson: unknown;
  error?: string;
  upstream: UpstreamDebugInfo | null;
};

const modeLabels: Record<TestMode, string> = {
  models: "获取模型列表",
  chat: "OpenAI Chat",
  responses: "OpenAI Responses",
  embeddings: "OpenAI Embeddings",
  claude: "Claude Messages",
  gemini_generate: "Gemini Generate",
  gemini_stream: "Gemini Stream",
};

function parseUpstreamDebugInfo(result: DebugResult | null): UpstreamDebugInfo | null {
  if (!result) return null;
  return {
    operation: result.headers["x-gateway-upstream-operation"] || "",
    keyName: result.headers["x-gateway-upstream-key-name"] || "",
    keyChain: result.headers["x-gateway-upstream-key-chain"] || "",
    attempts: result.headers["x-gateway-upstream-attempts"] || "0",
    switched: result.headers["x-gateway-upstream-switched"] || "false",
    lastError: result.headers["x-gateway-upstream-last-error"] || "",
  };
}

export default function DebugGatewayPage() {
  const { data: masterKeysData, error: masterKeysError } = useSWR<MasterKeyResponse>("/api/master-keys", fetcher);
  const { data: systemConfig } = useSWR<SystemConfig>("/api/system/config", fetcher);
  const {
    data: upstreamModels,
    error: upstreamModelsError,
    isLoading: upstreamModelsLoading,
    mutate: mutateUpstreamModels,
  } = useSWR<UpstreamModelsResponse>("/api/upstream/models", fetcher, { refreshInterval: 600000 });

  const upstreamModelIds = useMemo(
    () => Array.from(new Set((upstreamModels?.models ?? []).map((item) => item.id).filter(Boolean))),
    [upstreamModels],
  );
  const [models, setModels] = useState<string[]>([]);
  const [modelSearch, setModelSearch] = useState("");
  const modelOptions = useMemo(() => Array.from(new Set([...upstreamModelIds, ...models])), [upstreamModelIds, models]);
  const filteredUpstreamModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return upstreamModelIds;
    return upstreamModelIds.filter((id) => id.toLowerCase().includes(q));
  }, [upstreamModelIds, modelSearch]);

  const masterKeys = masterKeysData?.keys ?? [];
  const gatewayBaseURL = systemConfig?.gatewayBaseURL || "http://127.0.0.1:18080";

  const [testMode, setTestMode] = useState<TestMode>("models");
  const [method, setMethod] = useState<"GET" | "POST">("GET");
  const [path, setPath] = useState("/v1/models");
  const [tokenHeader, setTokenHeader] = useState<TokenHeader>("authorization");
  const [token, setToken] = useState("");
  const [extraHeadersText, setExtraHeadersText] = useState("");
  const [body, setBody] = useState("");
  const [selectedMasterKeyId, setSelectedMasterKeyId] = useState("");
  const [loadingToken, setLoadingToken] = useState(false);
  const [sending, setSending] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [selectedModel, setSelectedModel] = useState("");
  const activeModel = selectedModel || upstreamModelIds[0] || "";
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DebugResult | null>(null);
  const [responseTab, setResponseTab] = useState<ResponseTab>("json");
  const [batchResults, setBatchResults] = useState<BatchItem[]>([]);

  const selectAndCopyModel = async (modelId: string) => {
    setSelectedModel(modelId);
    applyRecommendedTemplate(testMode, modelId);
    const copied = await copyToClipboard(modelId);
    if (copied) {
      setMessage(`已选中并复制：${modelId}`);
      setError(null);
    } else {
      setError(`复制失败，请手动复制：${modelId}`);
    }
  };

  const copyCurlPreview = async () => {
    const copied = await copyToClipboard(curlPreview);
    if (copied) {
      setMessage("已复制 curl 命令");
      setError(null);
      return;
    }
    setError("复制 curl 失败，请手动复制。");
  };

  function applyRecommendedTemplate(mode: TestMode, model: string) {
    const payload = buildTemplate(mode, model);
    setMethod(payload.method);
    setPath(payload.path);
    setTokenHeader(payload.tokenHeader);
    setExtraHeadersText(payload.extraHeadersText);
    setBody(payload.body);
  }

  const loadMasterKey = async () => {
    if (!selectedMasterKeyId) {
      setError("请先选择一个自定义 API Key。");
      return;
    }
    setLoadingToken(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/master-keys/${selectedMasterKeyId}/reveal`, { method: "POST" });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.plainKey) {
        setError(payload?.error || "载入 API Key 失败。");
        return;
      }
      setToken(payload.plainKey);
      setMessage(`已载入 ${payload?.name || "API Key"}`);
    } catch {
      setError("载入 API Key 失败。");
    } finally {
      setLoadingToken(false);
    }
  };

  const sendDebugRequest = async (
    override?: Partial<{
      mode: TestMode;
      path: string;
      method: "GET" | "POST";
      tokenHeader: TokenHeader;
      body: string;
      extraHeadersText: string;
    }>,
  ) => {
    const finalPath = override?.path ?? path;
    const finalMethod = override?.method ?? method;
    const finalTokenHeader = override?.tokenHeader ?? tokenHeader;
    const finalBody = override?.body ?? body;
    const finalHeadersText = override?.extraHeadersText ?? extraHeadersText;

    const headers: Record<string, string> = {};
    if (finalHeadersText.trim()) {
      try {
        Object.assign(headers, JSON.parse(finalHeadersText));
      } catch {
        throw new Error("额外请求头 JSON 格式错误");
      }
    }

    const res = await fetch("/api/debug/gateway", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: finalPath,
        method: finalMethod,
        token,
        tokenHeader: finalTokenHeader,
        headers,
        body: finalMethod === "GET" ? "" : finalBody,
      }),
    });
    return (await res.json()) as DebugResult;
  };

  const sendRequest = async () => {
    setSending(true);
    setError(null);
    setMessage(null);
    try {
      const payload = await sendDebugRequest();
      setResult(payload);
      setResponseTab(payload.bodyJson ? "json" : "raw");
      if (!payload.ok) {
        setError(payload.error || `请求返回 ${payload.status || 500}`);
      } else {
        setMessage(`完成：HTTP ${payload.status} · ${payload.durationMs} ms`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "调试请求失败。");
    } finally {
      setSending(false);
    }
  };

  const loadModels = async () => {
    setLoadingModels(true);
    setError(null);
    setMessage(null);
    try {
      const payload = await sendDebugRequest({
        mode: "models",
        path: "/v1/models",
        method: "GET",
        tokenHeader: "authorization",
        body: "",
        extraHeadersText: "",
      });
      setResult(payload);
      if (!payload.ok) {
        setError(payload.error || "获取模型列表失败。");
        return;
      }
      const data = (payload.bodyJson as { data?: Array<{ id?: string }> } | null)?.data ?? [];
      const modelIds = Array.from(new Set(data.map((item) => item.id || "").filter(Boolean)));
      setModels(modelIds);
      if (!selectedModel && modelIds[0]) {
        setSelectedModel(modelIds[0]);
        applyRecommendedTemplate(testMode, modelIds[0]);
      }
      setMessage(`已获取 ${modelIds.length} 个模型`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "获取模型列表失败。");
    } finally {
      setLoadingModels(false);
    }
  };

  const runBatchTest = async () => {
    if (!activeModel) {
      setError("请先选择一个模型。");
      return;
    }
    setSending(true);
    setError(null);
    setMessage(null);
    setBatchResults([]);
    const plan: TestMode[] = isEmbeddingCandidate(activeModel) ? ["embeddings"] : ["chat", "responses", "claude", "gemini_generate"];
    const items: BatchItem[] = [];
    let lastPayload: DebugResult | null = null;
    try {
      for (const mode of plan) {
        const preset = buildTemplate(mode, activeModel);
        const payload = await sendDebugRequest({
          mode,
          path: preset.path,
          method: preset.method,
          tokenHeader: preset.tokenHeader,
          body: preset.body,
          extraHeadersText: preset.extraHeadersText,
        });
        lastPayload = payload;
        items.push({
          mode,
          label: modeLabels[mode],
          ok: payload.ok,
          status: payload.status,
          statusText: payload.statusText,
          durationMs: payload.durationMs,
          contentType: payload.contentType,
          headers: payload.headers,
          bodyText: payload.bodyText,
          bodyJson: payload.bodyJson,
          error: payload.ok ? undefined : payload.error || payload.statusText,
          upstream: parseUpstreamDebugInfo(payload),
        });
      }
      setBatchResults(items);
      if (lastPayload) {
        setResult(lastPayload);
      }
      const passed = items.filter((item) => item.ok).length;
      setMessage(`批量测试完成：${passed}/${items.length} 通过`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "批量测试失败。");
    } finally {
      setSending(false);
    }
  };

  const curlPreview = (() => {
    const headerLines: string[] = [];
    if (token.trim()) {
      if (tokenHeader === "authorization") headerLines.push(`-H "Authorization: Bearer ${token.trim()}"`);
      else if (tokenHeader === "x-api-key") headerLines.push(`-H "x-api-key: ${token.trim()}"`);
      else headerLines.push(`-H "x-goog-api-key: ${token.trim()}"`);
    }
    if (extraHeadersText.trim()) {
      try {
        const parsed = JSON.parse(extraHeadersText) as Record<string, string>;
        for (const [key, value] of Object.entries(parsed)) {
          if (key.trim() && String(value).trim()) headerLines.push(`-H "${key}: ${String(value)}"`);
        }
      } catch {
        headerLines.push("# 额外请求头 JSON 格式错误");
      }
    }
    if (method !== "GET") headerLines.push('-H "Content-Type: application/json"');
    const lines = [`curl "${gatewayBaseURL}${path}" -X ${method}`];
    if (headerLines.length) lines.push(...headerLines);
    if (method !== "GET" && body.trim()) lines.push(`-d '${body}'`);
    return lines.join(" \\\n  ");
  })();

  const upstreamDebugInfo = useMemo(() => parseUpstreamDebugInfo(result), [result]);

  return (
    <div className="space-y-5">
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

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>上游模型目录</CardTitle>
            <CardDescription>
              {upstreamModelIds.length} 个模型 · 点击复制并选中
              {upstreamModels?.generatedAt ? ` · 同步于 ${new Date(upstreamModels.generatedAt).toLocaleTimeString()}` : ""}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-52">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--text-tertiary)]" />
              <Input
                value={modelSearch}
                onChange={(e) => setModelSearch(e.target.value)}
                placeholder="搜索模型 ID"
                className="h-8 pl-8 text-xs"
              />
            </div>
            <Button variant="outline" size="sm" onClick={() => mutateUpstreamModels()} disabled={upstreamModelsLoading}>
              <RefreshCw className={upstreamModelsLoading ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
              {upstreamModelsLoading ? "刷新中..." : "刷新"}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {upstreamModelsError ? (
            <div className="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-xs text-[var(--status-danger-text)]">
              读取模型目录失败：{upstreamModelsError instanceof Error ? upstreamModelsError.message : String(upstreamModelsError)}
            </div>
          ) : null}
          {upstreamModels?.cached && upstreamModels.warning ? (
            <div className="rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-4 py-2.5 text-xs text-[var(--status-warning-text)]">
              实时拉取失败，当前为缓存目录（{upstreamModels.warning}）
            </div>
          ) : null}

          {filteredUpstreamModels.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border-strong)] px-4 py-6 text-center text-xs text-[var(--text-tertiary)]">
              {upstreamModelsLoading ? "正在同步上游模型..." : "暂无匹配模型"}
            </div>
          ) : (
            <div className="grid max-h-52 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
              {filteredUpstreamModels.map((modelId) => {
                const active = activeModel === modelId;
                return (
                  <button
                    key={modelId}
                    type="button"
                    onClick={() => {
                      void selectAndCopyModel(modelId);
                    }}
                    title={modelId}
                    className={`cursor-pointer truncate rounded-lg border px-3 py-2 text-left font-mono text-xs transition-colors ${
                      active
                        ? "border-[var(--primary)] bg-[var(--bg-selected)] text-[var(--primary)] font-medium"
                        : "border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    {modelId}
                  </button>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <section className="grid items-start gap-5 xl:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>请求构建</CardTitle>
            <CardDescription className="font-mono">
              {gatewayBaseURL}
              {path}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-secondary)]">自定义 API Key</span>
                <Select value={selectedMasterKeyId} onChange={(e) => setSelectedMasterKeyId(e.target.value)}>
                  <option value="">手动输入</option>
                  {masterKeys.map((item) => (
                    <option key={item.id} value={String(item.id)}>
                      {item.name} · {item.maskedKey}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Token</span>
                <Input value={token} onChange={(e) => setToken(e.target.value)} placeholder="粘贴 API Key" />
              </label>
              <div className="flex items-end">
                <Button variant="outline" onClick={loadMasterKey} disabled={loadingToken || !selectedMasterKeyId}>
                  {loadingToken ? "载入中..." : "载入"}
                </Button>
              </div>
            </div>

            {masterKeysError ? (
              <div className="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--status-danger-text)]">
                读取 API Key 列表失败，请手动输入 Token。
              </div>
            ) : null}

            <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-secondary)]">模型</span>
                <Select
                  value={activeModel}
                  onChange={(e) => {
                    setSelectedModel(e.target.value);
                    applyRecommendedTemplate(testMode, e.target.value);
                  }}
                >
                  <option value="">选择模型</option>
                  {modelOptions.map((model, index) => (
                    <option key={`${model}-${index}`} value={model}>
                      {model}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-secondary)]">协议模板</span>
                <Select
                  value={testMode}
                  onChange={(e) => {
                    const nextMode = e.target.value as TestMode;
                    setTestMode(nextMode);
                    applyRecommendedTemplate(nextMode, activeModel);
                  }}
                >
                  {Object.entries(modeLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </label>
              <div className="flex items-end">
                <Button variant="outline" onClick={loadModels} disabled={loadingModels || !token.trim()}>
                  {loadingModels ? "拉取中..." : "拉取列表"}
                </Button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-secondary)]">方法</span>
                <Select value={method} onChange={(e) => setMethod(e.target.value as "GET" | "POST")}>
                  <option value="GET">GET</option>
                  <option value="POST">POST</option>
                </Select>
              </label>
              <label className="block space-y-1.5 sm:col-span-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">鉴权头</span>
                <Select value={tokenHeader} onChange={(e) => setTokenHeader(e.target.value as TokenHeader)}>
                  <option value="authorization">Authorization: Bearer</option>
                  <option value="x-api-key">x-api-key</option>
                  <option value="x-goog-api-key">x-goog-api-key</option>
                </Select>
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">接口路径</span>
              <Input value={path} onChange={(e) => setPath(e.target.value)} placeholder="/v1/chat/completions" className="font-mono text-xs" />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">额外请求头（JSON）</span>
              <Textarea
                value={extraHeadersText}
                onChange={(e) => setExtraHeadersText(e.target.value)}
                className="min-h-18 font-mono text-xs"
                placeholder='{"anthropic-version":"2023-06-01"}'
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">请求体</span>
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="min-h-48 font-mono text-xs"
                placeholder='{"model":"gpt-4o","messages":[...]}'
              />
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={sendRequest} disabled={sending || !token.trim()}>
                <Play className="h-3.5 w-3.5" />
                {sending ? "请求中..." : "发送请求"}
              </Button>
              <Button variant="outline" onClick={runBatchTest} disabled={sending || !token.trim() || !activeModel}>
                <Zap className="h-3.5 w-3.5" />
                一键测试当前模型
              </Button>
              <Button variant="outline" onClick={copyCurlPreview}>
                <Copy className="h-3.5 w-3.5" />
                复制 curl
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>curl 预览</CardTitle>
              <CardAction>
                <Button variant="ghost" size="xs" onClick={copyCurlPreview}>
                  <Copy className="h-3 w-3" />
                  复制
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent>
              <pre className="max-h-44 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-[var(--border)] bg-[var(--code-bg)] p-3 font-mono text-xs text-[var(--text-primary)]">
                {curlPreview}
              </pre>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>响应结果</CardTitle>
              {result ? (
                <CardAction>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">{result.durationMs} ms</span>
                    <Badge variant={result.ok ? "default" : "destructive"}>
                      {result.status} {result.ok ? "OK" : "FAIL"}
                    </Badge>
                  </div>
                </CardAction>
              ) : null}
            </CardHeader>
            <CardContent>
              {!result ? (
                <div className="rounded-lg border border-dashed border-[var(--border-strong)] px-4 py-10 text-center text-xs text-[var(--text-tertiary)]">
                  发送请求后显示响应详情
                </div>
              ) : (
                <div className="space-y-3.5">
                  {upstreamDebugInfo &&
                  (upstreamDebugInfo.keyName || upstreamDebugInfo.keyChain || upstreamDebugInfo.lastError || upstreamDebugInfo.operation) ? (
                    <div className="grid gap-2 rounded-lg border border-[var(--status-accent-border)] bg-[var(--status-accent-bg)] p-3 text-xs sm:grid-cols-2">
                      <div>
                        上游 Key：<span className="font-medium text-[var(--text-primary)]">{upstreamDebugInfo.keyName || "-"}</span>
                      </div>
                      <div>
                        尝试：<span className="font-mono">{upstreamDebugInfo.attempts}</span> · 切换：
                        {upstreamDebugInfo.switched === "true" ? "是" : "否"}
                      </div>
                      {upstreamDebugInfo.keyChain ? (
                        <div className="sm:col-span-2 break-all">
                          链路：<span className="font-mono">{upstreamDebugInfo.keyChain}</span>
                        </div>
                      ) : null}
                      {upstreamDebugInfo.lastError ? (
                        <div className="sm:col-span-2 break-all text-[var(--status-danger-text)]">
                          最近错误：{upstreamDebugInfo.lastError}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="inline-flex items-center gap-1 rounded-lg bg-[var(--seg-track)] p-1">
                    {([
                      ["json", "JSON"],
                      ["raw", "原始文本 / SSE"],
                      ["headers", "响应头"],
                    ] as const).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setResponseTab(key)}
                        className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                          responseTab === key
                            ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-[var(--border)] bg-[var(--code-bg)] p-3.5 font-mono text-xs text-[var(--text-primary)]">
                    {responseTab === "json"
                      ? result.bodyJson
                        ? formatJSON(result.bodyJson)
                        : "非 JSON 响应，请切换到原始文本视图。"
                      : responseTab === "raw"
                        ? result.bodyText || "(空)"
                        : formatJSON(result.headers)}
                  </pre>

                  {result.error ? <div className="text-xs text-[var(--status-danger-text)]">{result.error}</div> : null}
                </div>
              )}
            </CardContent>
          </Card>

          {batchResults.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>批量测试结果</CardTitle>
                <CardDescription>
                  {batchResults.filter((item) => item.ok).length}/{batchResults.length} 项通过
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {batchResults.map((item, index) => (
                  <div key={`${item.mode}-${index}`} className="rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-[var(--text-primary)]">{item.label}</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[var(--text-tertiary)] tabular-nums">
                          HTTP {item.status} · {item.durationMs} ms
                        </span>
                        <Badge variant={item.ok ? "default" : "destructive"}>{item.ok ? "通过" : "失败"}</Badge>
                      </div>
                    </div>
                    {item.upstream?.keyName ? (
                      <div className="mt-1.5 text-[var(--text-secondary)]">
                        上游 Key：{item.upstream.keyName}
                        {item.upstream.lastError ? ` · ${item.upstream.lastError}` : ""}
                      </div>
                    ) : null}
                    {item.error ? <div className="mt-1.5 text-[var(--status-danger-text)]">{item.error}</div> : null}
                    <details className="mt-2">
                      <summary className="cursor-pointer text-[var(--primary)]">查看返回内容</summary>
                      <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-md border border-[var(--border)] bg-[var(--code-bg)] p-2.5 font-mono text-[11px] text-[var(--text-primary)]">
                        {item.bodyJson ? formatJSON(item.bodyJson) : item.bodyText || "(空)"}
                      </pre>
                    </details>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function buildTemplate(mode: TestMode, model: string) {
  const selectedModel = model || "meta/llama-3.1-8b-instruct";
  switch (mode) {
    case "models":
      return { method: "GET" as const, path: "/v1/models", tokenHeader: "authorization" as TokenHeader, extraHeadersText: "", body: "" };
    case "chat":
      return {
        method: "POST" as const,
        path: "/v1/chat/completions",
        tokenHeader: "authorization" as TokenHeader,
        extraHeadersText: "",
        body: JSON.stringify({ model: selectedModel, messages: [{ role: "user", content: "Hello" }], stream: false }, null, 2),
      };
    case "responses":
      return {
        method: "POST" as const,
        path: "/v1/responses",
        tokenHeader: "authorization" as TokenHeader,
        extraHeadersText: "",
        body: JSON.stringify({ model: selectedModel, input: "Write a Go hello world", stream: false }, null, 2),
      };
    case "embeddings":
      return {
        method: "POST" as const,
        path: "/v1/embeddings",
        tokenHeader: "authorization" as TokenHeader,
        extraHeadersText: "",
        body: JSON.stringify({ model: selectedModel, input: ["NVIDIA", "OpenAI compatibility"] }, null, 2),
      };
    case "claude":
      return {
        method: "POST" as const,
        path: "/anthropic/v1/messages",
        tokenHeader: "x-api-key" as TokenHeader,
        extraHeadersText: JSON.stringify({ "anthropic-version": "2023-06-01" }, null, 2),
        body: JSON.stringify({ model: selectedModel, max_tokens: 256, stream: false, messages: [{ role: "user", content: "Hello" }] }, null, 2),
      };
    case "gemini_generate":
      return {
        method: "POST" as const,
        path: `/v1beta/models/${encodeURIComponent(selectedModel)}:generateContent`,
        tokenHeader: "x-goog-api-key" as TokenHeader,
        extraHeadersText: "",
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Hello" }] }] }, null, 2),
      };
    case "gemini_stream":
      return {
        method: "POST" as const,
        path: `/v1beta/models/${encodeURIComponent(selectedModel)}:streamGenerateContent?alt=sse`,
        tokenHeader: "x-goog-api-key" as TokenHeader,
        extraHeadersText: "",
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Reply in one sentence." }] }] }, null, 2),
      };
  }
}

function isEmbeddingCandidate(model: string) {
  const lower = model.toLowerCase();
  return lower.includes("embed") || lower.includes("embedding") || lower.includes("e5") || lower.includes("bge") || lower.includes("rerank");
}

function formatJSON(value: unknown) {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}
