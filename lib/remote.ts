// Cliente de /api/progress. "offline" = el servidor no tiene base de datos configurada.
export class NotConfiguredError extends Error {}

async function check(response: Response) {
  if (response.status === 503) throw new NotConfiguredError();
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export async function fetchRow(syncId: string) {
  const { row } = await check(
    await fetch(`/api/progress?sync=${encodeURIComponent(syncId)}`, { cache: "no-store" }),
  );
  return row;
}

export async function saveRow(row: unknown) {
  await check(
    await fetch("/api/progress", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(row),
    }),
  );
}
