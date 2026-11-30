# Low-cost AWS deployment

This deployment path runs the complete Bookly Docker Compose stack on one small
Ubuntu EC2 instance. MongoDB and Redis stay on the instance in named Docker
volumes, so there is no separate database, cache, Kubernetes cluster, load
balancer, or per-service compute charge.

## Recommended footprint

- EC2: `t3.small` (2 vCPU, 2 GiB RAM)
- Root EBS: 20 GiB gp3
- Security group: inbound TCP `80` and `443` only; no public SSH
- Compose: one booking replica
- Payments: mock mode by default; Razorpay test mode can be enabled at launch

The instance builds the images at first boot. The bootstrap script creates
`JWT_SECRET` and `INTERNAL_GATEWAY_SECRET` with `openssl rand -hex 32` and
stores them only in `/opt/bookly/.env` with mode `600`.

## User data

Use `bootstrap.sh` as EC2 user data and provide these two shell variables in the
user-data wrapper without committing them:

```bash
export BOOKLY_ADMIN_PASSWORD='replace-with-the-admin-password'
export BOOKLY_ADMIN_EMAIL='admin@bookly.dev'
export BOOKLY_PAYMENT_PROVIDER='mock'
# For Razorpay test checkout, also export the three Razorpay variables below.
# export BOOKLY_PAYMENT_PROVIDER='razorpay'
# export BOOKLY_RAZORPAY_KEY_ID='rzp_test_...'
# export BOOKLY_RAZORPAY_KEY_SECRET='...'
# export BOOKLY_RAZORPAY_WEBHOOK_SECRET='...'
curl --fail --silent --show-error \
  https://raw.githubusercontent.com/UtkarshWoc/Bookly/main/aws/ec2/bootstrap.sh \
  -o /root/bookly-bootstrap.sh
chmod 700 /root/bookly-bootstrap.sh
bash /root/bookly-bootstrap.sh
```

The deployment automation can inline these values into user data at launch.
The repository never contains the admin password or generated secrets.

## Verification

After the instance becomes `running`, check:

```bash
curl -fsS http://INSTANCE_PUBLIC_IP/api/health
```

Expected response:

```json
{"service":"api-gateway","status":"ok"}
```

The bundled nginx certificate is self-signed until a real domain/certificate is
configured, so use HTTP for the first smoke test. Do not expose port `9090`.
