import { neon } from "@neondatabase/serverless";
import { NextResponse } from "next/server";
import { isValidSyncId } from "@/lib/sync-id";
import { TOTAL_EPISODES } from "@/lib/seasons";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1_000_000;
const NO_STORE = { "Cache-Control": "no-store" };

// La cadena de conexión sólo existe en el servidor: el navegador nunca la ve,
// y sólo se puede leer o escribir la fila cuyo sync_id se conoce.
function getSql() {
  const url = process.env.DATABASE_URL;
  return url ? neon(url) : null;
}

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

export async function GET(request: Request) {
  const sql = getSql();
  if (!sql) return fail(503, "not_configured");
  const syncId = new URL(request.url).searchParams.get("sync") ?? "";
  if (!isValidSyncId(syncId)) return fail(400, "invalid_sync_id");
  try {
    const rows = await sql`select * from hxh_progress where sync_id = ${syncId}`;
    return NextResponse.json({ row: rows[0] ?? null }, { headers: NO_STORE });
  } catch (error) {
    console.error("GET /api/progress", error);
    return fail(500, "database_error");
  }
}

export async function PUT(request: Request) {
  const sql = getSql();
  if (!sql) return fail(503, "not_configured");

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return fail(413, "too_large");
  let body: Record<string, unknown> | null;
  try {
    body = JSON.parse(text);
  } catch {
    return fail(400, "invalid_json");
  }

  const syncId = body?.sync_id;
  const episode = body?.current_episode;
  const pace = body?.target_pace;
  const updatedAt = body?.updated_at;
  if (
    typeof syncId !== "string" || !isValidSyncId(syncId) ||
    typeof episode !== "number" || !Number.isInteger(episode) || episode < 0 || episode > TOTAL_EPISODES ||
    typeof pace !== "number" || !(pace > 0) ||
    typeof updatedAt !== "string" || Number.isNaN(Date.parse(updatedAt)) ||
    !Array.isArray(body?.history) || !Array.isArray(body?.rewatches)
  ) {
    return fail(400, "invalid_progress");
  }

  try {
    // Un dispositivo con datos antiguos nunca pisa un progreso más reciente.
    await sql`
      insert into hxh_progress (sync_id, current_episode, target_pace, history, rewatches, updated_at)
      values (${syncId}, ${episode}, ${pace}, ${JSON.stringify(body.history)}::jsonb,
              ${JSON.stringify(body.rewatches)}::jsonb, ${updatedAt})
      on conflict (sync_id) do update set
        current_episode = excluded.current_episode,
        target_pace = excluded.target_pace,
        history = excluded.history,
        rewatches = excluded.rewatches,
        updated_at = excluded.updated_at
      where excluded.updated_at >= hxh_progress.updated_at`;
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    console.error("PUT /api/progress", error);
    return fail(500, "database_error");
  }
}
