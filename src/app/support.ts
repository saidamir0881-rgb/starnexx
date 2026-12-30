/** The Telegram account that answers customers. Changing it here changes it in the shop and in the bot. */
export const supportName = 'Saidagzamov_7';
/** With an order, the message field already holds its number. */
export const supportUrl = (orderId?: string) => `https://t.me/${supportName}${orderId ? `?text=${encodeURIComponent(`Salom! Buyurtma ${orderId.slice(0, 8)} bo‘yicha yordam kerak.`)}` : ''}`;

/** Premium that the admin sells by hand: the message field already says what is wanted. */
export const premiumUrl = `https://t.me/${supportName}?text=${encodeURIComponent('Salom! Telegram Premium olmoqchiman. Narxi qancha?')}`;

/** What customers read while the shop is closed and the admin wrote nothing else. */
export const closedNote = 'Do‘kon vaqtincha yopiq. Tez orada ochiladi.';
