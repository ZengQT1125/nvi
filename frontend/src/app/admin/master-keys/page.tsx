"use client";

import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { Copy } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { copyToClipboard } from "@/lib/clipboard";

const fetcher = async (url: string) => {
  const res = await fetch(url, { cache: "no-store" });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || "request_failed");
  }
  return data;
};

interface MasterKey {
  id: number;
  name: string;
  maskedKey: string;
  rpm: number;
  tpm: number;
  quota: number;
  usedQuota: number;
  status: string;
  createdAt: string;
  updatedAt: string;
}

interface MasterKeyResponse {
  keys: MasterKey[];
}

interface SystemConfig {
  gatewayBaseURL: string;
  anonymousAccess: boolean;
}

interface MasterKeyFormState {
  name: string;
  key: string;
  rpm: string;
  tpm: string;
  quota: string;
  rpmUnlimited: boolean;
  tpmUnlimited: boolean;
  quotaUnlimited: boolean;
}

type ExampleTab = "models" | "openai" | "responses" | "embeddings" | "claude" | "gemini";

const emptyForm: MasterKeyFormState = {
  name: "",
  key: "",
  rpm: "",
  tpm: "",
  quota: "",
  rpmUnlimited: true,
  tpmUnlimited: true,
  quotaUnlimited: true,
};

function buildPayloadFromForm(form: MasterKeyFormState) {
  return {
    name: form.name.trim(),
    key: form.key.trim(),
    rpm: form.rpmUnlimited ? 0 : Number(form.rpm),
    tpm: form.tpmUnlimited ? 0 : Number(form.tpm),
    quota: form.quotaUnlimited ? -1 : Number(form.quota),
  };
}

function buildEditForm(key: MasterKey): MasterKeyFormState {
  return {
    name: key.name,
    key: "",
    rpm: key.rpm > 0 ? String(key.rpm) : "",
    tpm: key.tpm > 0 ? String(key.tpm) : "",
    quota: key.quota >= 0 ? String(key.quota) : "",
    rpmUnlimited: key.rpm === 0,
    tpmUnlimited: key.tpm === 0,
    quotaUnlimited: key.quota === -1,
  };
}

function formatLimit(value: number, unlimitedValue = 0) {
  return value === unlimitedValue ? "不限" : String(value);
}

export default function MasterKeysPage() {
  const { data, error, mutate } = useSWR<MasterKeyResponse>("/api/master-keys", fetcher, { refreshInterval: 5000 });
  const { data: systemConfig } = useSWR<SystemConfig>("/api/system/config", fetcher);

  const keys = useMemo(() => [...(data?.keys ?? [])].sort((a, b) => a.id - b.id), [data?.keys]);
  const gatewayBaseURL = systemConfig?.gatewayBaseURL || "http://127.0.0.1:18080";

  const [createForm, setCreateForm] = useState<MasterKeyFormState>(() => ({ ...emptyForm }));
  const [editForm, setEditForm] = useState<MasterKeyFormState>(() => ({ ...emptyForm }));
  const [editingId, setEditingId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [plainKeyNotice, setPlainKeyNotice] = useState<string | null>(null);
  const [exampleToken, setExampleToken] = useState<string>("sk-<your-custom-api-key>");
  const [activeTab, setActiveTab] = useState<ExampleTab>("openai");

  useEffect(() => {
    if (!message && !errorMessage) return;
    const timer = window.setTimeout(() => {
      setMessage(null);
      setErrorMessage(null);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [message, errorMessage]);

  const resetMessages = () => {
    setMessage(null);
    setErrorMessage(null);
  };

  const setVisibleToken = (token: string | null) => {
    setPlainKeyNotice(token);
    if (token) setExampleToken(token);
  };

  const copyText = async (text: string, okMessage: string) => {
    try {
      const copied = await copyToClipboard(text);
      if (!copied) throw new Error("copy_failed");
      setMessage(okMessage);
    } catch {
      setErrorMessage("复制失败，请手动复制。");
    }
  };

  const validateForm = (form: MasterKeyFormState) => {
    if (!form.name.trim()) return "名称不能为空。";

    if (!form.rpmUnlimited) {
      if (!form.rpm.trim()) return "请填写 RPM 上限。";
      const rpm = Number(form.rpm);
      if (!Number.isInteger(rpm) || rpm <= 0) return "RPM 必须是大于 0 的整数。";
    }

    if (!form.tpmUnlimited) {
      if (!form.tpm.trim()) return "请填写 TPM 上限。";
      const tpm = Number(form.tpm);
      if (!Number.isInteger(tpm) || tpm <= 0) return "TPM 必须是大于 0 的整数。";
    }

    if (!form.quotaUnlimited) {
      if (!form.quota.trim()) return "请填写总配额。";
      const quota = Number(form.quota);
      if (!Number.isInteger(quota) || quota < 0) return "配额必须是 0 或更大的整数。";
    }

    return null;
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setVisibleToken(null);
    const validation = validateForm(createForm);
    if (validation) {
      setErrorMessage(validation);
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/master-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...buildPayloadFromForm(createForm),
          status: "Active",
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMessage(payload?.error || "创建失败。");
        return;
      }
      setCreateForm({ ...emptyForm });
      setMessage(payload?.message || "已创建自定义 API Key。");
      setVisibleToken(payload?.plainKey ?? null);
      await mutate();
    } finally {
      setIsSubmitting(false);
    }
  };

  const startEdit = (key: MasterKey) => {
    resetMessages();
    setVisibleToken(null);
    setEditingId(key.id);
    setEditForm(buildEditForm(key));
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditForm({ ...emptyForm });
  };

  const submitEdit = async (id: number) => {
    resetMessages();
    setVisibleToken(null);
    const validation = validateForm(editForm);
    if (validation) {
      setErrorMessage(validation);
      return;
    }
    setBusyId(id);
    try {
      const res = await fetch(`/api/master-keys/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayloadFromForm(editForm)),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMessage(payload?.error || "保存失败。");
        return;
      }
      setMessage(payload?.message || "已更新自定义 API Key。");
      setVisibleToken(payload?.plainKey ?? null);
      cancelEdit();
      await mutate();
    } finally {
      setBusyId(null);
    }
  };

  const updateStatus = async (id: number, status: "Active" | "Disabled") => {
    resetMessages();
    setBusyId(id);
    try {
      const res = await fetch(`/api/master-keys/${id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMessage(payload?.error || "更新状态失败。");
        return;
      }
      setMessage(payload?.message || "状态已更新。");
      await mutate();
    } finally {
      setBusyId(null);
    }
  };

  const revealAndCopyKey = async (id: number) => {
    resetMessages();
    setBusyId(id);
    try {
      const res = await fetch(`/api/master-keys/${id}/reveal`, { method: "POST" });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.plainKey) {
        setErrorMessage(payload?.error || "读取明文 API Key 失败。");
        return;
      }
      setVisibleToken(payload.plainKey);
      await copyText(payload.plainKey, `已复制 ${payload?.name || "API Key"}`);
    } finally {
      setBusyId(null);
    }
  };

  const rotateKey = async (id: number) => {
    resetMessages();
    setVisibleToken(null);
    if (!window.confirm(`确定要轮换自定义 API Key #${id.toString().padStart(4, "0")} 吗？旧 Key 会立即失效。`)) {
      return;
    }
    setBusyId(id);
    try {
      const res = await fetch(`/api/master-keys/${id}/rotate`, { method: "POST" });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.plainKey) {
        setErrorMessage(payload?.error || "轮换失败。");
        return;
      }
      setVisibleToken(payload.plainKey);
      setMessage(payload?.message || "已轮换 API Key。");
      await mutate();
    } finally {
      setBusyId(null);
    }
  };

  const deleteKey = async (id: number) => {
    resetMessages();
    if (!window.confirm(`确定要删除自定义 API Key #${id.toString().padStart(4, "0")} 吗？`)) return;
    setBusyId(id);
    try {
      const res = await fetch(`/api/master-keys/${id}`, { method: "DELETE" });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMessage(payload?.error || "删除失败。");
        return;
      }
      setMessage(payload?.message || "已删除自定义 API Key。");
      if (editingId === id) cancelEdit();
      await mutate();
    } finally {
      setBusyId(null);
    }
  };

  const curlExamples: Record<ExampleTab, { label: string; snippet: string }> = {
    openai: {
      label: "Chat",
      snippet: `curl ${gatewayBaseURL}/v1/chat/completions \\
  -H "Authorization: Bearer ${exampleToken}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "gpt-4o",
    "messages": [{"role": "user", "content": "Hello"}],
    "stream": false
  }'`,
    },
    responses: {
      label: "Responses",
      snippet: `curl ${gatewayBaseURL}/v1/responses \\
  -H "Authorization: Bearer ${exampleToken}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "gpt-4o",
    "input": "Write a Go hello world",
    "stream": false
  }'`,
    },
    claude: {
      label: "Claude",
      snippet: `curl ${gatewayBaseURL}/anthropic/v1/messages \\
  -H "x-api-key: ${exampleToken}" \\
  -H "anthropic-version: 2023-06-01" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "claude-sonnet-4-6",
    "max_tokens": 1024,
    "stream": false,
    "messages": [{"role": "user", "content": "Hello"}]
  }'`,
    },
    gemini: {
      label: "Gemini",
      snippet: `curl "${gatewayBaseURL}/v1beta/models/gemini-2.5-pro:streamGenerateContent?alt=sse" \\
  -H "x-goog-api-key: ${exampleToken}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "contents": [{"role": "user", "parts": [{"text": "Hello"}]}]
  }'`,
    },
    embeddings: {
      label: "Embeddings",
      snippet: `curl ${gatewayBaseURL}/v1/embeddings \\
  -H "Authorization: Bearer ${exampleToken}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "text-embedding-3-small",
    "input": ["NVIDIA", "OpenAI compatibility"]
  }'`,
    },
    models: {
      label: "Models",
      snippet: `curl ${gatewayBaseURL}/v1/models \\
  -H "Authorization: Bearer ${exampleToken}"`,
    },
  };

  return (
    <div className="space-y-5">
      {keys.length === 0 && systemConfig && !systemConfig.anonymousAccess ? (
        <div className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-[13px] text-[var(--status-danger-text)]">
          当前未开启匿名访问且尚无自定义 API Key，请先创建一个 Key。
        </div>
      ) : null}

      {(message || errorMessage) && (
        <div
          className={`rounded-xl border px-4 py-3 text-[13px] ${
            errorMessage
              ? "border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]"
              : "border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]"
          }`}
        >
          {errorMessage || message}
        </div>
      )}

      {plainKeyNotice ? (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="text-xs font-medium text-[var(--status-warning-text)]">明文 Key（仅本次展示）</div>
            <div className="break-all font-mono text-[13px] text-[var(--text-primary)]">{plainKeyNotice}</div>
          </div>
          <Button size="sm" onClick={() => copyText(plainKeyNotice, "已复制 API Key")}>
            <Copy className="h-3.5 w-3.5" />
            复制 Key
          </Button>
        </div>
      ) : null}

      <section className="grid items-stretch gap-5 xl:grid-cols-[0.95fr_1.05fr]">
        <Card className="h-full">
          <CardHeader>
            <CardTitle>新建自定义 API Key</CardTitle>
            <CardDescription>下游客户端鉴权凭证，默认不限速率与配额</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col">
            <form onSubmit={handleCreate} className="flex flex-1 flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">名称</span>
                    <Input
                      value={createForm.name}
                      onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                      placeholder="例如：内部工具"
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">自定义 Key（可选）</span>
                    <Input
                      value={createForm.key}
                      onChange={(e) => setCreateForm({ ...createForm, key: e.target.value })}
                      placeholder="留空自动生成"
                    />
                  </label>
                </div>

                <LimitField
                  label="RPM"
                  unlimited={createForm.rpmUnlimited}
                  onUnlimitedChange={(checked) => setCreateForm({ ...createForm, rpmUnlimited: checked, rpm: checked ? "" : createForm.rpm })}
                  value={createForm.rpm}
                  onValueChange={(value) => setCreateForm({ ...createForm, rpm: value })}
                  placeholder="每分钟请求数，如 60"
                />

                <LimitField
                  label="TPM"
                  unlimited={createForm.tpmUnlimited}
                  onUnlimitedChange={(checked) => setCreateForm({ ...createForm, tpmUnlimited: checked, tpm: checked ? "" : createForm.tpm })}
                  value={createForm.tpm}
                  onValueChange={(value) => setCreateForm({ ...createForm, tpm: value })}
                  placeholder="每分钟 Token，如 120000"
                />

                <LimitField
                  label="总配额"
                  unlimited={createForm.quotaUnlimited}
                  onUnlimitedChange={(checked) => setCreateForm({ ...createForm, quotaUnlimited: checked, quota: checked ? "" : createForm.quota })}
                  value={createForm.quota}
                  onValueChange={(value) => setCreateForm({ ...createForm, quota: value })}
                  placeholder="总 Token 上限，如 500000"
                />
              </div>

              <div>
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? "创建中..." : "创建 API Key"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card className="h-full">
          <CardHeader>
            <CardTitle>接入示例</CardTitle>
            <CardDescription className="font-mono">{gatewayBaseURL}</CardDescription>
            <CardAction>
              <Button
                variant="outline"
                size="xs"
                onClick={() => copyText(curlExamples[activeTab].snippet, `已复制 ${curlExamples[activeTab].label} 示例`)}
              >
                <Copy className="h-3 w-3" />
                复制命令
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-3">
            <div className="flex flex-wrap gap-1 rounded-lg bg-[var(--seg-track)] p-1">
              {(Object.keys(curlExamples) as ExampleTab[]).map((tabKey) => {
                const active = activeTab === tabKey;
                return (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => setActiveTab(tabKey)}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {curlExamples[tabKey].label}
                  </button>
                );
              })}
            </div>
            <pre className="flex-1 overflow-x-auto whitespace-pre-wrap break-all rounded-lg border border-[var(--border)] bg-[var(--code-bg)] p-3.5 font-mono text-xs leading-6 text-[var(--text-primary)]">
              {curlExamples[activeTab].snippet}
            </pre>
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>API Key 列表</CardTitle>
          <CardDescription>共 {keys.length} 个</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {error ? (
            <div className="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-[13px] text-[var(--status-danger-text)]">
              读取列表失败，请稍后重试。
            </div>
          ) : null}

          {keys.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border-strong)] px-4 py-10 text-center text-sm text-[var(--text-tertiary)]">
              暂无自定义 API Key
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--bg-surface)]">
              {keys.map((key) => {
                const isEditing = editingId === key.id;
                const isBusy = busyId === key.id;
                return (
                  <div key={key.id} className="p-4 transition-colors hover:bg-[var(--bg-hover)]">
                    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-[var(--text-tertiary)]">#{String(key.id).padStart(4, "0")}</span>
                          <span className="text-[14px] font-semibold text-[var(--text-primary)]">{key.name}</span>
                          <Badge variant={key.status === "Active" ? "default" : "secondary"}>
                            {key.status === "Active" ? "启用中" : "已停用"}
                          </Badge>
                          <span className="rounded-md border border-[var(--border)] bg-[var(--bg-muted)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                            {key.maskedKey}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
                          <span>RPM {formatLimit(key.rpm, 0)}</span>
                          <span>TPM {formatLimit(key.tpm, 0)}</span>
                          <span>配额 {formatLimit(key.quota, -1)}</span>
                          <span>已用 {key.usedQuota}</span>
                          <span>更新 {new Date(key.updatedAt).toLocaleString()}</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button variant="outline" size="xs" onClick={() => revealAndCopyKey(key.id)} disabled={isBusy}>
                          复制
                        </Button>
                        <Button variant="outline" size="xs" onClick={() => rotateKey(key.id)} disabled={isBusy}>
                          轮换
                        </Button>
                        <Button variant="outline" size="xs" onClick={() => (isEditing ? cancelEdit() : startEdit(key))} disabled={isBusy}>
                          {isEditing ? "收起" : "编辑"}
                        </Button>
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => updateStatus(key.id, key.status === "Disabled" ? "Active" : "Disabled")}
                          disabled={isBusy}
                        >
                          {key.status === "Disabled" ? "启用" : "禁用"}
                        </Button>
                        <Button variant="destructive" size="xs" onClick={() => deleteKey(key.id)} disabled={isBusy}>
                          删除
                        </Button>
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="mt-3 space-y-3 rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] p-3.5">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="block space-y-1">
                            <span className="text-xs text-[var(--text-secondary)]">名称</span>
                            <Input value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} placeholder="名称" />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-xs text-[var(--text-secondary)]">自定义 Key（留空不修改）</span>
                            <Input value={editForm.key} onChange={(e) => setEditForm({ ...editForm, key: e.target.value })} placeholder="留空不修改" />
                          </label>
                        </div>

                        <div className="grid gap-2.5 lg:grid-cols-3">
                          <LimitField
                            label="RPM"
                            unlimited={editForm.rpmUnlimited}
                            onUnlimitedChange={(checked) => setEditForm({ ...editForm, rpmUnlimited: checked, rpm: checked ? "" : editForm.rpm })}
                            value={editForm.rpm}
                            onValueChange={(value) => setEditForm({ ...editForm, rpm: value })}
                            placeholder="例如 60"
                          />
                          <LimitField
                            label="TPM"
                            unlimited={editForm.tpmUnlimited}
                            onUnlimitedChange={(checked) => setEditForm({ ...editForm, tpmUnlimited: checked, tpm: checked ? "" : editForm.tpm })}
                            value={editForm.tpm}
                            onValueChange={(value) => setEditForm({ ...editForm, tpm: value })}
                            placeholder="例如 120000"
                          />
                          <LimitField
                            label="总配额"
                            unlimited={editForm.quotaUnlimited}
                            onUnlimitedChange={(checked) => setEditForm({ ...editForm, quotaUnlimited: checked, quota: checked ? "" : editForm.quota })}
                            value={editForm.quota}
                            onValueChange={(value) => setEditForm({ ...editForm, quota: value })}
                            placeholder="例如 500000"
                          />
                        </div>

                        <div className="flex items-center gap-2">
                          <Button size="sm" onClick={() => submitEdit(key.id)} disabled={isBusy}>
                            保存
                          </Button>
                          <Button variant="outline" size="sm" onClick={cancelEdit}>
                            取消
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function LimitField({
  label,
  unlimited,
  onUnlimitedChange,
  value,
  onValueChange,
  placeholder,
}: {
  label: string;
  unlimited: boolean;
  onUnlimitedChange: (checked: boolean) => void;
  value: string;
  onValueChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] font-medium text-[var(--text-primary)]">{label}</span>
        <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
          <span>{unlimited ? "不限" : "自定义"}</span>
          <Switch checked={unlimited} onCheckedChange={onUnlimitedChange} />
        </div>
      </div>
      {!unlimited ? (
        <div className="mt-2">
          <Input
            type="number"
            min="0"
            value={value}
            onChange={(e) => onValueChange(e.target.value)}
            placeholder={placeholder}
            className="h-8 text-xs"
          />
        </div>
      ) : null}
    </div>
  );
}
