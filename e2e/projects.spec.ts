import { expect, test, type Page } from '@playwright/test';
import { inviteWorkshop } from './support';

const MAILBOX = 'http://127.0.0.1:54324';
const API = 'http://127.0.0.1:8787';
const run = Date.now().toString(36);

/**
 * Avec `E2E_SHOTS=<dossier>`, enregistre chaque écran sur téléphone puis sur ordinateur, pour le
 * comparer aux maquettes. Sans effet sinon.
 */
async function shot(page: Page, name: string): Promise<void> {
  const folder = process.env.E2E_SHOTS;
  if (!folder) return;
  const phone = page.viewportSize();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${folder}/${name}-telephone.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${folder}/${name}-ordinateur.png`, fullPage: true });
  if (phone) await page.setViewportSize(phone);
}

/** Lit dans la boîte de test locale le DERNIER code à 6 chiffres envoyé à cette adresse. */
async function readCode(page: Page, email: string, previous = ''): Promise<string> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const list = await page.request.get(`${MAILBOX}/api/v1/search`, { params: { query: `to:"${email}"` } });
    const [latest] = ((await list.json()) as { messages: Array<{ ID: string }> }).messages;
    if (latest) {
      const message = (await (await page.request.get(`${MAILBOX}/api/v1/message/${latest.ID}`)).json()) as { Text: string; HTML: string };
      const code = /\b\d{6}\b/.exec(message.Text || message.HTML)?.[0];
      if (code && code !== previous) return code;
    }
    await page.waitForTimeout(250);
  }
  throw new Error(`Aucun code reçu pour ${email}`);
}

async function signUpWorkshop(page: Page, email: string, workshop: string): Promise<void> {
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

/** Dépose dans l'atelier une bibliothèque sur mesure de 212 × 34 × 236 cm, comme le ferait le Studio. */
async function addBookcase(page: Page, name: string): Promise<string> {
  return page.evaluate(
    async ({ api, creationName }) => {
      const key = Object.keys(localStorage).find((entry) => entry.startsWith('sb-') && entry.endsWith('-auth-token'));
      const token = (JSON.parse(localStorage.getItem(key ?? '') ?? '{}') as { access_token?: string }).access_token;
      const models = (await import(/* @vite-ignore */ `${location.origin}/src/features/configurator/models.ts`)) as {
        findModel: (id: string) => {
          finishes: Array<{ materials: unknown }>;
          build: (values: unknown, materials: unknown) => Record<string, unknown>;
        };
        normalizeValues: (model: unknown, input: Record<string, number>) => unknown;
      };
      const model = models.findModel('bibliotheque');
      const values = models.normalizeValues(model, { l: 212, h: 236, p: 34, t: 4, s: 5, portes: 1 });
      const id = `c_e2e${Math.random().toString(16).slice(2, 12)}`;
      const document = { ...model.build(values, model.finishes[0]?.materials), id, name: creationName, meta: { source: 'studio', createdAt: Date.now(), updatedAt: Date.now() } };
      const response = await fetch(`${api}/v1/creations/${id}`, {
        method: 'PUT',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ baseRevision: 0, document }),
      });
      if (response.status !== 201) throw new Error(`création refusée : ${response.status}`);
      return id;
    },
    { api: API, creationName: name },
  );
}

/** Le client ouvre son lien et entre avec le code reçu par e-mail. */
async function enterAsClient(page: Page, link: string, email: string): Promise<void> {
  await page.goto(link);
  await expect(page.getByRole('heading', { name: /Votre meuble/ })).toBeVisible();
  await page.getByRole('textbox', { name: 'Code à 6 chiffres' }).fill(await readCode(page, email));
  await shot(page, '5-client-code');
  await page.getByRole('button', { name: 'Ouvrir mon projet' }).click();
}

test('a client approves a piece of furniture from a phone, then the workshop confirms the survey (EF-01 to EF-06)', async ({ browser }) => {
  test.setTimeout(180_000);
  const artisanEmail = `p2-karim-${run}@spacefit.test`;
  const clientEmail = `p2-sonia-${run}@spacefit.test`;
  const strangerEmail = `p2-inconnu-${run}@spacefit.test`;

  // ── L'artisan crée le projet avec l'emplacement, y range une variante et la partage.
  const artisan = await (await browser.newContext()).newPage();
  await signUpWorkshop(artisan, artisanEmail, `Menuiserie P2 ${run}`);
  await addBookcase(artisan, 'Bibliothèque chêne');
  await artisan.reload();
  await expect(artisan.getByText('Bibliothèque chêne')).toBeVisible({ timeout: 45_000 });

  await artisan.getByRole('link', { name: 'Projets', exact: true }).click();
  await expect(artisan.getByText('Aucun projet pour l’instant')).toBeVisible();
  await artisan.getByRole('link', { name: 'Nouveau projet' }).click();
  await artisan.getByLabel('Nom du projet').fill('Bibliothèque du salon');
  await artisan.getByLabel('Nom du client').fill('Sonia Mansour');
  const space = artisan.getByRole('group', { name: 'Emplacement chez le client' });
  await space.getByLabel('Largeur').fill('216');
  await space.getByLabel('Profondeur').fill('40');
  await space.getByLabel('Hauteur').fill('242');
  const door = artisan.getByRole('group', { name: 'Porte d’accès' });
  await door.getByLabel('Largeur').fill('90');
  await door.getByLabel('Hauteur').fill('215');
  await artisan.getByRole('button', { name: 'Créer le projet' }).click();
  await expect(artisan.getByRole('heading', { name: /Bibliothèque du salon/ })).toBeVisible();
  await expect(artisan.getByText('216 × 40 × 242 cm')).toBeVisible();
  // Rien n'est approuvé : la fabrication est verrouillée.
  await expect(artisan.getByRole('button', { name: 'Passer en fabrication' })).toBeDisabled();

  await artisan.getByRole('button', { name: 'Ajouter une variante' }).click();
  await artisan.getByLabel('Nom de la variante').fill('Chêne clair');
  await artisan.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(artisan.getByText('Brouillon, jamais partagé')).toBeVisible();
  await artisan.getByRole('button', { name: 'Partager au client' }).click();
  await artisan.getByRole('button', { name: 'Figer et partager' }).click();
  // Les cotes sont mesurées par le serveur, et le verdict se calcule sans ressaisie (EF-01, EF-11).
  await expect(artisan.getByText('212 × 34 × 236 cm · version 1')).toBeVisible();
  await expect(artisan.getByText('Ça passe · 4 cm de marge')).toBeVisible();
  await expect(artisan.getByText(/empreinte [0-9a-f]{4}…[0-9a-f]{4}/)).toBeVisible();

  await artisan.getByLabel('Adresse e-mail du client').fill(clientEmail);
  await artisan.getByRole('button', { name: 'Inviter' }).click();
  await expect(artisan.getByText(/Expire le/)).toBeVisible();
  await shot(artisan, '2-projet-partage');
  const projectId = /projets\/([0-9a-f-]{36})/.exec(artisan.url())?.[1] ?? '';
  const link = `/#/client/${projectId}?e=${encodeURIComponent(clientEmail)}`;

  // ── Une autre adresse, même avec le lien, ne voit rien (EF-04).
  const stranger = await (await browser.newContext()).newPage();
  // Une adresse que personne n'a invitée ne reçoit même pas de code : aucun compte n'est créé pour elle.
  await stranger.goto(`/#/client/${projectId}?e=${encodeURIComponent(strangerEmail)}`);
  await expect(stranger.getByRole('alert').filter({ hasText: 'n’est pas ouvert pour cette adresse' })).toBeVisible();
  await expect(stranger.getByText('Bibliothèque du salon')).toHaveCount(0);
  await shot(stranger, '5b-lien-refuse');

  // ── Le client entre avec son code, voit le meuble et le verdict, puis approuve.
  const client = await (await browser.newContext()).newPage();
  await enterAsClient(client, link, clientEmail);
  await expect(client.getByRole('heading', { name: /Bibliothèque du salon/ })).toBeVisible({ timeout: 45_000 });
  await expect(client.getByText(`Menuiserie P2 ${run}`)).toBeVisible();
  await expect(client.getByText('Ça passe · 4 cm de marge')).toBeVisible();
  await client.getByRole('textbox', { name: 'Écrire à l’artisan' }).fill('Parfait pour moi.');
  await client.getByRole('button', { name: 'Envoyer' }).click();
  await expect(client.getByText('Parfait pour moi.')).toBeVisible();
  await shot(client, '6-client-meuble');
  await client.getByRole('button', { name: 'Donner ma réponse' }).click();
  await expect(client.getByRole('heading', { name: /Votre accord/ })).toBeVisible();
  await expect(client.getByText('212 × 34 × 236 cm')).toBeVisible();
  await expect(client.getByRole('button', { name: 'J’approuve cette version' })).toBeDisabled();
  await shot(client, '7-client-accord');
  await client.getByLabel('J’ai vérifié les cotes et la finition.').check();
  await client.getByRole('button', { name: 'J’approuve cette version' }).click();
  await expect(client.getByText(/La version 1 est approuvée/)).toBeVisible();

  // ── L'artisan voit l'accord et le message ; sans relevé, la fabrication reste verrouillée.
  await artisan.reload();
  await expect(artisan.getByText(/Approuvée le/)).toBeVisible({ timeout: 45_000 });
  await expect(artisan.getByText('Parfait pour moi.')).toBeVisible();
  await shot(artisan, '2-projet-approuve');
  await expect(artisan.getByRole('button', { name: 'Passer en fabrication' })).toBeDisabled();

  await artisan.getByRole('link', { name: 'Projets', exact: true }).click();
  await expect(artisan.getByText('Relevé sur place à faire')).toBeVisible();
  await shot(artisan, '1-projets');
  await artisan.getByRole('link', { name: /Ouvrir le projet/ }).click();
  await artisan.getByRole('link', { name: 'Faire le relevé sur place' }).first().click();
  await expect(artisan.getByRole('heading', { name: /Relevé sur place/ })).toBeVisible();
  // Niche réelle trop étroite : le relevé ne peut pas être confirmé.
  await artisan.getByLabel('Largeur de l’emplacement').fill('208');
  await artisan.getByLabel('J’ai pris ces cotes moi-même, chez le client.').check();
  await expect(artisan.getByText('Ça ne passe pas')).toBeVisible();
  await expect(artisan.getByRole('button', { name: 'Confirmer le relevé' })).toBeDisabled();
  await artisan.getByLabel('Largeur de l’emplacement').fill('215,6');
  await expect(artisan.getByText('−0,4 cm')).toBeVisible();
  await expect(artisan.getByText('Ça passe toujours')).toBeVisible();
  await shot(artisan, '4-releve');
  await artisan.getByRole('button', { name: 'Confirmer le relevé' }).click();

  await expect(artisan.getByRole('heading', { name: /Bibliothèque du salon/ })).toBeVisible();
  await artisan.getByRole('button', { name: 'Passer en fabrication' }).click();
  await expect(artisan.getByText(/En fabrication depuis le/)).toBeVisible();
  await shot(artisan, '2-projet-fabrication');
  // Version verrouillée : plus de partage possible.
  await expect(artisan.getByRole('button', { name: /Partager/ })).toHaveCount(0);

  // ── Accès retiré : le client ne voit plus rien (EF-04).
  await artisan.getByRole('button', { name: 'Retirer l’accès' }).click();
  await expect(artisan.getByText('Accès retiré')).toBeVisible();
  await client.reload();
  await expect(client.getByRole('heading', { name: /plus valable/ })).toBeVisible({ timeout: 45_000 });
});
