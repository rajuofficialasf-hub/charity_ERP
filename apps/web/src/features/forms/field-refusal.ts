/**
 * A refusal the screen has already put under the question it is about: the renderer stops there
 * and says nothing more above the form, so the person reads one message, at the field. The
 * question's key lets the renderer open the part that holds it when the person is elsewhere (on
 * the review, or on another part).
 */
export class FieldRefusal extends Error {
  override name = 'FieldRefusal';

  constructor(
    message: string,
    readonly fieldKey?: string,
  ) {
    super(message);
  }
}
