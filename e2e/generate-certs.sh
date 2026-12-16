#!/bin/sh
# Crée une autorité de certification de test et un certificat pour « mock-gitlab ».
# Le certificat de l'autorité (certs/ca.pem) est celui à coller dans la connexion TrackCVE.
set -eu
cd "$(dirname "$0")"
mkdir -p certs
cd certs
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=TrackCVE e2e CA" \
  -keyout ca-key.pem -out ca.pem 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj "/CN=mock-gitlab" \
  -keyout server-key.pem -out server.csr 2>/dev/null
printf 'subjectAltName=DNS:mock-gitlab,DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\n' > ext.cnf
openssl x509 -req -in server.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial -days 30 \
  -extfile ext.cnf -out server.pem 2>/dev/null
rm -f server.csr ext.cnf ca.srl
# Lisibles par l'utilisateur non-root du conteneur (certificats de test uniquement).
chmod 644 ./*.pem
echo "Certificats créés dans e2e/certs (autorité : e2e/certs/ca.pem)"
