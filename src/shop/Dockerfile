FROM node:22-alpine
WORKDIR /srv/shop
COPY server.mjs stripe.mjs native.mjs private.mjs recovery.mjs ./
USER node
ENV PORT=8080
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok ? 0 : 1)).catch(()=>process.exit(1))"]
CMD ["node", "server.mjs"]
