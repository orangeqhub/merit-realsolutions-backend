# Property Management API

Base URL: `http://localhost:3002/api/v1`

## Authentication

Admin endpoints require:

```
Authorization: Bearer <JWT_TOKEN>
```

Login:

```http
POST /api/admin/auth/login
Content-Type: application/json

{
  "email": "admin@meritrealsolutions.com",
  "password": "Admin@123"
}
```

---

## Admin APIs

### Create Property

```http
POST /api/v1/admin/properties
Authorization: Bearer {{token}}
Content-Type: application/json

{
  "propertyTitle": "Gachibowli Premium Apartment",
  "propertyType": "Residential",
  "category": "Apartment",
  "description": "Spacious 3BHK apartment in prime location.",
  "shortDescription": "Premium 3BHK apartment",
  "state": "Telangana",
  "district": "Hyderabad",
  "city": "Gachibowli",
  "locality": "Financial District",
  "address": "Road No. 2, Gachibowli",
  "pincode": "500032",
  "latitude": 17.4401,
  "longitude": 78.3489,
  "price": 12500000,
  "pricePerSqFt": 6750,
  "negotiable": true,
  "totalArea": 1850,
  "builtUpArea": 1650,
  "unit": "Sq.Ft",
  "bedrooms": 3,
  "bathrooms": 3,
  "facing": "East",
  "parking": 2,
  "furnishing": "Semi-Furnished",
  "ownerName": "Ramesh Kumar",
  "ownerPhone": "9876543210",
  "ownerEmail": "owner@example.com",
  "thumbnail": "/uploads/sample-thumb.jpg",
  "bannerImage": "/uploads/sample-banner.jpg",
  "galleryImages": ["/uploads/gallery-1.jpg", "/uploads/gallery-2.jpg"],
  "featuredProperty": true,
  "isPublished": false
}
```

**Defaults on create:**
- `status`: `AVAILABLE`
- `isPublished`: `false`
- `propertyCode`: auto-generated (`PROP-000001`, `PROP-000002`, ...)

**Success (201):**
```json
{
  "success": true,
  "message": "Property created successfully.",
  "data": { "id": 1, "uuid": "...", "propertyCode": "PROP-000001", ... }
}
```

---

### List Properties (Admin)

```http
GET /api/v1/admin/properties?page=1&pageSize=12&search=gachibowli&status=AVAILABLE&published=true&featured=true
Authorization: Bearer {{token}}
```

**Query params:**
| Param | Description |
|-------|-------------|
| page | Page number |
| pageSize | Items per page (max 100) |
| search | Search title, code, city |
| propertyType | Residential, Commercial, Agricultural, Plot |
| category | Apartment, Villa, Open Plot, etc. |
| status | AVAILABLE, RESERVED, SOLD, INACTIVE |
| published | true / false |
| featured | true / false |
| city | City filter |

---

### Get Property by ID (Admin)

```http
GET /api/v1/admin/properties/1
Authorization: Bearer {{token}}
```

---

### Update Property

```http
PUT /api/v1/admin/properties/1
Authorization: Bearer {{token}}
Content-Type: application/json

{
  "isPublished": true,
  "featuredProperty": true
}
```

Publishing (`isPublished: true`) makes the property immediately visible on the website when status is `AVAILABLE`.

---

### Delete Property (Soft Delete)

```http
DELETE /api/v1/admin/properties/1
Authorization: Bearer {{token}}
```

---

## Website APIs (Public)

### List Published Properties

```http
GET /api/v1/website/properties?page=1&pageSize=12&type=apartments&search=hyderabad
```

Returns only properties where:
- `isPublished = true`
- `status = AVAILABLE`

---

### Property Details by UUID

```http
GET /api/v1/website/properties/{{uuid}}
```

---

## Multipart Upload (Optional)

```http
POST /api/v1/admin/properties
Authorization: Bearer {{token}}
Content-Type: multipart/form-data

thumbnail: <file>
bannerImage: <file>
galleryImages: <file[]>
propertyTitle: Gachibowli Premium Apartment
propertyType: Residential
category: Apartment
state: Telangana
city: Gachibowli
price: 12500000
```

Uploaded files are stored under `/uploads/` and only paths are saved in PostgreSQL.

---

## Architecture

```
Route → Controller → Service → Repository → Sequelize → PostgreSQL
```

**Template module files:**
- `models/property.js`
- `repositories/propertyRepository.js`
- `services/propertyService.js`
- `controllers/propertyController.js`
- `validations/propertyValidation.js`
- `routes/v1/admin/properties.js`
- `routes/v1/website/properties.js`
- `migrations/20260712000001-create-properties.js`

---

## End-to-End Flow

1. Admin logs in → receives JWT
2. Admin creates property → saved in PostgreSQL (`isPublished: false`)
3. Admin publishes property → `isPublished: true`
4. Website calls `GET /api/v1/website/properties` → property appears in listing
5. Website opens `GET /api/v1/website/properties/:uuid` → full details shown

No duplicate data. Website and Admin use the same PostgreSQL database.
