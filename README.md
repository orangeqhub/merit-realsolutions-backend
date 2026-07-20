# Merit Real Solutions Backend

Production-ready ERP backend API built on Express, PostgreSQL, and Sequelize.

## Quick Start

```bash
npm install
cp .env.example .env
# Edit .env with your PostgreSQL credentials

npm run migrate
npm run seed
npm run dev
```

Server runs at `http://localhost:3002`

## Default Admin

| Field | Value |
|-------|-------|
| Email | admin@meritrealsolutions.com |
| Password | Admin@123 |

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start with nodemon |
| `npm start` | Production start |
| `npm run migrate` | Run database migrations |
| `npm run seed` | Seed default admin |

## API Route Groups

- `/api/admin` — Admin ERP panel
- `/api/website` — Public website APIs
- `/api/partner` — Channel partner portal
- `/api/customer` — Customer portal

## Documentation

- [API_DOCUMENTATION.md](./API_DOCUMENTATION.md)
- [ARCHITECTURE_FOUNDATION.md](./ARCHITECTURE_FOUNDATION.md)

## Related Projects

- **meritrealsolutions-admin** — Admin ERP portal
- **meritrealsolutions-website** — Customer-facing website
