/** Why Stars could not be sent, in words for the admin. Thrown only while no money has moved. */
export class DeliveryError extends Error {
  constructor(message: string, readonly retry = false, /** Seconds before another try makes sense. */ readonly after = 0) { super(message); }
}
