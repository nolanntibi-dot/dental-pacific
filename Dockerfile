# Dental Pacific — image de production.
# node:sqlite (module natif utilisé par src/db/index.js) demande Node >= 22.5.
FROM node:22-slim

WORKDIR /app

# Les dépendances d'abord : le cache Docker évite de les réinstaller à chaque
# changement de code.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

ENV NODE_ENV=production
EXPOSE 3000

# Amorce la base si elle est absente (seed.js sans --reset est idempotent :
# il complète, il n'écrase jamais), puis démarre le serveur.
CMD ["npm", "run", "start:prod"]
