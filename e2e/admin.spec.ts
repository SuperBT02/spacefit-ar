import { expect, test, type Page } from '@playwright/test';
import { nameAdmin, readCode, totp } from './support';

const run = Date.now().toString(36);

/** Connexion par code e-mail, jusqu'à l'écran qui suit. */
async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/#/connexion');
  await page.getByRole('textbox', { name: /adresse e-mail/i }).fill(email);
  await page.getByRole('button', { name: 'Recevoir mon code' }).click();
  await expect(page.getByRole('heading', { name: /Saisissez/ })).toBeVisible();
  await page.getByRole('textbox', { name: 'Code à 6 chiffres' }).fill(await readCode(page, email));
  await page.getByRole('button', { name: 'Continuer' }).click();
}

test('sign-up is closed: an address nobody invited gets no code and no account', async ({ page }) => {
  await page.goto('/#/connexion');
  await page.getByRole('textbox', { name: /adresse e-mail/i }).fill(`inconnu-${run}@spacefit.test`);
  await page.getByRole('button', { name: 'Recevoir mon code' }).click();
  await expect(page.getByText('Aucun atelier n’est ouvert pour cette adresse')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Saisissez/ })).toHaveCount(0);
});

test('the administrator enters with two proofs, creates a workshop, then suspends it (EF-43, EF-44)', async ({ browser }) => {
  test.setTimeout(180_000);
  const adminEmail = `admin-${run}@spacefit.test`;
  const ownerEmail = `artisan-${run}@spacefit.test`;
  const workshop = `Atelier Admin ${run}`;

  // Un compte ordinaire n'a pas d'espace admin : la page n'existe pas pour lui.
  nameAdmin(adminEmail);
  const admin = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await signIn(admin, adminEmail);
  await expect(admin.getByRole('heading', { name: /Aucun atelier/ })).toBeVisible();
  await admin.goto('/#/admin');
  await admin.reload();
  await expect(admin.getByRole('heading', { name: 'Page introuvable' })).toBeVisible();

  // Désigné dans la base, il doit encore donner la deuxième preuve : le code de son application.
  expect(nameAdmin(adminEmail)).toContain('est administrateur');
  await admin.reload();
  await expect(admin.getByRole('heading', { name: /Accès réservé/ })).toBeVisible();
  const secret = (await admin.locator('code').first().innerText()).trim();
  await admin.getByRole('textbox', { name: 'Code à 6 chiffres' }).fill(totp(secret));
  await admin.getByRole('button', { name: 'Entrer dans l’espace admin' }).click();
  await expect(admin.getByRole('heading', { name: 'Vue d’ensemble' })).toBeVisible();

  // Création d'un atelier, activé tout de suite : son propriétaire peut alors créer son compte.
  await admin.goto('/#/admin/comptes');
  await admin.getByLabel('Nom de l’atelier').fill(workshop);
  await admin.getByLabel('E-mail du propriétaire').fill(ownerEmail);
  await admin.getByLabel('Activer tout de suite et envoyer l’invitation').check();
  await admin.getByRole('button', { name: 'Créer l’atelier' }).click();
  await expect(admin.getByText(/^Atelier créé/)).toBeVisible();
  const row = admin.getByRole('row', { name: new RegExp(workshop) });
  await expect(row).toContainText(ownerEmail);

  const owner = await (await browser.newContext()).newPage();
  await signIn(owner, ownerEmail);
  await expect(owner.getByRole('heading', { name: /Mes créations/ })).toBeVisible();

  // Suspension, avec son motif : l'atelier se ferme pour son propriétaire, rien n'est supprimé.
  await row.getByRole('link', { name: 'Gérer' }).click();
  await admin.getByRole('button', { name: 'Suspendre l’atelier' }).click();
  await admin.getByLabel('Motif de la suspension, obligatoire').fill('Essai automatique de la suspension');
  await admin.getByRole('button', { name: 'Confirmer la suspension' }).click();
  await expect(admin.getByRole('button', { name: 'Réactiver' })).toBeVisible();

  await owner.goto('/#/atelier');
  await owner.reload();
  await expect(owner.getByRole('heading', { name: /est suspendu/ })).toBeVisible();

  // Chaque action de l'administrateur est au journal.
  await admin.goto('/#/admin/journal');
  await expect(admin.getByText('Essai automatique de la suspension')).toBeVisible();
});
