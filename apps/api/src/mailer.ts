/**
 * Envoi des e-mails de l'application. Les routes ne connaissent que ce port : Resend quand une clé
 * est configurée, rien du tout sinon (l'artisan garde alors le lien à copier).
 * La clé ne vit que côté serveur (`.dev.vars` en local, secret Cloudflare ensuite).
 */

export interface Invitation {
  to: string;
  guestName: string;
  workshop: string;
  projectTitle: string;
  /** Lien que le client ouvre pour entrer avec son code. Construit par l'API, jamais reçu du navigateur. */
  link: string;
  /** Même clé pour une même invitation : un nouvel essai n'envoie pas deux fois le message. */
  idempotencyKey: string;
}

/** `sent` : parti. `skipped` : l'envoi n'est pas configuré. `failed` : le service a refusé. */
export type MailOutcome = 'sent' | 'skipped' | 'failed';

/** « Votre atelier est prêt » : envoyé au propriétaire ou au membre que l'administrateur vient d'inviter. */
export interface WorkshopReady {
  to: string;
  workshop: string;
  /** Page de connexion, adresse préremplie. Construit par l'API. */
  link: string;
  idempotencyKey: string;
}

/** « Nouvelle demande de devis » : envoyé aux propriétaires de l'atelier. */
export interface QuoteNotice {
  to: string;
  workshop: string;
  requesterName: string;
  itemName: string;
  /** Écran des demandes de l'atelier. Construit par l'API. */
  link: string;
  idempotencyKey: string;
}

/** « Votre devis » : la réponse de l'atelier, envoyée au demandeur. Aucun montant dans l'e-mail : il se lit sur la page. */
export interface QuoteReply {
  to: string;
  requesterName: string;
  workshop: string;
  itemName: string;
  /** Page du devis, ouverte par un jeton. Construit par l'API. */
  link: string;
  idempotencyKey: string;
}

export interface Mailer {
  sendInvitation(invitation: Invitation): Promise<MailOutcome>;
  sendWorkshopReady(message: WorkshopReady): Promise<MailOutcome>;
  sendQuoteNotice(message: QuoteNotice): Promise<MailOutcome>;
  sendQuoteReply(message: QuoteReply): Promise<MailOutcome>;
}

export const noMailer: Mailer = {
  sendInvitation: async () => 'skipped',
  sendWorkshopReady: async () => 'skipped',
  sendQuoteNotice: async () => 'skipped',
  sendQuoteReply: async () => 'skipped',
};

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);

/** Une seule ligne, sans retour chariot : un nom saisi ne peut pas ajouter d'en-tête au message. */
const oneLine = (text: string): string => text.replace(/[\r\n]+/g, ' ').trim();

/** Objet et corps du message d'invitation. Aucun prix, aucune donnée du projet au-delà de son titre. */
export function invitationMessage(invitation: Invitation): { subject: string; text: string; html: string } {
  const workshop = oneLine(invitation.workshop);
  const title = oneLine(invitation.projectTitle);
  const greeting = invitation.guestName ? `Bonjour ${oneLine(invitation.guestName)},` : 'Bonjour,';
  const lines = [
    `${workshop} vous a préparé un meuble sur mesure : ${title}.`,
    'Ouvrez le lien ci-dessous sur votre téléphone. Un code à 6 chiffres vous sera envoyé à cette adresse pour entrer, sans compte ni mot de passe.',
    'Vous pourrez voir le meuble à taille réelle chez vous, comparer les variantes, puis l’approuver ou demander un changement.',
  ];
  const footer = 'Ce lien n’ouvre que ce projet et reste valable 30 jours. Si vous n’attendiez pas ce message, ignorez-le.';
  return {
    subject: `${workshop} : votre meuble sur mesure est prêt à être vu`,
    text: [greeting, '', ...lines, '', invitation.link, '', footer].join('\n'),
    html: [
      `<p>${escapeHtml(greeting)}</p>`,
      ...lines.map((line) => `<p>${escapeHtml(line)}</p>`),
      `<p><a href="${escapeHtml(invitation.link)}">Voir mon meuble</a></p>`,
      `<p style="color:#5b5e62;font-size:13px">${escapeHtml(footer)}</p>`,
    ].join(''),
  };
}

export function workshopReadyMessage(message: WorkshopReady): { subject: string; text: string; html: string } {
  const workshop = oneLine(message.workshop);
  const lines = [
    `L’atelier « ${workshop} » est ouvert sur SpaceFit.`,
    'Ouvrez le lien ci-dessous et saisissez cette adresse e-mail : un code à 6 chiffres vous sera envoyé pour entrer, sans mot de passe.',
  ];
  const footer = 'Si vous n’attendiez pas ce message, ignorez-le : rien ne sera créé sans votre connexion.';
  return {
    subject: `${workshop} : votre atelier SpaceFit est prêt`,
    text: ['Bonjour,', '', ...lines, '', message.link, '', footer].join('\n'),
    html: [
      '<p>Bonjour,</p>',
      ...lines.map((line) => `<p>${escapeHtml(line)}</p>`),
      `<p><a href="${escapeHtml(message.link)}">Ouvrir mon atelier</a></p>`,
      `<p style="color:#5b5e62;font-size:13px">${escapeHtml(footer)}</p>`,
    ].join(''),
  };
}

interface Composed {
  subject: string;
  text: string;
  html: string;
}

function compose(subject: string, greeting: string, lines: string[], link: string, linkLabel: string, footer: string): Composed {
  return {
    subject,
    text: [greeting, '', ...lines, '', link, '', footer].join('\n'),
    html: [
      `<p>${escapeHtml(greeting)}</p>`,
      ...lines.map((line) => `<p>${escapeHtml(line)}</p>`),
      `<p><a href="${escapeHtml(link)}">${escapeHtml(linkLabel)}</a></p>`,
      `<p style="color:#5b5e62;font-size:13px">${escapeHtml(footer)}</p>`,
    ].join(''),
  };
}

export function quoteNoticeMessage(message: QuoteNotice): Composed {
  const item = oneLine(message.itemName);
  return compose(
    `Nouvelle demande de devis : ${item}`,
    'Bonjour,',
    [`${oneLine(message.requesterName)} demande un devis pour « ${item} » depuis la vitrine de ${oneLine(message.workshop)}.`, 'Ouvrez vos demandes pour lire son message et lui répondre.'],
    message.link,
    'Voir la demande',
    'Vous recevez ce message parce que vous êtes propriétaire de cet atelier sur SpaceFit.',
  );
}

export function quoteReplyMessage(message: QuoteReply): Composed {
  const workshop = oneLine(message.workshop);
  return compose(
    `${workshop} a répondu à votre demande de devis`,
    message.requesterName ? `Bonjour ${oneLine(message.requesterName)},` : 'Bonjour,',
    [`${workshop} a répondu à votre demande pour « ${oneLine(message.itemName)} ».`, 'Ouvrez le lien ci-dessous pour lire sa réponse. Aucun compte n’est nécessaire.'],
    message.link,
    'Lire la réponse',
    'Ce lien est personnel : il ouvre votre demande et la réponse de l’atelier. Si vous n’attendiez pas ce message, ignorez-le.',
  );
}

export interface ResendConfig {
  apiKey: string;
  /** Expéditeur, sur un domaine vérifié chez Resend : `Atelier <projets@exemple.com>`. */
  from: string;
  fetch?: typeof fetch;
}

/** Envoi par l'API de Resend (https://resend.com/docs/api-reference/emails/send-email). */
export function resendMailer(config: ResendConfig): Mailer {
  const send = config.fetch ?? fetch;
  async function deliver(to: string, idempotencyKey: string, message: { subject: string; text: string; html: string }): Promise<MailOutcome> {
    try {
      const response = await send('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
        body: JSON.stringify({ from: config.from, to: [to], ...message }),
      });
      if (!response.ok) console.error(`resend: ${response.status} ${(await response.text()).slice(0, 200)}`);
      return response.ok ? 'sent' : 'failed';
    } catch (error) {
      console.error(error);
      return 'failed';
    }
  }
  return {
    sendInvitation: (invitation) => deliver(invitation.to, invitation.idempotencyKey, invitationMessage(invitation)),
    sendWorkshopReady: (message) => deliver(message.to, message.idempotencyKey, workshopReadyMessage(message)),
    sendQuoteNotice: (message) => deliver(message.to, message.idempotencyKey, quoteNoticeMessage(message)),
    sendQuoteReply: (message) => deliver(message.to, message.idempotencyKey, quoteReplyMessage(message)),
  };
}
