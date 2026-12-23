/**
 * Tâches de fond, avec pg-boss (file de jobs stockée dans PostgreSQL : pas de Redis à ajouter).
 *
 * Files :
 * - `scan-repository` : scan d'un dépôt (concurrence bornée, nouvelles tentatives) ;
 * - `sync-all`        : chaque nuit, demande le scan de tous les dépôts suivis
 *                       (seuls ceux dont le code a changé sont relus) ;
 * - `match-all`       : toutes les 6 heures, re-vérifie tout l'inventaire sur OSV.dev
 *                       (une vulnérabilité peut être publiée sur une vieille dépendance) ;
 * - `enrich-daily`    : chaque nuit, rafraîchit EPSS, le catalogue KEV, l'état des paquets
 *                       (dépréciés, abandonnés) et les fins de support des runtimes ;
 * - `alerts-tick`     : toutes les 5 minutes, envoie les alertes dues.
 *
 * Les horaires sont en UTC. Les heures d'envoi des récapitulatifs, elles, suivent le
 * fuseau réglé dans l'écran « Alertes ».
 */
import { PgBoss } from 'pg-boss';
import type { AppContext, JobQueue } from '../../context.js';
import { logger } from '../../logger.js';
import { runAlertsTick, sendImmediateAlerts } from '../alerts/notification.service.js';
import { enrichAfterScan, enrichAll } from '../enrichment/enrichment.service.js';
import { syncRepositories, FORGES } from '../connections/connections.service.js';
import { scanRepository } from '../scans/scan.service.js';
import { matchVulnerabilities } from '../vulnerabilities/matching.service.js';
import { OsvClient } from '../vulnerabilities/osv.client.js';

const QUEUES = {
  scan: 'scan-repository',
  syncAll: 'sync-all',
  matchAll: 'match-all',
  enrichDaily: 'enrich-daily',
  alertsTick: 'alerts-tick',
} as const;

interface ScanJobData {
  repositoryId: number;
  force?: boolean;
}

/** Démarre pg-boss, crée les files, les tâches planifiées et les workers. */
export async function startJobs(
  ctx: Omit<AppContext, 'jobs'>,
): Promise<{ queue: JobQueue; stop: () => Promise<void> }> {
  const boss = new PgBoss({ connectionString: ctx.config.DATABASE_URL, schema: 'pgboss' });
  boss.on('error', (error) => logger.error({ err: error }, 'Erreur pg-boss'));
  await boss.start();

  // « stately » : au plus un job en attente et un en cours par dépôt (clé = id du dépôt),
  // pour ne pas empiler plusieurs scans du même dépôt.
  await boss.createQueue(QUEUES.scan, {
    policy: 'stately',
    retryLimit: 2,
    retryDelay: 60,
    retryBackoff: true,
  });
  // « singleton » : une seule exécution à la fois des tâches globales.
  for (const name of [QUEUES.syncAll, QUEUES.matchAll, QUEUES.enrichDaily, QUEUES.alertsTick]) {
    await boss.createQueue(name, { policy: 'singleton', retryLimit: 1 });
  }

  const queue: JobQueue = {
    async enqueueScan(repositoryId, options = {}) {
      await boss.send(
        QUEUES.scan,
        { repositoryId, force: options.force ?? false } satisfies ScanJobData,
        {
          singletonKey: String(repositoryId),
        },
      );
      // Affiché « en attente » dans l'interface jusqu'au démarrage du scan.
      await ctx
        .db('repositories')
        .where({ id: repositoryId })
        .whereNot({ scan_status: 'running' })
        .update({ scan_status: 'queued', updated_at: ctx.db.fn.now() });
    },
  };
  const fullCtx: AppContext = { ...ctx, jobs: queue };
  const osv = new OsvClient(ctx.config.OSV_API_URL);

  await boss.work<ScanJobData>(
    QUEUES.scan,
    { localConcurrency: ctx.config.SCAN_CONCURRENCY },
    async ([job]) => {
      const result = await scanRepository(fullCtx, job!.data.repositoryId, {
        force: job!.data.force,
      });
      // Une nouvelle vulnérabilité critique part tout de suite, sans attendre le prochain passage.
      // Si d'autres scans sont encore en file, c'est le dernier qui envoie : une CVE présente
      // dans plusieurs projets fait ainsi l'objet d'un seul mail qui les liste tous.
      // (L'envoi ne reprend que ce qui n'a pas encore été envoyé ; le passage `alerts-tick`
      // toutes les 5 minutes sert de filet de sécurité.)
      const otherScanPending = await ctx
        .db('repositories')
        .whereIn('scan_status', ['queued', 'running'])
        .whereNot({ id: job!.data.repositoryId })
        .first('id');
      if (!otherScanPending) await sendImmediateAlerts(fullCtx);
      return result;
    },
  );

  await boss.work(QUEUES.syncAll, async () => {
    // Rafraîchit d'abord la liste des dépôts de chaque connexion valide.
    const connections = await ctx
      .db('git_connections')
      .where({ status: 'ok' })
      .whereIn('provider', FORGES)
      .pluck<number[]>('id');
    for (const id of connections) {
      await syncRepositories(fullCtx, id).catch((error) =>
        logger.warn({ err: error, connectionId: id }, 'Découverte des dépôts impossible'),
      );
    }
    const repositories = await ctx
      .db('repositories')
      .where({ is_tracked: true })
      .pluck<number[]>('id');
    for (const id of repositories) await queue.enqueueScan(id);
    logger.info({ repositories: repositories.length }, 'Scans quotidiens demandés');
  });

  await boss.work(QUEUES.matchAll, async () => {
    const result = await matchVulnerabilities(ctx.db, osv);
    await enrichAfterScan(ctx.db, ctx.config);
    if (result.newFindings) await sendImmediateAlerts(fullCtx);
    return result;
  });

  await boss.work(QUEUES.enrichDaily, async () => {
    await enrichAll(ctx.db, ctx.config);
    // Une CVE entrée dans le catalogue KEV passe en alerte immédiate.
    await sendImmediateAlerts(fullCtx);
  });

  await boss.work(QUEUES.alertsTick, async () => {
    await runAlertsTick(fullCtx);
  });

  await boss.schedule(QUEUES.syncAll, '0 2 * * *');
  await boss.schedule(QUEUES.matchAll, '30 */6 * * *');
  await boss.schedule(QUEUES.enrichDaily, '30 3 * * *');
  await boss.schedule(QUEUES.alertsTick, '*/5 * * * *');

  logger.info('Tâches de fond démarrées');
  return {
    queue,
    stop: () => boss.stop({ graceful: true, timeout: 20_000 }),
  };
}
