import { expect, test, type Page } from '@playwright/test';
import { inviteWorkshop } from './support';

const MAILBOX = 'http://127.0.0.1:54324';
const API = 'http://127.0.0.1:8787';
const run = Date.now().toString(36);

/** Lit dans la boîte de test locale le code à 6 chiffres envoyé à cette adresse. */
async function readCode(page: Page, email: string): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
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

async function signUp(page: Page, label: string, workshop: string): Promise<void> {
  const email = `${label}-${run}@spacefit.test`;
  // L'atelier est créé par l'administrateur ; son propriétaire y entre à sa première connexion.
  await inviteWorkshop(email, workshop);
  await page.goto('/#/connexion');
  await page.getByRole('textbox', { name: /adresse e-mail/i }).fill(email);
  await page.getByRole('button', { name: 'Recevoir mon code' }).click();
  await expect(page.getByRole('heading', { name: /Saisissez/ })).toBeVisible();
  await page.getByRole('textbox', { name: 'Code à 6 chiffres' }).fill(await readCode(page, email));
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByRole('heading', { name: /Mes créations/ })).toBeVisible();
}

/** Dépose une création dans l'atelier de l'utilisateur connecté, comme le ferait un autre appareil. */
async function addRemoteCreation(page: Page, name: string): Promise<number> {
  return page.evaluate(
    async ({ api, creationName }) => {
      const key = Object.keys(localStorage).find((entry) => entry.startsWith('sb-') && entry.endsWith('-auth-token'));
      const token = (JSON.parse(localStorage.getItem(key ?? '') ?? '{}') as { access_token?: string }).access_token;
      // Les modules de l'application sont servis tels quels par le serveur de développement.
      const products = (await import(/* @vite-ignore */ `${location.origin}/src/features/catalog/data/products.ts`)) as {
        PRODUCTS: Array<{ build: (materials: unknown) => Record<string, unknown>; finishes: Array<{ materials: unknown }> }>;
      };
      const product = products.PRODUCTS[0];
      if (!product) throw new Error('catalogue vide');
      const id = `c_e2e${Math.random().toString(16).slice(2, 12)}`;
      const document = { ...product.build(product.finishes[0]?.materials), id, name: creationName };
      const response = await fetch(`${api}/v1/creations/${id}`, {
        method: 'PUT',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ baseRevision: 0, document }),
      });
      return response.status;
    },
    { api: API, creationName: name },
  );
}

test('an invited artisan signs in with an e-mail code and lands in the workshop', async ({ page }) => {
  await signUp(page, 'karim', `Menuiserie Test ${run}`);
  await expect(page.getByText('Aucune création pour l’instant')).toBeVisible();
});

test('a new artisan is welcomed once, then guided on the page they pick', async ({ browser }) => {
  // Un appareil neuf, sans le réglage qui coupe le guide dans les autres parcours.
  const page = await (await browser.newContext({ storageState: { cookies: [], origins: [] } })).newPage();
  await signUp(page, 'guide', `Atelier Guide ${run}`);

  const welcome = page.getByRole('dialog', { name: 'Bienvenue dans votre atelier' });
  await expect(welcome).toBeVisible();
  await welcome.getByRole('link', { name: /Projets clients/ }).click();
  await expect(page).toHaveURL(/#\/projets$/);

  // La page choisie montre ce qu'elle contient avant qu'on s'en serve ; Échap l'ignore.
  const guide = page.getByRole('dialog', { name: 'Guide de la page Projets clients' });
  await expect(guide.getByRole('heading', { name: 'Un projet par client' })).toBeVisible();
  await guide.getByRole('button', { name: 'Suivant' }).click();
  await expect(guide.getByRole('heading', { name: 'Invitez votre client' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Vu ou ignoré, il ne revient pas : l'état est gardé avec le compte.
  await page.reload();
  await expect(page.getByRole('link', { name: /Nouveau projet/ })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('creates no account for an address nobody invited', async ({ page }) => {
  await page.goto('/#/connexion');
  await page.getByRole('textbox', { name: /adresse e-mail/i }).fill(`inconnu-${run}@spacefit.test`);
  await page.getByRole('button', { name: 'Recevoir mon code' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Aucun atelier n’est ouvert pour cette adresse' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Saisissez/ })).toHaveCount(0);
});

test('rejects a wrong code without signing in', async ({ page }) => {
  const email = `faux-${run}@spacefit.test`;
  await inviteWorkshop(email, `Atelier Faux ${run}`);
  await page.goto('/#/connexion');
  await page.getByRole('textbox', { name: /adresse e-mail/i }).fill(email);
  await page.getByRole('button', { name: 'Recevoir mon code' }).click();
  const real = await readCode(page, email);
  await page.getByRole('textbox', { name: 'Code à 6 chiffres' }).fill(real === '000000' ? '111111' : '000000');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'incorrect ou a expiré' })).toBeVisible();
  await expect(page).toHaveURL(/connexion/);
});

test('a creation reaches the other devices of a workshop and never another workshop (EF-40)', async ({ browser }) => {
  const alice = await (await browser.newContext()).newPage();
  await signUp(alice, 'alice', `Atelier A ${run}`);
  expect(await addRemoteCreation(alice, 'Table secrète de A')).toBe(201);
  await alice.reload();
  // La réception charge le moteur 3D (cotes, vignette) : laisser le temps d'un premier chargement à froid.
  await expect(alice.getByText('Table secrète de A')).toBeVisible({ timeout: 45_000 });
  await expect(alice.getByText('À jour').last()).toBeVisible();

  const bob = await (await browser.newContext()).newPage();
  await signUp(bob, 'bob', `Atelier B ${run}`);
  await expect(bob.getByText('Aucune création pour l’instant')).toBeVisible();
  await expect(bob.getByText('Table secrète de A')).toHaveCount(0);
});
