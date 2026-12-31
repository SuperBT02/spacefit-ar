import { expect, test, type Page } from '@playwright/test';
import { inviteWorkshop, readCode } from './support';

/**
 * Assistant de cotes, côté atelier (EF-30 à EF-34), avec l'assistant SIMULÉ de l'API
 * (`ASSISTANT_MODE=mock`, réponses enregistrées de l'essai) : le parcours et les écrans, pas le
 * modèle de langage, qui a son propre jeu de 20 demandes.
 */
const run = Date.now().toString(36);

async function signIn(page: Page, email: string, workshop: string): Promise<void> {
  await inviteWorkshop(email, workshop);
  await page.goto('/#/connexion');
  await page.getByRole('textbox', { name: /adresse e-mail/i }).fill(email);
  await page.getByRole('button', { name: 'Recevoir mon code' }).click();
  await expect(page.getByRole('heading', { name: /Saisissez/ })).toBeVisible();
  await page.getByRole('textbox', { name: 'Code à 6 chiffres' }).fill(await readCode(page, email));
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByRole('heading', { name: /Mes créations/ })).toBeVisible();
}

test('un artisan demande une modification, relit l’avant et l’après, puis applique (EF-30, EF-31)', async ({ page }) => {
  await signIn(page, `assistant-${run}@spacefit.test`, `Atelier Assistant ${run}`);
  await page.goto('/#/sur-mesure/bibliotheque');
  const panel = page.getByRole('region', { name: 'Demander une modification' });
  await expect(panel.getByText('0 demande sur 50 ce mois')).toBeVisible();

  await panel.getByRole('textbox', { name: 'Votre demande' }).fill('stp mets moi la biblio a 1m80 de large et 2m10 de haut');
  await panel.getByRole('button', { name: 'Proposer la modification' }).click();
  await expect(panel.getByRole('row', { name: /Largeur 160 cm 180 cm \+ 20 cm/ })).toBeVisible();
  await expect(panel.getByRole('row', { name: /Hauteur 200 cm 210 cm \+ 10 cm/ })).toBeVisible();
  await expect(panel.getByText('1 demande sur 50 ce mois')).toBeVisible();
  // Tant que rien n'est appliqué, le meuble garde ses cotes.
  await expect(page).toHaveURL(/l=160/);

  await panel.getByRole('button', { name: 'Appliquer ces cotes' }).click();
  await expect(panel.getByText('Modification appliquée.')).toBeVisible();
  await expect(page).toHaveURL(/l=180&h=210/);
});

test('une demande ambiguë donne une question, une panne n’est pas décomptée (EF-32, EF-34)', async ({ page }) => {
  await signIn(page, `assistant-q-${run}@spacefit.test`, `Atelier Question ${run}`);
  await page.goto('/#/sur-mesure/bibliotheque');
  const panel = page.getByRole('region', { name: 'Demander une modification' });

  await panel.getByRole('textbox', { name: 'Votre demande' }).fill('Ajoute 10 à la largeur.');
  await panel.getByRole('button', { name: 'Proposer la modification' }).click();
  await expect(panel.getByRole('textbox', { name: 'Votre réponse' })).toBeVisible();
  await expect(panel.getByText('Le meuble est intact.')).toBeVisible();
  await expect(panel.getByText('1 demande sur 50 ce mois')).toBeVisible();
  await panel.getByRole('button', { name: 'Ne rien changer' }).click();
  await expect(page).toHaveURL(/l=160/);

  await panel.getByRole('textbox', { name: 'Votre demande' }).fill('panne du service');
  await panel.getByRole('button', { name: 'Proposer la modification' }).click();
  await expect(panel.getByText(/n’est pas décomptée/)).toBeVisible();
  await expect(panel.getByText('1 demande sur 50 ce mois')).toBeVisible();
});
