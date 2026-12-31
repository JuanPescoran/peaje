FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
WORKDIR /app
COPY package.json ./
COPY src src
COPY ejemplo ejemplo
COPY scripts scripts
RUN chmod -R a=rX /app && mkdir /datos && chown node:node /datos
ENV PEAJE_HOST=0.0.0.0 PEAJE_DATOS=/datos
USER node
CMD ["node", "src/main.ts"]
