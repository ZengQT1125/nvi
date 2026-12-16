import { NextRequest, NextResponse } from "next/server";

import { adminFetch } from '@/lib/admin-auth';
const backend = process.env.API_BASE_URL || "http://localhost:18080";

async function forwardJson(res: Response, fallbackMessage: string) {
  const text = await res.text();
  if (!text) {
    return NextResponse.json({ success: res.ok }, { status: res.status });
  }

  try {
    return NextResponse.json(JSON.parse(text), { status: res.status });
  } catch {
    return NextResponse.json({ error: fallbackMessage, detail: text }, { status: res.status });
  }
}

export async function GET(request: NextRequest) {
  try {
    const days = request.nextUrl.searchParams.get("days");
    const query = days ? `?days=${encodeURIComponent(days)}` : "";
    const res = await adminFetch(`${backend}/admin/usage/stats${query}`, { cache: "no-store" });
    return forwardJson(res, "读取用量统计失败。");
  } catch {
    return NextResponse.json({ error: "读取用量统计失败。" }, { status: 500 });
  }
}
