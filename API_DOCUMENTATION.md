# Merit Real Solutions Backend — API Documentation

Base URL: `http://localhost:3002`  
API Prefix: `/api`  
Static Files: `/uploads/<filename>`

---

## Response Format

### Success
```json
{
  "success": true,
  "message": "Description of the result",
  "data": {}
}
```

### Error
```json
{
  "success": false,
  "message": "Description of the error",
  "errors": [
    { "field": "email", "message": "Must be a valid email address." }
  ]
}
```

---

## Authentication

All protected routes require:

```
Authorization: Bearer <JWT_TOKEN>
```

JWT payload contains: `id`, `email`, `role`  
Token expiry: **24 hours**

Refresh tokens are **not implemented yet**. `POST .../auth/refresh` returns `401`.

---

## Route Groups

| Group | Prefix | Purpose |
|-------|--------|---------|
| Admin | `/api/admin` | ERP admin panel |
| Website | `/api/website` | Public website APIs |
| Partner | `/api/partner` | Channel partner portal |
| Customer | `/api/customer` | Customer portal |

---

## Admin APIs

### POST /api/admin/auth/login

Authenticate an admin user.

**Access:** Public

**Request Body:**
```json
{
  "email": "admin@meritrealsolutions.com",
  "password": "Admin@123"
}
```

**Success Response (200):**
```json
{
  "success": true,
  "message": "Login successful.",
  "data": {
    "token": "<jwt>",
    "user": {
      "id": 1,
      "name": "System Administrator",
      "email": "admin@meritrealsolutions.com",
      "mobile": "+910000000000",
      "role": "ADMIN",
      "status": "ACTIVE"
    }
  }
}
```

**Error Responses:**
- `400` — Validation failed
- `401` — Invalid credentials
- `403` — Account inactive

---

### GET /api/admin/auth/me

Get the authenticated admin profile.

**Access:** Protected (ADMIN role)

**Headers:**
```
Authorization: Bearer <token>
```

**Success Response (200):**
```json
{
  "success": true,
  "message": "Profile retrieved successfully.",
  "data": {
    "id": 1,
    "name": "System Administrator",
    "email": "admin@meritrealsolutions.com",
    "mobile": "+910000000000",
    "role": "ADMIN",
    "status": "ACTIVE",
    "createdAt": "2026-07-11T00:00:00.000Z",
    "updatedAt": "2026-07-11T00:00:00.000Z"
  }
}
```

---

### POST /api/admin/auth/logout

Logout the current admin session (stateless — client removes token).

**Access:** Protected (ADMIN role)

**Success Response (200):**
```json
{
  "success": true,
  "message": "Logged out successfully.",
  "data": {}
}
```

---

### POST /api/admin/auth/refresh

Placeholder for future refresh token support.

**Access:** Public

**Response (401):**
```json
{
  "success": false,
  "message": "Refresh tokens not supported yet. Please log in again.",
  "errors": []
}
```

---

## Sales Portal APIs

### POST /api/sales/auth/login
Allowed roles: `AREA_BUSINESS_PARTNER`, `AREA_BUSINESS_COORDINATOR`, `AREA_BUSINESS_EXECUTIVE`

Legacy alias: `POST /api/partner/auth/login`

### GET /api/sales/auth/me
Protected — sales roles above

### POST /api/sales/auth/logout
Protected — sales roles above

### GET /api/sales/health
Public health check

### Sales CRM (portal)
- `GET /api/sales/crm/dashboard`
- `GET /api/sales/crm/notifications`

Legacy alias: `/api/partner/crm/*` redirects to `/api/sales/crm/*`

### Admin Sales CRM
Base: `/api/v1/admin/sales-crm`

---

## Customer APIs

### POST /api/customer/auth/login
Allowed roles: `CUSTOMER`

### GET /api/customer/auth/me
Protected — `CUSTOMER`

### POST /api/customer/auth/logout
Protected — `CUSTOMER`

### GET /api/customer/health
Public health check

---

## Website APIs

### GET /api/website/health

Public health check for the website API layer.

**Success Response (200):**
```json
{
  "success": true,
  "message": "Merit Real Solutions website API is running.",
  "data": {
    "service": "website",
    "status": "ok"
  }
}
```

---

## User Model

| Field | Type | Notes |
|-------|------|-------|
| id | INTEGER | Primary key, auto-increment |
| employeeCode | STRING | Unique (ABP/ABC/ABE) |
| name | STRING | Required |
| email | STRING | Optional, unique |
| mobile | STRING | Optional |
| username | STRING | Required, unique |
| password | STRING | Bcrypt hashed |
| role | ENUM | ADMIN, AREA_BUSINESS_PARTNER, AREA_BUSINESS_COORDINATOR, AREA_BUSINESS_EXECUTIVE, CUSTOMER |
| managerId | INTEGER | Hierarchy FK |
| createdBy | INTEGER | Creator FK |
| areaId | INTEGER | Optional |
| status | ENUM | ACTIVE, INACTIVE, LOCKED, SUSPENDED |
| mustChangePassword | BOOLEAN | Force password change |
| createdAt | DATE | Auto |
| updatedAt | DATE | Auto |

---

## Database Setup

No automatic schema creation on server start.

```bash
npm install
cp .env.example .env
# Configure PostgreSQL credentials in .env
npm run migrate
npm run seed
npm run dev
```

### Default Admin (from seeder)

| Field | Value |
|-------|-------|
| Email | admin@meritrealsolutions.com |
| Password | Admin@123 |
| Role | ADMIN |
| Status | ACTIVE |

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| PORT | 3002 | HTTP server port |
| NODE_ENV | development | Environment |
| JWT_SECRET | — | JWT signing secret |
| DB_HOST | localhost | PostgreSQL host |
| DB_PORT | 5433 | PostgreSQL port |
| DB_USER | postgres | Database user |
| DB_PASSWORD | — | Database password |
| DB_NAME | meritrealsolutions_test | Database name |
