/**
 * Alertes dans Slack et Microsoft Teams, par webhook entrant :
 *
 * - Slack : « Incoming Webhook » d'une app Slack (https://hooks.slack.com/services/…),
 *   message en blocs « mrkdwn » ;
 * - Teams : workflow « Publier dans un canal à la réception d'une requête webhook »
 *   (application Workflows, qui remplace les anciens connecteurs Office 365),
 *   message en carte adaptative (Adaptive Card 1.4).
 *
 * Le contenu est le même que celui des mails, en plus court : une ligne par vulnérabilité
 * (les plus graves d'abord), avec les projets touchés et la version qui corrige.
 */
import { fetch } from 'undici';
import { createSafeAgent } from '../../lib/safe-http.js';
import { fr, type Tr } from '../../i18n/notifications.js';
import { groupByVulnerability } from './alert-level.js';
import type { MailFinding, OpenVulnerabilitySummary } from './email-templates.js';

export type ChatChannel = 'slack' | 'teams';

/** Nombre maximal de vulnérabilités détaillées dans un message (le reste est résumé). */
const MAX_ITEMS = 15;

/** Message neutre, mis en forme ensuite pour Slack ou Teams. */
export interface ChatMessage {
  title: string;
  intro: string;
  items: { id: string; url: string; badges: string[]; summary: string | null; rows: string[] }[];
  /** Lignes simples (ex. rappel du bilan mensuel). */
  lines?: string[];
  more: number;
  appUrl?: string;
  /** Langue des libellés fixes (« Toujours ouvertes », « Ouvrir TrackCVE »…). */
  tr?: Tr;
}

const osvLink = (id: string) => `https://osv.dev/vulnerability/${encodeURIComponent(id)}`;
const score = (value: number | null, tr: Tr) =>
  value === null ? tr('non notée') : value.toFixed(1);

/** Construit le message à partir des correspondances (même tri que les mails). */
export function chatMessage(
  title: string,
  intro: string,
  findings: MailFinding[],
  appUrl?: string,
  stillOpen: OpenVulnerabilitySummary[] = [],
  tr: Tr = fr,
): ChatMessage {
  const groups = [...groupByVulnerability(findings).values()].sort(
    (a, b) =>
      Number(b[0]!.isKev ?? false) - Number(a[0]!.isKev ?? false) ||
      (b[0]!.cvssScore ?? 5) - (a[0]!.cvssScore ?? 5),
  );
  const items = groups.slice(0, MAX_ITEMS).map((group) => {
    const first = group[0]!;
    const badges = [`score ${score(first.cvssScore, tr)}`];
    if (first.isKev) badges.push(tr('exploitée activement (KEV)'));
    if (first.epssScore != null) badges.push(`EPSS ${(first.epssScore * 100).toFixed(1)} %`);
    return {
      id: first.vulnerabilityId,
      url: osvLink(first.vulnerabilityId),
      badges,
      summary: first.summary,
      rows: group
        .slice(0, 5)
        .map(
          (f) =>
            `${f.projectName} : ${f.packageName} ${f.version} → ${f.fixedVersion ?? tr('pas encore de correctif')}`,
        )
        .concat(group.length > 5 ? [tr('… et {count} autre(s)', { count: group.length - 5 })] : []),
    };
  });
  const lines = stillOpen
    .slice(0, MAX_ITEMS)
    .map((v) => `${v.vulnerabilityId} (${score(v.cvssScore, tr)}) : ${v.projects.join(', ')}`);
  if (stillOpen.length > MAX_ITEMS)
    lines.push(tr('… et {count} autre(s)', { count: stillOpen.length - MAX_ITEMS }));
  return { title, intro, items, lines, more: groups.length - items.length, appUrl, tr };
}

/** Échappe les caractères spéciaux de Slack (&, <, >). */
const slackText = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Message Slack (blocs). Le champ « text » sert aux notifications et aux anciens clients. */
export function toSlack(message: ChatMessage) {
  const tr = message.tr ?? fr;
  const blocks: unknown[] = [
    { type: 'header', text: { type: 'plain_text', text: message.title.slice(0, 150) } },
    { type: 'section', text: { type: 'mrkdwn', text: slackText(message.intro) } },
  ];
  for (const item of message.items) {
    const text = [
      `*<${item.url}|${slackText(item.id)}>* · ${slackText(item.badges.join(' · '))}`,
      item.summary ? slackText(item.summary) : null,
      ...item.rows.map((row) => `• ${slackText(row)}`),
    ]
      .filter(Boolean)
      .join('\n');
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: text.slice(0, 2900) } });
  }
  if (message.lines?.length) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*${tr('Toujours ouvertes')}*\n${message.lines.map((l) => `• ${slackText(l)}`).join('\n')}`.slice(
          0,
          2900,
        ),
      },
    });
  }
  const footer = [
    message.more > 0
      ? tr('… et {count} autre(s) vulnérabilité(s).', { count: message.more })
      : null,
    message.appUrl ? `<${message.appUrl}|${tr('Ouvrir TrackCVE')}>` : null,
  ].filter(Boolean);
  if (footer.length)
    blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: footer.join(' ') }] });
  return { text: `${message.title} : ${message.intro}`, blocks };
}

/** Échappe le Markdown des cartes Teams (crochets, astérisques, soulignés). */
const teamsText = (value: string) => value.replace(/([\\*_[\]])/g, '\\$1');

/**
 * Carte adaptative pour un workflow Teams. Pas de bouton (Action.OpenUrl) : ils ne
 * s'affichent pas toujours dans les messages publiés par un workflow ; les liens sont
 * mis dans le texte.
 */
export function toTeams(message: ChatMessage) {
  const tr = message.tr ?? fr;
  const body: unknown[] = [
    { type: 'TextBlock', text: message.title, size: 'Large', weight: 'Bolder', wrap: true },
    { type: 'TextBlock', text: teamsText(message.intro), wrap: true },
  ];
  for (const item of message.items) {
    body.push({
      type: 'Container',
      separator: true,
      items: [
        {
          type: 'TextBlock',
          text: `**[${teamsText(item.id)}](${item.url})** · ${teamsText(item.badges.join(' · '))}`,
          wrap: true,
        },
        ...(item.summary
          ? [{ type: 'TextBlock', text: teamsText(item.summary), wrap: true, isSubtle: true }]
          : []),
        ...item.rows.map((row) => ({
          type: 'TextBlock',
          text: `- ${teamsText(row)}`,
          wrap: true,
          spacing: 'None',
        })),
      ],
    });
  }
  if (message.lines?.length) {
    body.push({
      type: 'TextBlock',
      text: `**${tr('Toujours ouvertes')}**\n\n${message.lines.map((l) => `- ${teamsText(l)}`).join('\n')}`,
      wrap: true,
      separator: true,
    });
  }
  const footer = [
    message.more > 0
      ? tr('… et {count} autre(s) vulnérabilité(s).', { count: message.more })
      : null,
    message.appUrl ? `[${tr('Ouvrir TrackCVE')}](${message.appUrl})` : null,
  ].filter(Boolean);
  if (footer.length)
    body.push({ type: 'TextBlock', text: footer.join(' '), wrap: true, separator: true });
  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          msteams: { width: 'Full' },
          body,
        },
      },
    ],
  };
}

/** Message de test (bouton « Envoyer un message de test »). */
export function testChatMessage(appUrl?: string, tr: Tr = fr): ChatMessage {
  return {
    title: tr('TrackCVE : message de test'),
    intro: tr('Si vous lisez ce message, TrackCVE peut publier ses alertes dans ce canal. ✅'),
    items: [],
    more: 0,
    appUrl,
    tr,
  };
}

/** Agent HTTP partagé par les webhooks : refuse les adresses interdites (cf. lib/safe-http). */
const webhookAgent = createSafeAgent();

/** Publie un message sur un webhook. L'adresse (secrète) n'apparaît jamais dans les erreurs. */
export async function postToChat(
  channel: ChatChannel,
  webhookUrl: string,
  message: ChatMessage,
): Promise<void> {
  const payload = channel === 'slack' ? toSlack(message) : toTeams(message);
  let response;
  try {
    response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'TrackCVE' },
      body: JSON.stringify(payload),
      dispatcher: webhookAgent,
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    const cause = (error as { cause?: { code?: string } }).cause?.code;
    throw new Error(`webhook injoignable${cause ? ` (${cause})` : ''}`, { cause: error });
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
    throw new Error(`le webhook a répondu ${response.status}${detail ? ` : ${detail}` : ''}`);
  }
  await response.body?.cancel();
}

/** Indice affichable d'une adresse de webhook (hôte + 4 derniers caractères), sans le secret. */
export function webhookHint(url: string): string {
  try {
    return `${new URL(url).host}/…${url.slice(-4)}`;
  } catch {
    return '…';
  }
}
