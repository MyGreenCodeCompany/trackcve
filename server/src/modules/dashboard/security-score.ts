/**
 * Note de sécurité d'un projet (cf. cahier des besoins, section 5ter).
 *
 * On part de 100 et on retire des points pour chaque vulnérabilité ouverte.
 * Une vulnérabilité exploitée activement (catalogue KEV) pèse comme une critique,
 * quel que soit son score CVSS.
 * Toutes les valeurs sont regroupées ici pour pouvoir être ajustées facilement.
 */

export type SeverityBucket = 'critical' | 'high' | 'medium' | 'low' | 'unscored';
export type SecurityGrade = 'A' | 'B' | 'C' | 'D' | 'E';

/** Points retirés pour une vulnérabilité ouverte, selon sa gravité. */
export const PENALTIES: Record<SeverityBucket, number> = {
  critical: 25,
  high: 10,
  medium: 3,
  low: 1,
  unscored: 5,
};

/** Coefficient appliqué aux dépendances de dev ou transitives (moins exposées). */
export const INDIRECT_FACTOR = 0.5;

/** Note maximale d'un projet ayant une vulnérabilité critique directe de production. */
export const CRITICAL_CAP = 49;

/** Seuils des lettres, du meilleur au moins bon. */
const GRADES: { min: number; grade: SecurityGrade }[] = [
  { min: 90, grade: 'A' },
  { min: 75, grade: 'B' },
  { min: 50, grade: 'C' },
  { min: 25, grade: 'D' },
  { min: 0, grade: 'E' },
];

/** Vulnérabilité ouverte d'un projet, telle qu'utilisée pour le calcul. */
export interface OpenVulnerability {
  vulnerabilityId: string;
  cvssScore: number | null;
  isDirect: boolean;
  isDev: boolean;
  /** Présente dans le catalogue KEV (exploitée activement). */
  isKev?: boolean;
}

export interface SecurityScore {
  score: number;
  grade: SecurityGrade;
  /** Nombre de CVE par tranche de score CVSS. */
  counts: Record<SeverityBucket, number>;
  /** Nombre de CVE exploitées activement (catalogue KEV). */
  exploited: number;
}

/** Classe un score CVSS dans une tranche de gravité. */
export function severityBucket(cvssScore: number | null): SeverityBucket {
  if (cvssScore === null) return 'unscored';
  if (cvssScore >= 9) return 'critical';
  if (cvssScore >= 7) return 'high';
  if (cvssScore >= 4) return 'medium';
  return 'low';
}

/** Convertit une note sur 100 en lettre. */
export function gradeFor(score: number): SecurityGrade {
  return GRADES.find((g) => score >= g.min)?.grade ?? 'E';
}

/**
 * Calcule la note d'un projet à partir de ses vulnérabilités ouvertes.
 *
 * Une même CVE présente plusieurs fois (plusieurs fichiers de dépendances) n'est
 * comptée qu'une fois : on garde l'occurrence la plus exposée (directe et de production).
 */
export function computeSecurityScore(vulnerabilities: OpenVulnerability[]): SecurityScore {
  // Dédoublonnage par CVE, en gardant l'occurrence la plus exposée.
  const unique = new Map<string, OpenVulnerability>();
  for (const vuln of vulnerabilities) {
    const existing = unique.get(vuln.vulnerabilityId);
    if (!existing || (isProductionDirect(vuln) && !isProductionDirect(existing))) {
      unique.set(vuln.vulnerabilityId, vuln);
    }
  }

  const counts: Record<SeverityBucket, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    unscored: 0,
  };
  let penalty = 0;
  let exploited = 0;
  let hasDirectCritical = false;

  for (const vuln of unique.values()) {
    const bucket = severityBucket(vuln.cvssScore);
    counts[bucket] += 1;
    if (vuln.isKev) exploited += 1;
    // Exploitée activement : pénalité d'une critique.
    const weight = vuln.isKev ? 'critical' : bucket;
    const factor = isProductionDirect(vuln) ? 1 : INDIRECT_FACTOR;
    penalty += PENALTIES[weight] * factor;
    if (weight === 'critical' && isProductionDirect(vuln)) hasDirectCritical = true;
  }

  let score = Math.max(0, Math.round(100 - penalty));
  if (hasDirectCritical) score = Math.min(score, CRITICAL_CAP);

  return { score, grade: gradeFor(score), counts, exploited };
}

function isProductionDirect(vuln: OpenVulnerability): boolean {
  return vuln.isDirect && !vuln.isDev;
}

/**
 * Trie les projets du moins sûr au plus sûr.
 * À note égale : le plus de critiques d'abord, puis le plus d'élevées.
 */
export function compareWorstFirst(a: SecurityScore, b: SecurityScore): number {
  return (
    a.score - b.score ||
    b.exploited - a.exploited ||
    b.counts.critical - a.counts.critical ||
    b.counts.high - a.counts.high
  );
}
