import { PMREMGenerator, type Texture, type WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const environments = new WeakMap<WebGLRenderer, Texture>();

/**
 * Environnement d'éclairage studio 100 % procédural (aucun HDRI à télécharger) :
 * une « pièce » de panneaux lumineux pré-filtrée en PMREM, une fois par renderer.
 */
export function getStudioEnvironment(renderer: WebGLRenderer): Texture {
  let texture = environments.get(renderer);
  if (!texture) {
    const generator = new PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    texture = generator.fromScene(room, 0.035).texture;
    room.dispose();
    generator.dispose();
    environments.set(renderer, texture);
  }
  return texture;
}
