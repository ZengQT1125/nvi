"use client";

import { cn } from "@/lib/utils";

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const normalized = status.toLowerCase();
  const styles =
    normalized === "healthy" || normalized === "active"
      ? "border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]"
      : normalized === "degraded" || normalized === "cooling"
        ? "border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]"
        : normalized === "critical" || normalized === "dead" || normalized === "failed"
          ? "border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]"
          : "border-[var(--status-accent-border)] bg-[var(--status-accent-bg)] text-[var(--status-accent-text)]";
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium backdrop-blur-md", styles, className)}>
      {status}
    </span>
  );
}

export function MetricCard({
  label,
  value,
  delta,
  tone = "neutral",
}: {
  label: string;
  value: string;
  delta?: string;
  tone?: "neutral" | "accent" | "success" | "warning" | "danger";
}) {
  const valueTone = {
    neutral: "text-[var(--text-primary)]",
    accent: "text-[var(--primary)]",
    success: "text-[var(--status-success-text)]",
    warning: "text-[var(--status-warning-text)]",
    danger: "text-[var(--status-danger-text)]",
  }[tone];

  return (
    <div className="ios-glass flex flex-col justify-between rounded-[22px] px-5 py-4 transition-transform duration-200 hover:-translate-y-0.5">
      <div className="text-xs font-medium text-[var(--text-secondary)]">{label}</div>
      <div className={cn("mt-2.5 text-[26px] leading-none font-semibold tracking-tight tabular-nums", valueTone)}>{value}</div>
      {delta ? <div className="mt-2 text-xs text-[var(--text-tertiary)] tabular-nums">{delta}</div> : null}
    </div>
  );
}

export function HorizontalBarChart({
  data,
  emptyLabel = "暂无数据",
}: {
  data: { label: string; value: number; meta?: string }[];
  barColor?: string;
  emptyLabel?: string;
}) {
  const max = Math.max(...data.map((item) => item.value), 0);
  if (data.length === 0) {
    return (
      <div className="ios-glass-soft rounded-[18px] px-4 py-8 text-center text-sm text-[var(--text-tertiary)]">
        {emptyLabel}
      </div>
    );
  }
  return (
    <div className="space-y-3.5">
      {data.map((item, index) => {
        const width = max > 0 ? Math.max((item.value / max) * 100, 4) : 0;
        return (
          <div key={`${item.label}-${index}`} className="space-y-1.5">
            <div className="flex items-center justify-between gap-3 text-[13px]">
              <div className="truncate font-medium text-[var(--text-primary)]">{item.label}</div>
              <div className="flex shrink-0 items-center gap-2.5">
                {item.meta ? <span className="text-xs text-[var(--text-tertiary)]">{item.meta}</span> : null}
                <span className="font-mono text-xs font-medium text-[var(--text-secondary)] tabular-nums">{item.value}</span>
              </div>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-[var(--seg-track)]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#007aff] to-[#38bdf8] transition-all duration-300"
                style={{ width: `${width}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function SparkAreaChart({
  data,
  stroke = "var(--primary)",
  valueFormatter = (value: number) => `${value}`,
}: {
  data: { label: string; value: number }[];
  stroke?: string;
  fill?: string;
  valueFormatter?: (value: number) => string;
}) {
  if (data.length === 0) {
    return (
      <div className="ios-glass-soft rounded-[18px] px-4 py-10 text-center text-sm text-[var(--text-tertiary)]">
        暂无趋势数据
      </div>
    );
  }

  const width = 640;
  const height = 190;
  const padding = { top: 14, right: 12, bottom: 26, left: 46 };
  const plotW = width - padding.left - padding.right;
  const plotH = height - padding.top - padding.bottom;
  const values = data.map((item) => item.value);
  const max = Math.max(...values, 1);
  const stepX = data.length > 1 ? plotW / (data.length - 1) : 0;

  const points = data.map((item, index) => {
    const x = padding.left + index * stepX;
    const y = padding.top + plotH - (item.value / max) * plotH;
    return { ...item, x, y };
  });

  const linePath = points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
  const areaPath = `${linePath} L ${(points.at(-1)?.x ?? padding.left).toFixed(1)},${padding.top + plotH} L ${(points[0]?.x ?? padding.left).toFixed(1)},${padding.top + plotH} Z`;
  const ticks = [0, 0.5, 1];
  const labelEvery = Math.max(1, Math.ceil(points.length / 6));

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-48 w-full">
      <defs>
        <linearGradient id="spark-area-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.01" />
        </linearGradient>
      </defs>

      {ticks.map((ratio) => {
        const y = padding.top + plotH - ratio * plotH;
        return (
          <g key={ratio}>
            <line x1={padding.left} x2={width - padding.right} y1={y} y2={y} stroke="var(--chart-grid)" strokeWidth="1" />
            <text x={padding.left - 8} y={y + 4} textAnchor="end" fontSize="11" fill="var(--chart-label)">
              {valueFormatter(max * ratio)}
            </text>
          </g>
        );
      })}

      <path d={areaPath} fill="url(#spark-area-fill)" />
      <path d={linePath} fill="none" stroke={stroke} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

      {points.map((point, index) => (
        <circle key={`${point.label}-${index}`} cx={point.x} cy={point.y} r={points.length > 36 ? 2 : 3.2} fill={stroke}>
          <title>{`${point.label}: ${valueFormatter(point.value)}`}</title>
        </circle>
      ))}

      {points.map((point, index) => {
        if (index % labelEvery !== 0 && index !== points.length - 1) return null;
        return (
          <text
            key={`x-${point.label}-${index}`}
            x={point.x}
            y={height - 6}
            textAnchor={index === 0 ? "start" : index === points.length - 1 ? "end" : "middle"}
            fontSize="10.5"
            fill="var(--chart-label)"
          >
            {point.label}
          </text>
        );
      })}
    </svg>
  );
}
