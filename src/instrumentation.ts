export async function register() {
  // This exact form lets Next.js leave the Node-only code out of the Edge bundle.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // The default gives a distant server only a fraction of a second to answer before the connection is given up.
    (await import('node:net')).setDefaultAutoSelectFamilyAttemptTimeout(2500);
    const { registerWebhookOnStart } = await import('./lib/server/startup');
    await registerWebhookOnStart();
    // Picks up deliveries that a restart interrupted.
    const { runDeliveries, watchFragment } = await import('./lib/server/delivery');
    runDeliveries();
    watchFragment();
    (await import('./lib/server/report')).watchReports();
    const { watchWaiting, watchRentals, watchUnpaid, watchProfit, watchGiftTimes } = await import('./lib/server/watch');
    watchWaiting(0);
    watchRentals(0);
    watchGiftTimes(0);
    watchUnpaid(0);
    watchProfit();
    (await import('./lib/server/gift-list')).watchGifts();
    const [{ warmRents }, { getShopConfig }] = await Promise.all([import('./lib/server/rent'), import('./lib/server/store')]);
    void getShopConfig().then(warmRents).catch(error => console.error('Could not read the rentals:', error instanceof Error ? error.message : error));
    (await import('./lib/server/growth')).runBroadcasts(); // Goes on with a message that a restart interrupted.
  }
}
