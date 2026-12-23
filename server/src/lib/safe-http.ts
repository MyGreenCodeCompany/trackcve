/**
 * Requêtes HTTP sortantes vers des adresses choisies par les utilisateurs
 * (instance GitLab / GitHub, registre Docker, webhook Slack / Teams).
 *
 * Protection contre la SSRF (OWASP A01:2025) : TrackCVE refuse de se connecter aux
 * adresses qui ne servent jamais à ces services mais qu'un attaquant pourrait viser
 * depuis le serveur :
 * - lien-local 169.254.0.0/16 et fe80::/10, dont le service de métadonnées des clouds
 *   (169.254.169.254 : identifiants AWS, GCP, Azure…) ;
 * - métadonnées AWS en IPv6 (fd00:ec2::254) et Alibaba Cloud (100.100.100.200) ;
 * - adresses « non spécifiées » (0.0.0.0/8, ::), qui désignent la machine elle-même.
 *
 * Les adresses privées (10.x, 192.168.x…) et localhost restent permises : une instance
 * GitLab interne ou un webhook interne sont des usages normaux de TrackCVE.
 *
 * Le contrôle porte sur l'adresse IP réellement contactée (après résolution DNS), ce qui
 * empêche de le contourner avec un nom de domaine qui pointe vers une adresse interdite.
 */
import dns, { type LookupAddress, type LookupOptions } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { rootCertificates } from 'node:tls';
import { Agent, buildConnector } from 'undici';

const blocked = new BlockList();
blocked.addSubnet('169.254.0.0', 16, 'ipv4');
blocked.addSubnet('0.0.0.0', 8, 'ipv4');
blocked.addAddress('100.100.100.200', 'ipv4');
blocked.addSubnet('fe80::', 10, 'ipv6');
blocked.addAddress('::', 'ipv6');
blocked.addAddress('fd00:ec2::254', 'ipv6');

/** Vrai si TrackCVE refuse de contacter cette adresse IP (y compris ::ffff:169.254.x.x). */
export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (!family) return false;
  return blocked.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

/** Erreur réseau levée pour une adresse interdite (code lisible dans les messages d'erreur). */
function blockedError(host: string, address: string): NodeJS.ErrnoException {
  const error: NodeJS.ErrnoException = new Error(
    `Adresse interdite : ${host} (${address}) n'est pas joignable depuis TrackCVE.`,
  );
  error.code = 'EADDRBLOCKED';
  return error;
}

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/** Résolution DNS qui refuse les noms pointant vers une adresse interdite. */
function guardedLookup(hostname: string, options: LookupOptions, callback: LookupCallback): void {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, []);
    const forbidden = addresses.find((entry) => isBlockedAddress(entry.address));
    if (forbidden) return callback(blockedError(hostname, forbidden.address), []);
    // Même forme de réponse que celle demandée par l'appelant (une adresse ou la liste).
    if (options.all) return callback(null, addresses);
    const [first] = addresses;
    callback(null, first!.address, first!.family);
  });
}

/**
 * Agent HTTP protégé, à passer en `dispatcher` aux appels `fetch` d'undici.
 * `caCertificate` : autorité interne (PEM) ajoutée aux autorités publiques.
 * Pensez à le fermer (`close()`) quand il ne sert plus.
 */
export function createSafeAgent(caCertificate?: string | null): Agent {
  const connector = buildConnector({
    lookup: guardedLookup,
    ...(caCertificate?.trim() ? { ca: [...rootCertificates, caCertificate] } : {}),
  });
  return new Agent({
    connect: (options, callback) => {
      // Une adresse IP écrite dans l'URL ne passe pas par la résolution DNS : contrôle ici.
      if (isBlockedAddress(options.hostname)) {
        callback(blockedError(options.hostname, options.hostname), null);
        return;
      }
      connector(options, callback);
    },
  });
}
