import { expect, test, type Page } from '@playwright/test';
import { API, inviteWorkshop, readCode } from './support';

const run = Date.now().toString(36);

async function signUpWorkshop(page: Page, email: string, workshop: string): Promise<void> {
  await inviteWorkshop(email, workshop);
  await page.goto('/#/connexion');
  await page.getByRole('textbox', { name: /adresse e-mail/i }).fill(email);
  await page.getByRole('button', { name: 'Recevoir mon code' }).click();
  await expect(page.getByRole('heading', { name: /Saisissez/ })).toBeVisible();
  await page.getByRole('textbox', { name: 'Code à 6 chiffres' }).fill(await readCode(page, email));
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByRole('heading', { name: /Mes créations/ })).toBeVisible();
}

/**
 * Avec la session de l'artisan : dépose un meuble du catalogue dans son atelier, comme le ferait un
 * autre appareil, et règle la couleur de sa marque. Rend le code de chaque réponse.
 */
async function prepareWorkshop(page: Page, name: string, primary: string): Promise<number[]> {
  return page.evaluate(
    async ({ api, creationName, color }) => {
      const key = Object.keys(localStorage).find((entry) => entry.startsWith('sb-') && entry.endsWith('-auth-token'));
      const token = (JSON.parse(localStorage.getItem(key ?? '') ?? '{}') as { access_token?: string }).access_token;
      const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
      // Les modules de l'application sont servis tels quels par le serveur de développement.
      const products = (await import(/* @vite-ignore */ `${location.origin}/src/features/catalog/data/products.ts`)) as {
        PRODUCTS: Array<{ build: (materials: unknown) => Record<string, unknown>; finishes: Array<{ materials: unknown }> }>;
      };
      const product = products.PRODUCTS[0];
      if (!product) throw new Error('catalogue vide');
      const id = `c_e2e${Math.random().toString(16).slice(2, 12)}`;
      const document = { ...product.build(product.finishes[0]?.materials), id, name: creationName };
      const put = await fetch(`${api}/v1/creations/${id}`, { method: 'PUT', headers, body: JSON.stringify({ baseRevision: 0, document }) });
      const brand = await fetch(`${api}/v1/workshop/branding`, { method: 'PUT', headers, body: JSON.stringify({ primary: color, accent: null }) });
      return [put.status, brand.status];
    },
    { api: API, creationName: name, color: primary },
  );
}

const brandOf = (page: Page): Promise<string> => page.locator('.sf-scene').first().evaluate((node) => getComputedStyle(node).getPropertyValue('--sf-brand').trim());

test('a visitor asks for a quote from the showcase, the workshop answers and invites them (EF-41)', async ({ browser, page }) => {
  test.setTimeout(180_000);
  const artisanEmail = `vitrine-${run}@spacefit.test`;
  const clientEmail = `visiteur-${run}@spacefit.test`;
  const workshop = `Ébénisterie Vitrine ${run}`;
  const piece = `Buffet d’essai ${run}`;

  // L'artisan publie un meuble de son atelier, sans prix.
  await signUpWorkshop(page, artisanEmail, workshop);
  expect(await prepareWorkshop(page, piece, '#1f4a3d')).toEqual([201, 200]);
  await page.goto('/#/vitrine');
  await page.reload();
  await page.getByRole('button', { name: new RegExp(piece) }).click();
  await page.getByRole('button', { name: 'Publier dans ma vitrine' }).click();
  await expect(page.getByText('Le meuble est dans votre vitrine.')).toBeVisible();
  const showcasePath = (await page.locator('a[href*="#/v/"]').first().getAttribute('href')) ?? '';
  expect(showcasePath).toMatch(/#\/v\/[a-z0-9-]+$/);

  // Un visiteur sans compte : la 3D et le devis, mais ni l'essai à la caméra ni le Studio.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`/${showcasePath}`);
  await expect(visitor.getByText(workshop).first()).toBeVisible();
  expect(await brandOf(visitor)).toBe('#1f4a3d');
  await visitor.getByText(piece).first().click();
  await expect(visitor.getByText('Le voir chez vous, à taille réelle')).toBeVisible();
  await expect(visitor.getByText(/\d\s?(DT|€|\$)/)).toHaveCount(0);
  await visitor.getByRole('button', { name: 'Demander un devis' }).click();
  await visitor.getByLabel('Votre nom').fill('Sonia Mansour');
  await visitor.getByLabel('Votre e-mail').fill(clientEmail);
  await visitor.getByLabel('Votre message').fill('Bonjour, je cherche ce buffet en 170 cm de large.');
  await visitor.getByRole('button', { name: 'Envoyer ma demande de devis' }).click();
  await expect(visitor.getByText('a reçu votre demande')).toBeVisible();
  await visitor.goto('/#/ar');
  await expect(visitor.getByText('se fait sur invitation')).toBeVisible();
  await visitor.goto('/#/studio');
  await expect(visitor.getByText('réservé aux ateliers')).toBeVisible();

  // L'artisan répond par un devis, où il écrit son montant, et invite le client.
  await page.goto('/#/demandes');
  await expect(page.getByRole('heading', { name: 'Sonia Mansour' })).toBeVisible();
  await page.getByLabel('Votre réponse').fill('Bonjour Sonia, le buffet se fait en 170 cm, en noyer huilé.');
  await page.getByLabel('Montant proposé, facultatif').fill('1 850 DT');
  await page.getByLabel('Délai de fabrication').fill('4 semaines');
  await page.getByLabel(/Inviter le client/).check();
  await page.getByRole('button', { name: 'Envoyer le devis' }).click();
  await expect(page.getByText('Le client est invité')).toBeVisible();

  // Sans service d'envoi (cas des parcours), l'écran donne le lien à transmettre au client.
  await expect(page.getByText('Transmettez ce lien au client')).toBeVisible();
  const link = (await page.locator('code').first().innerText()).trim();
  const quotePath = link.slice(link.indexOf('#/devis/'));
  expect(quotePath).toMatch(/^#\/devis\/.+/);

  // Le client lit son devis, puis entre dans son espace, aux couleurs de l'atelier.
  const client = await (await browser.newContext()).newPage();
  await client.goto(`/${quotePath}`);
  await expect(client.getByText('1 850 DT')).toBeVisible();
  await client.getByRole('link', { name: 'L’essayer chez moi à taille réelle' }).click();
  await expect(client.getByRole('heading', { name: /Votre meuble/ })).toBeVisible();
  await client.getByRole('textbox', { name: 'Votre adresse e-mail' }).fill(clientEmail);
  await client.getByRole('button', { name: 'Recevoir mon code' }).click();
  await client.getByRole('textbox', { name: 'Code à 6 chiffres' }).fill(await readCode(client, clientEmail));
  await client.getByRole('button', { name: 'Ouvrir mon projet' }).click();
  // La version jointe au devis l'attend, présentée par l'atelier.
  await expect(client.getByText('vous présente votre meuble sur mesure')).toBeVisible();
  await expect(client.getByText(workshop).first()).toBeVisible();
  expect(await brandOf(client)).toBe('#1f4a3d');
});
