/** Something wrong with the request itself, said so that a person understands it. */
export class BadRequest extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}
