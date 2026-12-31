// Essai du rendu (phase 5) : exporte trois meubles en GLB depuis le serveur de développement, avec
// le rendu du moteur et la caméra utilisée. Usage : node export.cjs <dossier de sortie>
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');
const out = process.argv[2];
// Racine du dépôt, telle que le serveur de développement la sert par /@fs/.
const ROOT = encodeURI(path.resolve(__dirname, '../../..').replace(/\\/g, '/'));
const jobs = [['bibliotheque', { l: 180, h: 210 }, 'noyer-noir'], ['table', { l: 200 }, 'noyer'], ['buffet', { l: 160 }, 'noyer']];
(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  page.on('console', (m) => m.type() === 'error' && console.log('ERR', m.text().slice(0, 200)));
  await page.goto('http://localhost:5173/');
  await page.waitForTimeout(2500);
  for (const [id, patch, finishId] of jobs) {
    const r = await page.evaluate(async ([id, patch, finishId, root]) => {
      const models = await import('/src/features/configurator/models.ts');
      const { exportModel } = await import('/src/features/ar/exportModel.ts');
      const { renderDocumentCanvas } = await import('/src/three/thumbnails.ts');
      const { ensureMaterialTextures } = await import('/src/three/materials/createMaterial.ts');
      const { computeExactBounds } = await import(`/@fs/${root}/packages/core/src/csg/exactBounds.ts`);
      const model = models.findModel(id);
      const values = models.normalizeValues(model, { ...models.defaultValues(model), ...patch });
      const finish = model.finishes.find((f) => f.id === finishId) ?? model.finishes[0];
      const doc = model.build(values, finish.materials);
      await ensureMaterialTextures(doc);
      const bounds = computeExactBounds(doc);
      const W = 1600, H = 1200, az = 32, el = 16, margin = 1.06, fov = 30;
      const canvas = renderDocumentCanvas(doc, { width: W, height: H, azimuth: az, elevation: el });
      const png = canvas.toDataURL('image/png').split(',')[1];
      const b64 = async (blob) => { const bytes = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
      const glb = await b64(await exportModel(doc, 'glb'));
      const { width, depth, height } = bounds.size; const radius = Math.hypot(width, depth, height) / 2;
      const vf = (fov * Math.PI) / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * (W / H));
      const distance = (radius * margin) / Math.sin(Math.min(vf, hf) / 2);
      const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180; const [cx, cy, cz] = bounds.center;
      const position = [cx + distance * Math.sin(a) * Math.cos(e), cy + distance * Math.sin(e), cz + distance * Math.cos(a) * Math.cos(e)];
      return { png, glb, meta: { id, values, finish: finish.id, size: bounds.size, min: bounds.min, max: bounds.max, camera: { position, target: bounds.center, fovDeg: fov, width: W, height: H } } };
    }, [id, patch, finishId, ROOT]);
    fs.writeFileSync(`${out}/${id}.glb`, Buffer.from(r.glb, 'base64'));
    fs.writeFileSync(`${out}/${id}-moteur.png`, Buffer.from(r.png, 'base64'));
    fs.writeFileSync(`${out}/${id}.json`, JSON.stringify(r.meta, null, 1));
    console.log(id, JSON.stringify(r.meta.size), fs.statSync(`${out}/${id}.glb`).size);
  }
  await browser.close();
})().catch((e) => { console.error('FAILED', e.message.slice(0, 800)); process.exit(1); });
