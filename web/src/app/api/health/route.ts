import { NextResponse } from "next/server";
import { query } from "@/lib/db/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  try {
    await query<{ ok: number }>("select 1 as ok");
    return NextResponse.json({ ok: true, db: "up" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "database unavailable";
    return NextResponse.json(
      { ok: false, db: "down", error: message },
      { status: 503 },
    );
  }
}
