/**
 * Globales présentes à l'identique dans les navigateurs, Node et les Workers.
 * Déclarées ici pour que le core se compile sans la bibliothèque DOM : il ne peut donc
 * pas utiliser `document` ou `window` par inadvertance.
 */
declare const crypto: {
  randomUUID(): `${string}-${string}-${string}-${string}-${string}`;
  getRandomValues<T extends Uint8Array | Uint16Array | Uint32Array>(array: T): T;
};
declare function btoa(data: string): string;
declare function atob(data: string): string;
