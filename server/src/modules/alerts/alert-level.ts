/**
 * Règles d'alerte (cf. cahier des besoins, section 5bis).
 *
 * - Critique (score ≥ 9 par défaut) : mail immédiat.
 * - Élevé (7 à 8.9 par défaut) : récapitulatif quotidien, seulement s'il y a du nouveau.
 * - Faible (le reste) : bilan mensuel.
 * - Exploitée activement (catalogue KEV de la CISA) : traitée comme critique, quel que soit
 *   son score CVSS, car une attaque réelle est en cours ailleurs.
 *
 * Les seuils sont réglables par l'utilisateur.
 */

export type AlertLevel = 'critical' | 'high' | 'low';

export interface AlertThresholds {
  /** Score CVSS minimal pour un mail immédiat. */
  criticalMinScore: number;
  /** Score CVSS minimal pour le récapitulatif quotidien. */
  highMinScore: number;
  /** Si vrai, seules les dépendances directes de production déclenchent un mail immédiat. */
  immediateDirectOnly: boolean;
}

export const DEFAULT_THRESHOLDS: AlertThresholds = {
  criticalMinScore: 9.0,
  highMinScore: 7.0,
  immediateDirectOnly: true,
};

/** Rang de chaque niveau : un niveau plus élevé peut déclencher un nouvel envoi. */
export const LEVEL_RANK: Record<AlertLevel, number> = { low: 0, high: 1, critical: 2 };

/** Informations minimales d'une correspondance (dépendance × vulnérabilité). */
export interface FindingForAlert {
  /** Score CVSS, ou null si la vulnérabilité n'est pas encore notée. */
  cvssScore: number | null;
  /** Dépendance déclarée directement par le projet (et non transitive). */
  isDirect: boolean;
  /** Dépendance de développement uniquement. */
  isDev: boolean;
  /** Vulnérabilité présente dans le catalogue KEV (exploitée activement). */
  isKev?: boolean;
}

/** Détermine dans quel envoi (immédiat, quotidien, mensuel) placer une correspondance. */
export function classifyFinding(
  finding: FindingForAlert,
  thresholds: AlertThresholds = DEFAULT_THRESHOLDS,
): AlertLevel {
  const critical =
    finding.isKev === true ||
    (finding.cvssScore !== null && finding.cvssScore >= thresholds.criticalMinScore);
  if (critical) {
    const isProductionDirect = finding.isDirect && !finding.isDev;
    if (thresholds.immediateDirectOnly && !isProductionDirect) return 'high';
    return 'critical';
  }

  // Une vulnérabilité sans score part dans le récap : on ne la rate pas,
  // sans pour autant déclencher une alerte immédiate.
  if (finding.cvssScore === null) return 'high';

  if (finding.cvssScore >= thresholds.highMinScore) return 'high';
  return 'low';
}

/** Correspondance ouverte, avec les niveaux auxquels elle a déjà été notifiée. */
export interface OpenFindingForAlert extends FindingForAlert {
  /** Niveaux des mails déjà envoyés avec succès pour cette correspondance. */
  sentLevels: AlertLevel[];
}

/**
 * Correspondances à envoyer dans un mail du niveau donné.
 *
 * Règle anti-doublon : une correspondance déjà notifiée (quel que soit le mail) n'est
 * jamais renvoyée, sauf si son score a augmenté au point de changer de niveau
 * (ex. une vulnérabilité « non notée » passée dans le récap qui reçoit un score de 9,8).
 */
export function selectPending<T extends OpenFindingForAlert>(
  findings: T[],
  level: AlertLevel,
  thresholds: AlertThresholds = DEFAULT_THRESHOLDS,
): T[] {
  return findings.filter((finding) => {
    if (classifyFinding(finding, thresholds) !== level) return false;
    const highestSent = Math.max(-1, ...finding.sentLevels.map((sent) => LEVEL_RANK[sent]));
    return LEVEL_RANK[level] > highestSent;
  });
}

/**
 * Regroupe les correspondances par vulnérabilité, pour qu'une même CVE touchant
 * plusieurs projets apparaisse une seule fois dans le mail, avec la liste des projets.
 */
export function groupByVulnerability<T extends { vulnerabilityId: string }>(
  findings: T[],
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const finding of findings) {
    const group = groups.get(finding.vulnerabilityId) ?? [];
    group.push(finding);
    groups.set(finding.vulnerabilityId, group);
  }
  return groups;
}
