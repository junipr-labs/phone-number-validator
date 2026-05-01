FROM apify/actor-node:20

COPY package*.json ./

RUN npm install --include=dev \
    && echo "Dependencies installed."

COPY tsconfig.json ./
COPY src/ ./src/
COPY .actor/ ./.actor/

RUN npx tsc && npm prune --omit=dev

COPY README.md ./
CMD ["node", "dist/main.js"]
