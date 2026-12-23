/**
 * Création d'un ticket GitLab depuis une vulnérabilité (bouton « Créer un ticket GitLab »).
 *
 * Un seul ticket par vulnérabilité et par projet : il liste toutes les dépendances du
 * projet touchées par cette vulnérabilité, avec la version qui corrige. Son lien est
 * enregistré sur ces correspondances, et le bouton devient « Voir le ticket ».
 *
 * Fonction facultative : elle demande un jeton avec le scope `api` (écriture).
 */
import type { AppContext } from '../../context.js';
import { fr, type Tr } from '../../i18n/notifications.js';
import { HttpError, notFound } from '../../lib/http-error.js';
import { notificationLocale } from '../settings/system-settings.service.js';
import { clientFor, getConnectionRow } from '../connections/connections.service.js';
import { ForgeError as GitLabError } from '../connections/forge.js';

interface IssueSource {
  kind: 'project' | 'server';
  vulnerability_id: string;
  aliases: string[];
  summary: string | null;
  cvss_score: string | null;
  epss_score: string | null;
  kev_added_at: Date | null;
  references: { type: string; url: string }[];
  repository_id: number;
  external_id: string;
  full_name: string;
  connection_id: number;
  issue_url: string | null;
}

interface AffectedDependency {
  name: string;
  version: string | null;
  fixed_version: string | null;
  manifest_path: string | null;
  is_direct: boolean;
  is_dev: boolean;
}

/** Texte du ticket (Markdown GitLab). Exporté pour les tests. */
export function buildIssue(
  source: IssueSource,
  dependencies: AffectedDependency[],
  appUrl?: string,
  tr: Tr = fr,
): { title: string; description: string; labels: string[] } {
  const packages = [...new Set(dependencies.map((d) => d.name))].join(', ');
  const lines = [
    `**${source.vulnerability_id}**${source.aliases.length ? ` (${source.aliases.join(', ')})` : ''}`,
    '',
    source.summary ?? '',
    '',
    tr('- Score CVSS : {score}', { score: source.cvss_score ?? tr('non noté') }),
  ];
  if (source.epss_score !== null) {
    lines.push(
      tr("- Probabilité d'exploitation (EPSS) : {percent} %", {
        percent: (Number(source.epss_score) * 100).toFixed(1),
      }),
    );
  }
  if (source.kev_added_at) {
    lines.push(
      tr('- ⚠️ **Exploitée activement** : inscrite au catalogue KEV de la CISA le {date}', {
        date: source.kev_added_at.toISOString().slice(0, 10),
      }),
    );
  }
  lines.push(
    '',
    tr('### Dépendances concernées'),
    '',
    tr('| Paquet | Version | Corrigée en | Fichier | Type |'),
  );
  lines.push('|---|---|---|---|---|');
  for (const d of dependencies) {
    const kind = `${d.is_direct ? tr('directe') : tr('transitive')}${d.is_dev ? ', dev' : ''}`;
    lines.push(
      `| ${d.name} | ${d.version ?? '?'} | ${d.fixed_version ?? tr('pas encore de correctif')} | ${d.manifest_path ?? ''} | ${kind} |`,
    );
  }
  const fixes = dependencies.filter((d) => d.fixed_version);
  if (fixes.length) {
    lines.push(
      '',
      tr('### À faire'),
      '',
      ...fixes.map((d) =>
        tr('- [ ] Mettre à jour {name} en {version} ou plus', {
          name: d.name,
          version: d.fixed_version!,
        }),
      ),
    );
  }
  const links = [
    `https://osv.dev/vulnerability/${source.vulnerability_id}`,
    ...source.references.map((r) => r.url),
  ].slice(0, 8);
  lines.push('', tr('### Liens'), '', ...links.map((url) => `- ${url}`));
  lines.push(
    '',
    `_${tr('Ticket créé par TrackCVE')}${appUrl ? ` (${appUrl}/vulnerabilites?search=${encodeURIComponent(source.vulnerability_id)})` : ''}._`,
  );
  return {
    title: tr('Sécurité : {id} dans {packages}', { id: source.vulnerability_id, packages }).slice(
      0,
      255,
    ),
    description: lines.join('\n'),
    labels: ['security', 'trackcve'],
  };
}

/** Crée (ou retrouve) le ticket GitLab de la vulnérabilité d'une correspondance. */
export async function createIssueForFinding(
  ctx: AppContext,
  findingId: number,
): Promise<{ url: string; created: boolean }> {
  const source = await ctx
    .db('findings as f')
    .join('dependencies as d', 'd.id', 'f.dependency_id')
    .join('repositories as r', 'r.id', 'd.repository_id')
    .join('vulnerabilities as v', 'v.id', 'f.vulnerability_id')
    .where('f.id', findingId)
    .first<IssueSource | undefined>(
      'v.id as vulnerability_id',
      'v.aliases',
      'v.summary',
      'v.cvss_score',
      'v.epss_score',
      'v.kev_added_at',
      'v.references',
      'r.id as repository_id',
      'r.external_id',
      'r.full_name',
      'r.connection_id',
      'r.kind',
      'f.issue_url',
    );
  if (!source) throw notFound('Correspondance introuvable.');
  if (source.kind === 'server')
    throw new HttpError(400, 'server_no_issue', 'Pas de ticket pour un serveur.');

  // Toutes les correspondances de cette vulnérabilité dans ce projet (un ticket pour toutes).
  const sameIssue = ctx
    .db('findings as f')
    .join('dependencies as d', 'd.id', 'f.dependency_id')
    .where({
      'd.repository_id': source.repository_id,
      'f.vulnerability_id': source.vulnerability_id,
    });

  const existing = await sameIssue
    .clone()
    .whereNotNull('f.issue_url')
    .first<{ issue_url: string } | undefined>('f.issue_url');
  if (existing) return { url: existing.issue_url, created: false };

  const connection = await getConnectionRow(ctx.db, source.connection_id);
  // GitLab : le scope api est nécessaire. GitHub : la forge dit elle-même si le jeton peut.
  if (connection.provider === 'gitlab' && !connection.token_scopes.includes('api')) {
    throw new HttpError(
      403,
      'scope_api_required',
      "Le jeton de cette connexion n'a pas le scope api, nécessaire pour créer un ticket. Remplacez-le dans l'écran Connexions par un jeton avec le scope api (et gardez read_api si vous le souhaitez).",
    );
  }

  const dependencies = await sameIssue
    .clone()
    .leftJoin('manifest_files as m', 'm.id', 'd.manifest_file_id')
    .where('f.status', 'open')
    .whereNull('d.removed_at')
    .orderBy(['d.name', 'd.version'])
    .select<AffectedDependency[]>(
      'd.name',
      'd.version',
      'f.fixed_version',
      'm.path as manifest_path',
      'd.is_direct',
      'd.is_dev',
    );

  const client = clientFor(ctx, connection, { maxRetries: 0 });
  const { tr } = await notificationLocale(ctx.db);
  try {
    const issue = await client.createIssue(
      source.external_id,
      buildIssue(source, dependencies, ctx.config.APP_PUBLIC_URL?.replace(/\/$/, ''), tr),
    );
    await ctx
      .db('findings')
      .whereIn('id', sameIssue.clone().select('f.id'))
      .update({ issue_url: issue.web_url });
    return { url: issue.web_url, created: true };
  } catch (error) {
    if (error instanceof GitLabError)
      throw new HttpError(error.status === 404 ? 404 : 502, `gitlab_${error.kind}`, error.message);
    throw error;
  } finally {
    await client.close();
  }
}
