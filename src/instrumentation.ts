export async function register() {
  // This exact form lets Next.js leave the Node-only code out of the Edge bundle.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { registerWebhookOnStart } = await import('./lib/server/startup');
    await registerWebhookOnStart();
    // Picks up deliveries that a restart interrupted.
    const { runDeliveries, watchFragment } = await import('./lib/server/delivery');
    runDeliveries();
    watchFragment();
  }
}
