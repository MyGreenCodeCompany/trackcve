/**
 * Contenu des mails (HTML + texte brut).
 *
 * Mise en forme volontairement simple (tableaux et styles en ligne), lisible
 * dans tous les clients mail. Tout texte venant de l'extérieur est échappé.
 * Langue : paramètre `tr` (réglage système « langue des notifications »), français par défaut.
 */
import { fr, type Tr } from '../../i18n/notifications.js';
import { groupByVulnerability } from './alert-level.js';

/** Une correspondance à présenter dans un mail. */
export interface MailFinding {
  vulnerabilityId: string;
  summary: string | null;
  cvssScore: number | null;
  aliases: string[];
  projectName: string;
  packageName: string;
  version: string;
  fixedVersion: string | null;
  isDirect: boolean;
  isDev: boolean;
  /** Exploitée activement (catalogue KEV de la CISA). */
  isKev?: boolean;
  /** Probabilité d'exploitation dans les 30 jours (0 à 1, FIRST.org). */
  epssScore?: number | null;
}

export interface RenderedMail {
  subject: string;
  html: string;
  text: string;
}

/** Échappe une valeur avant de l'insérer dans du HTML. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

const formatScore = (score: number | null, tr: Tr) =>
  score === null ? tr('non notée') : score.toFixed(1);

function scoreColor(score: number | null): string {
  if (score === null) return '#6b7280';
  if (score >= 9) return '#b91c1c';
  if (score >= 7) return '#ea580c';
  if (score >= 4) return '#ca8a04';
  return '#65a30d';
}

/** Précision affichée à côté du paquet : dépendance de dev, transitive. */
function dependencyNote(finding: MailFinding, tr: Tr): string {
  const notes = [finding.isDev ? 'dev' : null, finding.isDirect ? null : tr('transitive')].filter(
    Boolean,
  );
  return notes.length ? ` (${notes.join(', ')})` : '';
}

/** Lien vers la fiche publique de la vulnérabilité. */
const osvLink = (id: string) => `https://osv.dev/vulnerability/${encodeURIComponent(id)}`;

/** Gabarit commun : titre, introduction, contenu, pied de page. */
function layout(
  title: string,
  intro: string,
  body: string,
  appUrl: string | undefined,
  tr: Tr,
): string {
  const footer = appUrl
    ? `<a href="${escapeHtml(appUrl)}" style="color:#2563eb">${tr('Ouvrir TrackCVE')}</a> · `
    : '';
  return `<!doctype html>
<html lang="${tr('fr')}"><body style="margin:0;padding:24px;background:#f9fafb;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#1f2937">
<div style="max-width:760px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:8px;padding:24px">
<h1 style="font-size:20px;margin:0 0 8px">${escapeHtml(title)}</h1>
<p style="margin:0 0 16px;color:#4b5563">${escapeHtml(intro)}</p>
${body}
<p style="margin-top:24px;font-size:12px;color:#6b7280">${footer}${tr("Mail envoyé par TrackCVE. Les seuils et fréquences d'envoi se règlent dans l'écran « Alertes ».")}</p>
</div></body></html>`;
}

/** Un bloc par vulnérabilité, avec le tableau des projets touchés. */
function vulnerabilityBlocks(findings: MailFinding[], tr: Tr): { html: string; text: string } {
  const html: string[] = [];
  const text: string[] = [];
  // Les failles exploitées activement d'abord, puis par score.
  const groups = [...groupByVulnerability(findings).values()].sort(
    (a, b) =>
      Number(b[0]!.isKev ?? false) - Number(a[0]!.isKev ?? false) ||
      (b[0]!.cvssScore ?? 5) - (a[0]!.cvssScore ?? 5),
  );

  for (const group of groups) {
    const first = group[0]!;
    const projects = new Set(group.map((f) => f.projectName));
    const aliases = first.aliases.length ? ` (${first.aliases.slice(0, 3).join(', ')})` : '';
    const epss = first.epssScore != null ? `EPSS ${(first.epssScore * 100).toFixed(1)} %` : null;
    const rows = group
      .map(
        (f) => `<tr>
<td style="padding:6px 8px;border-top:1px solid #e5e7eb">${escapeHtml(f.projectName)}</td>
<td style="padding:6px 8px;border-top:1px solid #e5e7eb">${escapeHtml(f.packageName)}${escapeHtml(dependencyNote(f, tr))}</td>
<td style="padding:6px 8px;border-top:1px solid #e5e7eb">${escapeHtml(f.version)}</td>
<td style="padding:6px 8px;border-top:1px solid #e5e7eb">${f.fixedVersion ? escapeHtml(f.fixedVersion) : `<em>${tr('aucune pour l’instant')}</em>`}</td>
</tr>`,
      )
      .join('');
    html.push(`<div style="margin:16px 0;padding:12px 16px;border:1px solid #e5e7eb;border-left:4px solid ${scoreColor(first.cvssScore)};border-radius:6px">
<div style="font-size:16px;font-weight:600"><a href="${osvLink(first.vulnerabilityId)}" style="color:#1f2937">${escapeHtml(first.vulnerabilityId)}</a>
<span style="display:inline-block;margin-left:8px;padding:1px 8px;border-radius:999px;background:${scoreColor(first.cvssScore)};color:#fff;font-size:13px">${formatScore(first.cvssScore, tr)}</span>
${first.isKev ? '<span style="display:inline-block;margin-left:6px;padding:1px 8px;border-radius:999px;background:#7f1d1d;color:#fff;font-size:13px">' + tr('Exploitée activement (KEV)') + '</span>' : ''}
${epss ? `<span style="display:inline-block;margin-left:6px;padding:1px 8px;border-radius:999px;border:1px solid #d1d5db;color:#374151;font-size:13px">${epss}</span>` : ''}</div>
<div style="color:#6b7280;font-size:13px">${escapeHtml(aliases)}</div>
${first.summary ? `<p style="margin:8px 0">${escapeHtml(first.summary)}</p>` : ''}
<p style="margin:8px 0;font-size:13px">${tr('{count} projet(s) touché(s) :', { count: projects.size })}</p>
<table style="width:100%;border-collapse:collapse;font-size:13px">
<tr style="text-align:left;color:#6b7280"><th style="padding:6px 8px">${tr('Projet')}</th><th style="padding:6px 8px">${tr('Paquet')}</th><th style="padding:6px 8px">${tr('Version')}</th><th style="padding:6px 8px">${tr('Version corrigée')}</th></tr>
${rows}
</table></div>`);

    text.push(
      `${first.vulnerabilityId}${aliases} · score ${formatScore(first.cvssScore, tr)}${first.isKev ? ` · ${tr('EXPLOITÉE ACTIVEMENT (KEV)')}` : ''}${epss ? ` · ${epss}` : ''}`,
      first.summary ?? '',
      ...group.map(
        (f) =>
          `  - ${f.projectName} : ${f.packageName}${dependencyNote(f, tr)} ${f.version} → ${f.fixedVersion ?? tr('pas encore de correctif')}`,
      ),
      osvLink(first.vulnerabilityId),
      '',
    );
  }
  return { html: html.join('\n'), text: text.join('\n') };
}

const countVulns = (findings: MailFinding[]) =>
  new Set(findings.map((f) => f.vulnerabilityId)).size;
const countProjects = (findings: MailFinding[]) => new Set(findings.map((f) => f.projectName)).size;

/** Mail immédiat : vulnérabilités critiques sur des dépendances directes de production. */
export function renderImmediateMail(
  findings: MailFinding[],
  appUrl?: string,
  tr: Tr = fr,
): RenderedMail {
  const vulns = countVulns(findings);
  const projects = countProjects(findings);
  const subject =
    vulns === 1
      ? tr('[TrackCVE] Critique : {id} touche {projects} projet(s)', {
          id: findings[0]!.vulnerabilityId,
          projects,
        })
      : tr('[TrackCVE] {vulns} vulnérabilités critiques touchent {projects} projet(s)', {
          vulns,
          projects,
        });
  const exploited = countVulns(findings.filter((f) => f.isKev));
  const intro = exploited
    ? tr(
        "{vulns} vulnérabilité(s) critique(s), dont {exploited} exploitée(s) activement, viennent d'être détectées dans vos projets. À corriger en priorité.",
        { vulns, exploited },
      )
    : tr(
        "{vulns} vulnérabilité(s) critique(s) viennent d'être détectées dans vos projets. À corriger en priorité.",
        { vulns },
      );
  const blocks = vulnerabilityBlocks(findings, tr);
  return {
    subject,
    html: layout(tr('Vulnérabilités critiques détectées'), intro, blocks.html, appUrl, tr),
    text: `${intro}\n\n${blocks.text}`,
  };
}

/** Récapitulatif quotidien : nouvelles vulnérabilités élevées (et non notées). */
export function renderDailyDigest(
  findings: MailFinding[],
  dateLabel: string,
  appUrl?: string,
  tr: Tr = fr,
): RenderedMail {
  const vulns = countVulns(findings);
  const intro = tr(
    '{vulns} nouvelle(s) vulnérabilité(s) élevée(s) ou non notée(s) depuis le dernier récapitulatif.',
    { vulns },
  );
  const blocks = vulnerabilityBlocks(findings, tr);
  return {
    subject: tr('[TrackCVE] Récapitulatif du {date} : {vulns} nouvelle(s) vulnérabilité(s)', {
      date: dateLabel,
      vulns,
    }),
    html: layout(
      tr('Récapitulatif du {date}', { date: dateLabel }),
      intro,
      blocks.html,
      appUrl,
      tr,
    ),
    text: `${intro}\n\n${blocks.text}`,
  };
}

/** Résumé d'une vulnérabilité encore ouverte, pour le rappel du bilan mensuel. */
export interface OpenVulnerabilitySummary {
  vulnerabilityId: string;
  cvssScore: number | null;
  projects: string[];
}

/** Bilan mensuel : nouvelles vulnérabilités faibles/moyennes + rappel de tout ce qui reste ouvert. */
export function renderMonthlyDigest(
  findings: MailFinding[],
  stillOpen: OpenVulnerabilitySummary[],
  monthLabel: string,
  appUrl?: string,
  tr: Tr = fr,
): RenderedMail {
  const vulns = countVulns(findings);
  const intro = tr(
    '{vulns} nouvelle(s) vulnérabilité(s) de gravité moyenne ou faible ce mois-ci, et {open} vulnérabilité(s) encore ouverte(s) au total.',
    { vulns, open: stillOpen.length },
  );
  const blocks = vulnerabilityBlocks(findings, tr);
  const reminderRows = stillOpen
    .map(
      (
        v,
      ) => `<tr><td style="padding:4px 8px;border-top:1px solid #e5e7eb"><a href="${osvLink(v.vulnerabilityId)}">${escapeHtml(v.vulnerabilityId)}</a></td>
<td style="padding:4px 8px;border-top:1px solid #e5e7eb">${formatScore(v.cvssScore, tr)}</td>
<td style="padding:4px 8px;border-top:1px solid #e5e7eb">${escapeHtml(v.projects.join(', '))}</td></tr>`,
    )
    .join('');
  const reminder = stillOpen.length
    ? `<h2 style="font-size:16px;margin-top:24px">${tr('Toujours ouvertes')}</h2>
<table style="width:100%;border-collapse:collapse;font-size:13px">
<tr style="text-align:left;color:#6b7280"><th style="padding:4px 8px">${tr('Vulnérabilité')}</th><th style="padding:4px 8px">Score</th><th style="padding:4px 8px">${tr('Projets')}</th></tr>
${reminderRows}</table>`
    : '';
  const newSection = vulns
    ? `<h2 style="font-size:16px">${tr('Nouvelles ce mois-ci')}</h2>${blocks.html}`
    : '';
  return {
    subject: tr('[TrackCVE] Bilan mensuel de {month}', { month: monthLabel }),
    html: layout(
      tr('Bilan mensuel de {month}', { month: monthLabel }),
      intro,
      newSection + reminder,
      appUrl,
      tr,
    ),
    text: [
      intro,
      '',
      vulns ? `${tr('NOUVELLES CE MOIS-CI')}\n\n${blocks.text}` : '',
      stillOpen.length ? tr('TOUJOURS OUVERTES') : '',
      ...stillOpen.map(
        (v) =>
          `  - ${v.vulnerabilityId} (${formatScore(v.cvssScore, tr)}) : ${v.projects.join(', ')}`,
      ),
    ].join('\n'),
  };
}

/** Mail de test (écrans « Serveur mail » et « Alertes »). */
export function renderTestMail(appUrl?: string, tr: Tr = fr): RenderedMail {
  const intro = tr('Si vous lisez ce message, TrackCVE peut vous envoyer ses alertes.');
  return {
    subject: tr('[TrackCVE] Mail de test'),
    html: layout(
      tr('Mail de test'),
      intro,
      `<p>${tr('Configuration SMTP valide.')} ✅</p>`,
      appUrl,
      tr,
    ),
    text: `${intro}\n${tr('Configuration SMTP valide.')}`,
  };
}

/** Avertissement sur un jeton (GitLab ou GitHub) qui expire bientôt, a expiré ou a été révoqué. */
export function renderTokenWarning(
  label: string,
  baseUrl: string,
  message: string,
  appUrl?: string,
  provider: 'gitlab' | 'github' = 'gitlab',
  tr: Tr = fr,
): RenderedMail {
  const forge = provider === 'github' ? 'GitHub' : 'GitLab';
  const rights =
    provider === 'github'
      ? tr('jeton à accès précis avec Contents en lecture, ou jeton classic avec le scope repo')
      : 'scope read_api';
  const intro = tr(
    'La connexion {forge} « {label} » ({baseUrl}) demande votre attention : {message}',
    { forge, label, baseUrl, message },
  );
  return {
    subject: tr('[TrackCVE] Jeton {forge} « {label} » : action requise', { forge, label }),
    html: layout(
      tr('Jeton {forge} à renouveler', { forge }),
      intro,
      `<p>${escapeHtml(
        tr(
          'Créez un nouveau jeton ({rights}, avec une date d’expiration) puis remplacez-le dans l’écran « Connexions ». Les projets suivis sont conservés.',
          { rights },
        ),
      )}</p>`,
      appUrl,
      tr,
    ),
    text: `${intro}\n\n${tr("Créez un nouveau jeton ({rights}) puis remplacez-le dans l'écran « Connexions ».", { rights })}`,
  };
}
