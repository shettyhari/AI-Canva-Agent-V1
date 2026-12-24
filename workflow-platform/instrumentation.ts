// Runs once when the server starts: turn on schedules of active workflows.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reloadSchedules } = await import("./lib/engine/scheduler");
  try {
    reloadSchedules();
  } catch (e) {
    console.error("[schedule] failed to start", e);
  }
}
