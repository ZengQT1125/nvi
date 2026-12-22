"use client";

import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { Download, RefreshCw, Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { copyToClipboard } from "@/lib/clipboard";

const fetcher = async (url: string) => {
  const res = await fetch(url);
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || "request_failed");
  }
  return data;
};

interface APIKey {
  id: number;
  name: string;
  weight: number;
  status: string;
  probeOnly: boolean;
  createdAt: string;
  updatedAt: string;
}

interface SchedulerStats {
  active: number;
  cooling: number;
  dead: number;
}

interface DashboardResponse {
  keys: APIKey[];
  stats: SchedulerStats;
}

interface KeyFormState {
  name: string;
  key: string;
  weight: string;
  probeOnly: boolean;
}

const emptyForm: KeyFormState = { name: "", key: "", weight: "1.0", probeOnly: false };

export default function APIKeysPage() {
  const { data, error, mutate } = useSWR<DashboardResponse>("/api/keys", fetcher, {
    refreshInterval: 5000,
  });
  const stats = data?.stats ?? { active: 0, cooling: 0, dead: 0 };
  const sortedKeys = useMemo(() => [...(data?.keys ?? [])].sort((a, b) => a.id - b.id), [data?.keys]);

  const [query, setQuery] = useState("");
  const filteredKeys = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sortedKeys;
    return sortedKeys.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.status.toLowerCase().includes(q) ||
        String(item.id).includes(q),
    );
  }, [sortedKeys, query]);

  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const totalPages = Math.max(1, Math.ceil(filteredKeys.length / pageSize));
  const safePageIndex = Math.min(pageIndex, totalPages - 1);
  const paginatedKeys = useMemo(() => {
    const start = safePageIndex * pageSize;
    return filteredKeys.slice(start, start + pageSize);
  }, [filteredKeys, safePageIndex, pageSize]);

  const [createForm, setCreateForm] = useState<KeyFormState>(emptyForm);
  const [editingKeyId, setEditingKeyId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<KeyFormState>(emptyForm);
  const [bulkPayload, setBulkPayload] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isReloading, setIsReloading] = useState(false);
  const [busyKeyId, setBusyKeyId] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [importSummary, setImportSummary] = useState<string[]>([]);

  useEffect(() => {
    if (!message && !errorMessage) return;
    const timer = window.setTimeout(() => {
      setMessage(null);
      setErrorMessage(null);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [message, errorMessage]);

  const resetMessages = () => {
    setMessage(null);
    setErrorMessage(null);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!createForm.name.trim() || !createForm.key.trim()) {
      setErrorMessage("名称和 Key 不能为空。");
      return;
    }
    if (Number(createForm.weight) <= 0) {
      setErrorMessage("权重必须大于 0。");
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: createForm.name.trim(),
          key: createForm.key.trim(),
          weight: Number(createForm.weight),
          probeOnly: createForm.probeOnly,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMessage(payload?.error || "新增失败。");
        return;
      }
      setCreateForm(emptyForm);
      setMessage(payload?.message || "已添加上游 Key。");
      await mutate();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBulkImport = async () => {
    resetMessages();
    setImportSummary([]);
    if (!bulkPayload.trim()) {
      setErrorMessage("请先粘贴要导入的 Key。");
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/keys/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload: bulkPayload, defaultWeight: 1 }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMessage(payload?.error || "批量导入失败。");
        return;
      }
      const result = payload?.result;
      setMessage(payload?.message || "批量导入完成。");
      setImportSummary([
        `新增 ${result?.addedCount ?? 0} 个`,
        `跳过 ${result?.skippedCount ?? 0} 个`,
        ...((result?.skipped as string[] | undefined) ?? []).slice(0, 8),
      ]);
      setBulkPayload("");
      await mutate();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReload = async () => {
    resetMessages();
    setIsReloading(true);
    try {
      const res = await fetch("/api/reload", { method: "POST" });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMessage(payload?.error || "热重载失败。");
        return;
      }
      setMessage(payload?.message || "调度器已重新加载。");
      await mutate();
    } finally {
      setIsReloading(false);
    }
  };

  const startEdit = (key: APIKey) => {
    resetMessages();
    setEditingKeyId(key.id);
    setEditForm({ name: key.name, key: "", weight: key.weight.toString(), probeOnly: key.probeOnly });
  };

  const cancelEdit = () => {
    setEditingKeyId(null);
    setEditForm(emptyForm);
  };

  const submitEdit = async (id: number) => {
    resetMessages();
    if (!editForm.name.trim()) {
      setErrorMessage("名称不能为空。");
      return;
    }
    if (Number(editForm.weight) <= 0) {
      setErrorMessage("权重必须大于 0。");
      return;
    }
    setBusyKeyId(id);
    try {
      const res = await fetch(`/api/keys/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editForm.name.trim(),
          key: editForm.key.trim(),
          weight: Number(editForm.weight),
          probeOnly: editForm.probeOnly,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMessage(payload?.error || "保存失败。");
        return;
      }
      setMessage(payload?.message || "已保存修改。");
      cancelEdit();
      await mutate();
    } finally {
      setBusyKeyId(null);
    }
  };

  const updateStatus = async (id: number, status: "Active" | "Disabled") => {
    resetMessages();
    setBusyKeyId(id);
    try {
      const res = await fetch(`/api/keys/${id}/status`, {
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
      setBusyKeyId(null);
    }
  };

  const toggleProbeOnly = async (key: APIKey) => {
    resetMessages();
    setBusyKeyId(key.id);
    try {
      const res = await fetch(`/api/keys/${key.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ probeOnly: !key.probeOnly }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMessage(payload?.error || "更新失败。");
        return;
      }
      setMessage(payload?.message || (!key.probeOnly ? "已设为健康检查专用。" : "已取消健康检查专用。"));
      await mutate();
    } finally {
      setBusyKeyId(null);
    }
  };

  const copyKey = async (id: number) => {
    resetMessages();
    setBusyKeyId(id);
    try {
      const res = await fetch(`/api/keys/${id}/plaintext`, { cache: "no-store" });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMessage(payload?.error || "读取 Key 明文失败。");
        return;
      }
      const plain = payload?.plainKey || payload?.plaintext || "";
      if (!plain) {
        setErrorMessage("未获取到 Key 明文。");
        return;
      }
      const ok = await copyToClipboard(plain);
      if (!ok) {
        setErrorMessage("复制失败，请手动复制。");
        return;
      }
      setMessage(`已复制 ${payload?.name || ""} 的 Key。`);
    } catch {
      setErrorMessage("复制失败，请重试。");
    } finally {
      setBusyKeyId(null);
    }
  };

  const exportKeys = async () => {
    resetMessages();
    try {
      const res = await fetch("/api/keys/export", { cache: "no-store" });
      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        setErrorMessage(payload?.error || "导出失败。");
        return;
      }
      const text = await res.text();
      const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "api_keys_export.txt";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setMessage("已导出全部上游 Key。");
    } catch {
      setErrorMessage("导出失败，请重试。");
    }
  };

  const probeKey = async (id: number) => {
    resetMessages();
    setBusyKeyId(id);
    try {
      const res = await fetch(`/api/keys/${id}/probe`, { method: "POST" });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMessage(payload?.error || "探测失败。");
        return;
      }
      setMessage(payload?.message || "探测完成。");
      await mutate();
    } finally {
      setBusyKeyId(null);
    }
  };

  const deleteKey = async (id: number) => {
    resetMessages();
    if (!window.confirm(`确定要删除上游 Key #${id.toString().padStart(4, "0")} 吗？`)) return;
    setBusyKeyId(id);
    try {
      const res = await fetch(`/api/keys/${id}`, { method: "DELETE" });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMessage(payload?.error || "删除失败。");
        return;
      }
      setMessage(payload?.message || "已删除上游 Key。");
      if (editingKeyId === id) cancelEdit();
      await mutate();
    } finally {
      setBusyKeyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant="default">可用 {stats.active}</Badge>
          <Badge variant={stats.cooling > 0 ? "warning" : "secondary"}>冷却 {stats.cooling}</Badge>
          <Badge variant={stats.dead > 0 ? "destructive" : "secondary"}>隔离/禁用 {stats.dead}</Badge>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={exportKeys} disabled={isSubmitting}>
            <Download className="h-3.5 w-3.5" />
            导出全部
          </Button>
          <Button size="sm" onClick={handleReload} disabled={isReloading}>
            <RefreshCw className={isReloading ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
            {isReloading ? "重载中..." : "热重载调度器"}
          </Button>
        </div>
      </div>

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

      <section className="grid items-stretch gap-5 xl:grid-cols-[0.9fr_1.1fr]">
        <Card className="h-full">
          <CardHeader>
            <CardTitle>新增 Key</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col">
            <form onSubmit={handleCreate} className="flex flex-1 flex-col justify-between gap-3.5">
              <div className="space-y-3">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">名称</span>
                  <Input
                    value={createForm.name}
                    onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                    placeholder="NVIDIA-01"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">API Key</span>
                  <Input
                    type="password"
                    value={createForm.key}
                    onChange={(e) => setCreateForm({ ...createForm, key: e.target.value })}
                    placeholder="nvapi-..."
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">权重</span>
                  <Input
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={createForm.weight}
                    onChange={(e) => setCreateForm({ ...createForm, weight: e.target.value })}
                    placeholder="1.0"
                  />
                </label>
                <label className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5">
                  <div>
                    <div className="text-[13px] font-medium text-[var(--text-primary)]">健康专用</div>
                    <div className="text-xs text-[var(--text-tertiary)]">不参与业务流量调度</div>
                  </div>
                  <Switch checked={createForm.probeOnly} onCheckedChange={(value) => setCreateForm({ ...createForm, probeOnly: value })} />
                </label>
              </div>
              <div>
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? "提交中..." : "添加 Key"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card className="h-full">
          <CardHeader>
            <CardTitle>批量导入</CardTitle>
            <CardDescription>每行一个，支持纯 Key、`name,key,weight` 或 `name|key|weight`</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-between gap-3.5">
            <div className="space-y-3">
              <Textarea
                value={bulkPayload}
                onChange={(e) => setBulkPayload(e.target.value)}
                className="h-44 font-mono text-xs"
                placeholder={"NVIDIA-01,nvapi-************,1.0\nNVIDIA-02,nvapi-************,0.8"}
              />
              {importSummary.length > 0 ? (
                <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
                  {importSummary.map((item) => (
                    <div key={item}>{item}</div>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <Button onClick={handleBulkImport} disabled={isSubmitting}>
                {isSubmitting ? "导入中..." : "开始导入"}
              </Button>
              <Button variant="outline" onClick={() => setBulkPayload("")}>
                清空
              </Button>
            </div>
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Key 列表</CardTitle>
            <CardDescription>
              共 {filteredKeys.length} 个{query.trim() ? `（筛选自 ${sortedKeys.length} 个）` : ""} · 第 {safePageIndex + 1} / {totalPages} 页
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-48">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--text-tertiary)]" />
              <Input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPageIndex(0);
                }}
                placeholder="筛选名称 / 状态"
                className="h-8 pl-8 text-xs"
              />
            </div>
            <Select
              value={pageSize.toString()}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPageIndex(0);
              }}
              className="h-8 w-auto px-2.5 text-xs"
            >
              {[10, 20, 50, 100].map((size) => (
                <option key={size} value={size}>
                  每页 {size}
                </option>
              ))}
            </Select>
            <Button variant="outline" size="sm" disabled={safePageIndex <= 0} onClick={() => setPageIndex(Math.max(0, safePageIndex - 1))}>
              上一页
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={safePageIndex >= totalPages - 1}
              onClick={() => setPageIndex(Math.min(totalPages - 1, safePageIndex + 1))}
            >
              下一页
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          {error ? (
            <div className="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-[13px] text-[var(--status-danger-text)]">
              读取 Key 列表失败，请稍后重试。
            </div>
          ) : null}

          {filteredKeys.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border-strong)] px-4 py-10 text-center text-sm text-[var(--text-tertiary)]">
              {sortedKeys.length === 0 ? "暂无上游 Key" : "无匹配项"}
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--bg-surface)]">
              {paginatedKeys.map((key) => {
                const isEditing = editingKeyId === key.id;
                const isBusy = busyKeyId === key.id;
                return (
                  <div key={key.id} className="p-4 transition-colors hover:bg-[var(--bg-hover)]">
                    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-[var(--text-tertiary)]">#{String(key.id).padStart(4, "0")}</span>
                          <span className="text-[14px] font-semibold text-[var(--text-primary)]">{key.name}</span>
                          <Badge variant={statusVariant(key.status)}>{renderStatus(key.status)}</Badge>
                          {key.probeOnly ? <Badge variant="accent">健康专用</Badge> : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
                          <span>权重 {key.weight.toFixed(1)}</span>
                          <span>创建 {formatDate(key.createdAt)}</span>
                          <span>更新 {formatDate(key.updatedAt)}</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button variant="outline" size="xs" onClick={() => copyKey(key.id)} disabled={isBusy}>
                          复制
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
                        <Button variant="outline" size="xs" onClick={() => toggleProbeOnly(key)} disabled={isBusy}>
                          {key.probeOnly ? "取消健康专用" : "健康专用"}
                        </Button>
                        <Button variant="outline" size="xs" onClick={() => probeKey(key.id)} disabled={isBusy}>
                          探测
                        </Button>
                        <Button variant="destructive" size="xs" onClick={() => deleteKey(key.id)} disabled={isBusy}>
                          删除
                        </Button>
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="mt-3 grid gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] p-3 md:grid-cols-5">
                        <Input
                          value={editForm.name}
                          onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                          placeholder="名称"
                        />
                        <Input
                          type="password"
                          value={editForm.key}
                          onChange={(e) => setEditForm({ ...editForm, key: e.target.value })}
                          placeholder="留空不修改 Key"
                        />
                        <Input
                          type="number"
                          min="0.1"
                          step="0.1"
                          value={editForm.weight}
                          onChange={(e) => setEditForm({ ...editForm, weight: e.target.value })}
                          placeholder="权重"
                        />
                        <label className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-secondary)]">
                          <span>健康专用</span>
                          <Switch checked={editForm.probeOnly} onCheckedChange={(value) => setEditForm({ ...editForm, probeOnly: value })} />
                        </label>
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

function statusVariant(status: string): "default" | "warning" | "destructive" | "secondary" {
  switch (status) {
    case "Active":
      return "default";
    case "Cooling":
      return "warning";
    case "Dead":
      return "destructive";
    default:
      return "secondary";
  }
}

function renderStatus(status: string) {
  switch (status) {
    case "Active":
      return "可用";
    case "Cooling":
      return "冷却中";
    case "Dead":
      return "已隔离";
    case "Disabled":
      return "已禁用";
    default:
      return status;
  }
}

function formatDate(value: string) {
  return new Date(value).toLocaleString();
}
