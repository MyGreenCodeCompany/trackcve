# syntax=docker/dockerfile:1
# Image de production de TrackCVE : backend Express + frontend React compilé + osv-scanner.
# Images de base épinglées par empreinte (@sha256:…) : une mise à jour amont ne change rien
# sans relecture. Dependabot (.github/dependabot.yml) propose les nouvelles empreintes.

ARG OSV_SCANNER_VERSION=2.7.1
# Empreintes SHA-256 publiées avec la version (fichier osv-scanner_SHA256SUMS de la release).
# À mettre à jour en même temps que OSV_SCANNER_VERSION.
ARG OSV_SCANNER_SHA256_AMD64=fb7dab19a8bd9bbe5c3189f09d4b7ee1820c9553a23bac202648a56efd2f6ee8
ARG OSV_SCANNER_SHA256_ARM64=983d22fbad9724514e3fcc6acc83b5fa64c5ffa6b0d9f510028f22c1b223ff81

# --- 1. Compilation ---------------------------------------------------------
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS build
WORKDIR /app

# Installation des dépendances d'abord (meilleure utilisation du cache Docker).
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci

COPY . .
# Les fichiers source peuvent arriver en droits restreints (ex. 600) depuis l'hôte :
# on les rend lisibles pour l'utilisateur non-root de l'image finale.
RUN npm run build \
  && npm prune --omit=dev \
  && chmod -R a+rX /app

# --- 2. Image finale --------------------------------------------------------
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS runtime
ARG OSV_SCANNER_VERSION
ARG OSV_SCANNER_SHA256_AMD64
ARG OSV_SCANNER_SHA256_ARM64
ARG TARGETARCH

ENV NODE_ENV=production \
    PORT=3000 \
    WEB_DIST_PATH=/app/web/dist \
    OSV_SCANNER_PATH=/usr/local/bin/osv-scanner

# osv-scanner : binaire officiel publié par Google sur GitHub.
ADD --chmod=755 \
  https://github.com/google/osv-scanner/releases/download/v${OSV_SCANNER_VERSION}/osv-scanner_linux_${TARGETARCH} \
  /usr/local/bin/osv-scanner
# Vérification de l'empreinte : un binaire altéré (téléchargement ou release compromise)
# fait échouer la construction de l'image au lieu d'être exécuté.
RUN case "$TARGETARCH" in \
      amd64) expected="$OSV_SCANNER_SHA256_AMD64" ;; \
      arm64) expected="$OSV_SCANNER_SHA256_ARM64" ;; \
      *) echo "Architecture non prise en charge : $TARGETARCH" >&2; exit 1 ;; \
    esac \
  && echo "$expected  /usr/local/bin/osv-scanner" | sha256sum -c -

WORKDIR /app
COPY --from=build /app/package.json /app/LICENSE ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/server/package.json ./server/
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/web/dist ./web/dist

# Ne jamais exécuter l'application en root.
USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD wget -qO- http://127.0.0.1:3000/api/v1/health || exit 1

CMD ["node", "server/dist/index.js"]
