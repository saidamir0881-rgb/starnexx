export const config = {
  port: Number(process.env.PORT || 4000),
  appName: process.env.NEXT_PUBLIC_APP_NAME || 'STARNEX',
  pricePerStar: 200,
  minStars: 1,
  maxStars: 10_000,
  paymentMode: process.env.PAYMENT_MODE || 'mock',
  starsProvider: process.env.STARS_PROVIDER || 'mock',
  paystarsEnabled: process.env.PAYSTARS_ENABLED === 'true',
  walletEnabled: process.env.WALLET_ENABLED === 'true',
};
