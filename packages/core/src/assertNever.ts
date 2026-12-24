/** Garantit l'exhaustivité d'un `switch` sur une union discriminée. */
export function assertNever(value: never): never {
  throw new Error(`Cas non géré : ${JSON.stringify(value)}`);
}
