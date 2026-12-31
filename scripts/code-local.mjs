// Donne un code de connexion sur la base LOCALE, sans e-mail (`npm run code:local -- vous@exemple.com`).
// Sert quand la boîte d'e-mails locale ne démarre pas sur le poste : le code s'affiche ici, dans
// ce terminal, et se saisit dans l'écran de connexion à la place de celui de l'e-mail.
// L'adresse doit déjà pouvoir se connecter (atelier invité, ou `npm run admin:local`).
import { execSync } from 'node:child_process';

const email = (process.argv[2] ?? '').trim().toLowerCase();
if (!/^[^\s@']+@[^\s@']+\.[^\s@']+$/.test(email)) {
  console.error('Usage : npm run code:local -- vous@exemple.com');
  process.exit(1);
}
let status;
try {
  status = JSON.parse(execSync('npx supabase status --workdir infra/db -o json', { stdio: ['ignore', 'pipe', 'ignore'] }).toString());
} catch {
  console.error('Supabase local est arrêté. Lancez d’abord : npm run db:start:full');
  process.exit(1);
}
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(status.API_URL ?? '')) {
  console.error('Refus : cette commande ne touche que la base locale.');
  process.exit(1);
}

const response = await fetch(`${status.API_URL}/auth/v1/admin/generate_link`, {
  method: 'POST',
  headers: { apikey: status.SECRET_KEY, authorization: `Bearer ${status.SECRET_KEY}`, 'content-type': 'application/json' },
  body: JSON.stringify({ type: 'magiclink', email }),
});
const body = await response.json().catch(() => ({}));
const code = body.email_otp ?? body.properties?.email_otp;
if (!response.ok || typeof code !== 'string') {
  console.error(
    /signup_closed/.test(JSON.stringify(body))
      ? `${email} n’est pas invitée : l’inscription libre est fermée. Invitez-la d’abord (espace admin, ou npm run admin:local).`
      : `Aucun code obtenu (${response.status}). ${body.msg ?? body.message ?? ''}`,
  );
  process.exit(1);
}
console.log(`Code de connexion pour ${email} : ${code}`);
console.log('Saisissez-le dans l’écran de connexion, à l’étape du code. Il ne sert qu’une fois.');
