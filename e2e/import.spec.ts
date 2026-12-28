import { expect, test, type Page } from '@playwright/test';

/**
 * Import d'un fichier CAO, côté atelier (EF-20 à EF-24), avec le convertisseur SIMULÉ de l'API
 * (`JOBS_MODE=mock`) : le parcours, les refus et les écrans, pas la conversion elle-même, qui a
 * ses propres tests (`npm run worker:cad:test`).
 */
const MAILBOX = 'http://127.0.0.1:54324';
const API = 'http://127.0.0.1:8787';
const run = Date.now().toString(36);

async function shot(page: Page, name: string): Promise<void> {
  const folder = process.env.E2E_SHOTS;
  if (!folder) return;
  const phone = page.viewportSize();
  await page.waitForTimeout(1800);
  await page.screenshot({ path: `${folder}/${name}-telephone.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${folder}/${name}-ordinateur.png`, fullPage: true });
  if (phone) await page.setViewportSize(phone);
}

async function readCode(page: Page, email: string): Promise<string> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const list = await page.request.get(`${MAILBOX}/api/v1/search`, { params: { query: `to:"${email}"` } });
    const [latest] = ((await list.json()) as { messages: Array<{ ID: string }> }).messages;
    if (latest) {
      const message = (await (await page.request.get(`${MAILBOX}/api/v1/message/${latest.ID}`)).json()) as { Text: string; HTML: string };
      const code = /\b\d{6}\b/.exec(message.Text || message.HTML)?.[0];
      if (code) return code;
    }
    await page.waitForTimeout(250);
  }
  throw new Error(`Aucun code reçu pour ${email}`);
}

async function signUpWorkshop(page: Page, email: string, workshop: string): Promise<void> {
  await page.goto('/#/connexion');
  await page.getByRole('textbox', { name: /adresse e-mail/i }).fill(email);
  await page.getByRole('button', { name: 'Recevoir mon code' }).click();
  await expect(page.getByRole('heading', { name: /Saisissez/ })).toBeVisible();
  await page.getByRole('textbox', { name: 'Code à 6 chiffres' }).fill(await readCode(page, email));
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByRole('heading', { name: /Créez/ })).toBeVisible();
  await page.getByLabel('Nom de l’atelier').fill(workshop);
  await expect(page.getByLabel('Adresse de votre espace')).not.toHaveValue('');
  await page.getByRole('button', { name: 'Créer mon atelier' }).click();
  await expect(page.getByRole('heading', { name: /Mes créations/ })).toBeVisible();
}

async function createProject(page: Page, title: string): Promise<string> {
  return page.evaluate(
    async ({ api, projectTitle }) => {
      const key = Object.keys(localStorage).find((entry) => entry.startsWith('sb-') && entry.endsWith('-auth-token'));
      const token = (JSON.parse(localStorage.getItem(key ?? '') ?? '{}') as { access_token?: string }).access_token;
      const response = await fetch(`${api}/v1/projects`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ title: projectTitle, clientName: 'Sonia Mansour', space: { width: 2.16, depth: 0.6, height: 2.42 } }),
      });
      if (response.status !== 201) throw new Error(`projet refusé : ${response.status}`);
      return ((await response.json()) as { id: string }).id;
    },
    { api: API, projectTitle: title },
  );
}

/** Fichier factice : le convertisseur simulé ne lit pas son contenu, seulement son nom et son format. */
const file = (name: string): { name: string; mimeType: string; buffer: Buffer } => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from('ISO-10303-21; fichier fictif pour les parcours\n'.repeat(4)) });

test('un artisan importe un fichier, confirme ses cotes, lit le rapport et l’ajoute à un projet (EF-20 à EF-24)', async ({ page }) => {
  await signUpWorkshop(page, `p3-artisan-${run}@spacefit.test`, `Menuiserie Import ${run}`);
  const projectId = await createProject(page, 'Buffet de la salle à manger');

  await page.getByRole('link', { name: 'Importer un fichier' }).click();
  await expect(page.getByRole('heading', { name: /Importer un fichier/ })).toBeVisible();
  await expect(page.getByText('Aucun fichier importé pour l’instant.')).toBeVisible();

  // Un DWG est refusé avant tout envoi, avec le conseil d'exporter (EF-20).
  await page.locator('input[type=file]').setInputFiles(file('plan-cuisine.dwg'));
  await expect(page.getByRole('alert').filter({ hasText: 'DWG' })).toContainText(/STEP.*DXF/);
  await expect(page.getByText('Aucun fichier importé pour l’instant.')).toBeVisible();

  // Le FBX attend le convertisseur en ligne : refusé lui aussi, avec son conseil.
  await page.locator('input[type=file]').setInputFiles(file('canape.fbx'));
  await expect(page.getByRole('alert').filter({ hasText: 'FBX' })).toContainText(/STEP.*GLB/);

  // Envoi par lien signé, puis analyse : rien n'est converti avant la confirmation (EF-21).
  await page.locator('input[type=file]').setInputFiles(file('buffet-4-portes.step'));
  await expect(page.getByRole('heading', { name: /Vérifions les cotes/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Votre meuble mesure bien ?' })).toBeVisible();
  for (const value of ['160', '45', '80']) await expect(page.getByText(value, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'mm', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('combobox', { name: 'Type de meuble' })).toHaveValue('buffet');
  await expect(page.getByText(/Taille plausible pour un buffet/)).toBeVisible();

  // Mauvaise unité : l'alerte s'affiche, les cotes suivent ; une cote connue retrouve l'unité.
  await page.getByRole('button', { name: 'cm', exact: true }).click();
  await expect(page.getByText(/la taille n’est pas celle d’un meuble/)).toBeVisible();
  await page.getByLabel(/Saisissez la largeur réelle/).fill('160');
  await expect(page.getByText('Unité retrouvée : le millimètre.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'mm', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('radio', { name: /Ce côté/ })).toHaveAttribute('aria-checked', 'true');
  await shot(page, '2-cotes-et-face-avant');

  await page.getByRole('button', { name: 'Confirmer et convertir' }).click();
  await expect(page.getByRole('heading', { name: /Rapport de fidélité/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Conforme')).toBeVisible();
  await expect(page.getByText('0,13', { exact: true })).toBeVisible();
  await expect(page.getByText('Tolérance 0,50 mm')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Original conservé intact' })).toBeVisible();
  await expect(page.getByRole('rowheader', { name: 'Largeur' })).toBeVisible();

  // Matière par pièce : choisie par l'artisan, jamais « d'origine » (EF-23).
  await expect(page.getByText(/gris neutre, à choisir/)).toBeVisible();
  await page.getByRole('button', { name: 'Matière pour Bloc' }).click();
  await page.getByRole('radio', { name: 'Noyer' }).click();
  await expect(page.getByText('Choisie', { exact: true })).toBeVisible();
  await expect(page.getByText(/1 pièce · noyer/)).toBeVisible();
  await shot(page, '3-rapport-de-fidelite');

  // Le fichier devient une variante d'un projet client.
  await page.getByRole('button', { name: 'Ajouter à un projet' }).click();
  await page.getByRole('button', { name: /Buffet de la salle à manger/ }).click();
  await expect(page).toHaveURL(new RegExp(`/projets/${projectId}$`), { timeout: 20_000 });
  await expect(page.getByRole('heading', { name: /Buffet de la salle à manger/ })).toBeVisible();
  await expect(page.getByText('buffet 4 portes').first()).toBeVisible();

  // Figer une version : l'API confronte le fichier du document à la base avant de partager.
  await page.getByRole('button', { name: 'Partager au client' }).click();
  await page.getByRole('button', { name: 'Figer et partager' }).click();
  await expect(page.getByText(/version 1/).first()).toBeVisible({ timeout: 20_000 });
  await shot(page, '4-projet-avec-meuble-importe');
});

test('une conversion hors tolérance est refusée, expliquée, et ne débite rien (EF-22, EF-34)', async ({ page }) => {
  await signUpWorkshop(page, `p3-refus-${run}@spacefit.test`, `Atelier Refus ${run}`);
  await page.goto('/#/import');
  await page.locator('input[type=file]').setInputFiles(file('console-hors-tolerance.stl'));
  await expect(page.getByRole('heading', { name: /Vérifions les cotes/ })).toBeVisible({ timeout: 20_000 });
  // Un STL n'écrit pas son unité : elle est proposée, jamais imposée.
  await expect(page.getByText(/Ce format n’écrit pas son unité/)).toBeVisible();
  await page.getByRole('button', { name: 'Confirmer et convertir' }).click();

  await expect(page.getByRole('heading', { name: /Conversion\s*refusée/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('1,40', { exact: true })).toBeVisible();
  await expect(page.getByText('Votre quota n’a pas été débité.')).toBeVisible();
  await expect(page.getByText('Exporter en STEP')).toBeVisible();
  await shot(page, '7-refus-hors-tolerance');

  await page.getByRole('link', { name: 'Envoyer un autre fichier' }).click();
  await expect(page.getByText('Refusé : hors tolérance')).toBeVisible();
  await expect(page.getByText(/0 conversion sur 50 ce mois-ci/)).toBeVisible();
  await page.locator('input[type=file]').setInputFiles(file('table-ronde.glb'));
  await expect(page.getByRole('heading', { name: /Vérifions les cotes/ })).toBeVisible({ timeout: 20_000 });
  await page.goto('/#/import');
  await expect(page.getByText('Cotes à confirmer')).toBeVisible();
  await shot(page, '1-import-et-fichiers');
});
