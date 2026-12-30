Only needed when the institute gives its own HTTPS certificate (otherwise Let's Encrypt is used).

Put two files here and never add them to git (this folder is ignored except for this text):
  fullchain.pem   the certificate, followed by the certificates in between (the "chain")
  privkey.pem     the private key

Then set in deploy/server/.env.server:
  TLS_CERT=/etc/nginx/certs/fullchain.pem
  TLS_KEY=/etc/nginx/certs/privkey.pem
