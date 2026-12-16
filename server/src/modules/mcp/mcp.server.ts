/**
 * Serveur MCP (Model Context Protocol) : un LLM pilote TrackCVE avec les droits d'un utilisateur.
 *
 * Chaque outil réutilise les services de l'application avec le compte du jeton :
 * il ne voit que les projets et serveurs de ce compte (et ceux partagés avec lui), et
 * les actions réservées au propriétaire (ignorer / marquer corrigée) le restent.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { errorMessage } from '../../lib/http-error.js';
import {
  repositoryAccess,
  repositoryOfFinding,
  requireRepositoryOwner,
  visibleRepositoryIds,
} from '../access/access.service.js';
import { DEFAULT_THRESHOLDS } from '../alerts/alert-level.js';
import { getAlertSettings, thresholdsOf } from '../alerts/alert-settings.service.js';
import type { User } from '../auth/auth.service.js';
import { getDashboardSummary } from '../dashboard/dashboard.service.js';
import { listRuntimes } from '../enrichment/health.views.js';
import { listFindings, updateFindingStatus } from '../findings/findings.service.js';
import {
  getRepository,
  listManifestFiles,
  listRepositories,
} from '../repositories/repositories.service.js';

/** Réponse d'un outil : le résultat en JSON (lisible par le modèle). */
const json = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value, null, 1) }],
});

/** Exécute un outil ; une erreur (droits, introuvable…) devient un message pour le modèle. */
async function safely(action: () => Promise<unknown>) {
  try {
    return json(await action());
  } catch (error) {
    return { content: [{ type: 'text' as const, text: errorMessage(error) }], isError: true };
  }
}

const page = z.number().int().min(1).default(1).describe('Page (à partir de 1)');
const pageSize = z
  .number()
  .int()
  .min(1)
  .max(100)
  .default(20)
  .describe('Éléments par page (100 au plus)');

export function buildMcpServer(ctx: AppContext, user: User): McpServer {
  const { db } = ctx;
  const server = new McpServer(
    { name: 'trackcve', version: '1.0.0' },
    {
      instructions:
        "TrackCVE suit les vulnérabilités (CVE) des dépendances des projets GitLab / GitHub et des paquets des serveurs de l'utilisateur. Commencez par get_dashboard ou list_projects ; list_vulnerabilities filtre par projet, fichier, gravité et statut.",
    },
  );
  const visible = () => visibleRepositoryIds(db, user.id);

  server.registerTool(
    'get_dashboard',
    {
      title: 'Tableau de bord',
      description:
        'Vue d’ensemble : CVE ouvertes par gravité, projets et serveurs touchés, note moyenne, dernières vulnérabilités, classement des projets et serveurs les moins sûrs.',
      annotations: { readOnlyHint: true },
    },
    () => safely(async () => getDashboardSummary(db, await visible())),
  );

  server.registerTool(
    'list_projects',
    {
      title: 'Projets et serveurs',
      description:
        'Liste les projets (dépôts GitLab / GitHub) ou les serveurs visibles, avec leur note de sécurité (A à E) et le nombre de vulnérabilités ouvertes.',
      inputSchema: {
        kind: z.enum(['project', 'server']).default('project').describe('project ou server'),
        search: z.string().max(200).optional().describe('Partie du nom'),
        tracked: z
          .boolean()
          .optional()
          .describe('Seulement les projets suivis (true) ou non suivis (false)'),
        page,
        pageSize,
      },
      annotations: { readOnlyHint: true },
    },
    ({ kind, search, tracked, page, pageSize }) =>
      safely(async () =>
        listRepositories(
          db,
          user.id,
          await visible(),
          { kind, search, tracked },
          { page, pageSize },
        ),
      ),
  );

  server.registerTool(
    'get_project',
    {
      title: 'Détail d’un projet ou serveur',
      description:
        'Détail d’un projet ou serveur : note, dernier scan, fichiers de dépendances et images analysés (avec leur identifiant, utilisable comme filtre), runtimes et systèmes en fin de support.',
      inputSchema: { projectId: z.number().int().positive() },
      annotations: { readOnlyHint: true },
    },
    ({ projectId }) =>
      safely(async () => {
        await repositoryAccess(db, user.id, projectId);
        return {
          ...(await getRepository(db, projectId, user.id)),
          files: await listManifestFiles(db, projectId),
          runtimes: await listRuntimes(db, [projectId]),
        };
      }),
  );

  server.registerTool(
    'list_vulnerabilities',
    {
      title: 'Vulnérabilités',
      description:
        'Vulnérabilités trouvées (une ligne = une CVE sur une dépendance d’un projet) : exploitées activement d’abord, puis par score. Chaque ligne a un identifiant (id) utilisable avec set_vulnerability_status.',
      inputSchema: {
        projectId: z.number().int().positive().optional().describe('Un seul projet ou serveur'),
        fileId: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('Un fichier ou une image (voir get_project)'),
        cve: z
          .string()
          .max(100)
          .optional()
          .describe('Identifiant exact, ex. CVE-2024-1234 ou GHSA-…'),
        severity: z.enum(['critical', 'high', 'medium', 'low', 'unscored']).optional(),
        status: z.enum(['open', 'ignored', 'fixed', 'all']).default('open'),
        exploited: z
          .boolean()
          .optional()
          .describe('Seulement les CVE exploitées activement (catalogue KEV)'),
        search: z.string().max(200).optional().describe('CVE, paquet ou mot du résumé'),
        page,
        pageSize,
      },
      annotations: { readOnlyHint: true },
    },
    (input) =>
      safely(async () => {
        const settings = await getAlertSettings(db, user.id);
        return listFindings(
          db,
          user.id,
          await visible(),
          {
            repositoryId: input.projectId,
            manifestFileId: input.fileId,
            vulnerabilityId: input.cve,
            severity: input.severity,
            status: input.status,
            exploited: input.exploited,
            search: input.search,
          },
          { page: input.page, pageSize: input.pageSize },
          settings ? thresholdsOf(settings) : DEFAULT_THRESHOLDS,
          { order: 'asc' }, // ordre par défaut : exploitées, puis score, puis EPSS
        );
      }),
  );

  server.registerTool(
    'rescan_project',
    {
      title: 'Relancer un scan',
      description:
        'Relance tout de suite le scan d’un projet suivi (ou la ré-analyse d’un serveur). Le résultat arrive en général en moins d’une minute : rappelez get_project ensuite.',
      inputSchema: { projectId: z.number().int().positive() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    ({ projectId }) =>
      safely(async () => {
        await repositoryAccess(db, user.id, projectId);
        const repo = await getRepository(db, projectId, user.id);
        if (!repo.isTracked)
          throw new Error('Ce projet n’est pas suivi : suivez-le d’abord dans TrackCVE.');
        await ctx.jobs.enqueueScan(projectId, { force: true });
        return { queued: true, project: repo.fullName };
      }),
  );

  server.registerTool(
    'set_vulnerability_status',
    {
      title: 'Ignorer, marquer corrigée ou rouvrir',
      description:
        'Change le statut d’une vulnérabilité (id donné par list_vulnerabilities) : ignored (avec une raison obligatoire), fixed, ou open pour la rouvrir. Réservé au propriétaire du projet.',
      inputSchema: {
        id: z.number().int().positive(),
        status: z.enum(['open', 'ignored', 'fixed']),
        reason: z.string().max(1000).optional().describe('Raison, obligatoire pour ignored'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    ({ id, status, reason }) =>
      safely(async () => {
        await requireRepositoryOwner(db, user.id, await repositoryOfFinding(db, id));
        await updateFindingStatus(db, id, status, reason);
        return { id, status };
      }),
  );

  return server;
}
