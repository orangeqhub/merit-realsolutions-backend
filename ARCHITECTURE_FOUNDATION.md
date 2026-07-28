# Merit Real Solutions Backend — Architecture Foundation

## Reference Project

This backend is built using **Idea_Backend** as the architectural reference only.
No business logic or IDEA-specific modules were copied.

## Engineering Standards Alignment

| Standard | Idea_Backend | Merit Real Solutions | Match |
|----------|--------------|----------------------|-------|
| Layered architecture | Routes → Middleware → Validations → Controllers → Services → Models | Same | Yes |
| Express configuration | helmet, cors, morgan, json parsers | Same + file access logs | Yes |
| Sequelize ORM | PostgreSQL + Sequelize CLI | Same | Yes |
| No auto DB bootstrap | authenticate() only on start | Same — no sequelize.sync() | Yes |
| Migrations | Manual `npm run migrate` | Same | Yes |
| Seeders | Manual `npm run seed` | Same | Yes |
| JWT auth | Bearer token, 24h expiry | Same + role in payload | Yes |
| Password hashing | bcryptjs via model hook | Same | Yes |
| Validation | express-validator, separate files | Same | Yes |
| Thin controllers | Delegate to services | Same | Yes |
| Response format | success/message/data/errors | Same | Yes |
| Error handling | Centralized 404 + error handler | Same (extracted middleware) | Yes |
| File uploads | multer → uploads/ | Same utility pattern | Yes |

## Independence

- Separate project: `meritrealsolutions-backend/`
- Separate database: `meritrealsolutions_test`
- Separate User model with ERP roles (not IDEA Admin model)
- No IDEA business entities (members, chapters, events, etc.)

## Route Architecture (Improvement over Idea_Backend)

Idea_Backend uses `/api/public` and `/api/admin`.

Merit Real Solutions uses four route groups from day one:

```
/api/admin     → Admin ERP panel
/api/website   → Public website
/api/partner   → Channel partner portal
/api/customer  → Customer portal
```

All groups share: models, services, middleware, database, and auth patterns.
Each group has its own route file and role-scoped authentication.

## Automatic Bootstrap — Confirmation

**NOT USED.** Server startup only calls `sequelize.authenticate()`.

The following are never called during `npm start` or `npm run dev`:

- `sequelize.sync()`
- `sequelize.sync({ alter: true })`
- `sequelize.sync({ force: true })`

Schema and seed data require manual CLI commands.

## Folder Structure

```
meritrealsolutions-backend/
├── server.js
├── app.js
├── package.json
├── .sequelizerc
├── .env.example
├── API_DOCUMENTATION.md
├── ARCHITECTURE_FOUNDATION.md
├── config/
│   └── database.js
├── models/
│   ├── index.js
│   └── user.js
├── controllers/
│   └── authController.js
├── services/
│   └── authService.js
├── routes/
│   ├── index.js
│   ├── admin.js
│   ├── website.js
│   ├── partner.js
│   └── customer.js
├── middleware/
│   ├── auth.js
│   ├── authorize.js
│   └── errorHandler.js
├── validations/
│   └── authValidation.js
├── utils/
│   ├── validateRequest.js
│   └── upload.js
├── migrations/
│   └── 20260711000001-create-users.js
├── seeders/
│   └── 20260711000001-default-admin.js
├── uploads/
└── logs/
```

## Implemented Modules

### Authentication (Phase 1)

- User model with roles: ADMIN, AREA_BUSINESS_PARTNER, AREA_BUSINESS_COORDINATOR, AREA_BUSINESS_EXECUTIVE, CUSTOMER
- JWT middleware (Bearer token)
- Role authorization middleware
- Admin login, profile, logout APIs
- Sales and customer auth route structure (login/me/logout/refresh placeholder)
- Migration for Users table
- Seeder for default admin

### Refresh Tokens

Structure prepared (`POST .../auth/refresh`, `authService.refreshToken()`)
but not implemented — returns 401 until future phase.

## Next Steps

1. Add ERP business modules under appropriate route groups
2. Implement refresh token flow when required
3. Add partner-specific and customer-specific controllers/services
4. Expand website public APIs
