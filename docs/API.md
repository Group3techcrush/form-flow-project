# FormFlow API

Base path: `/api`. In production the API is reached on the same origin as the website, through Nginx (for example `http://<host>/api/...`). Clients must use relative paths.

## Conventions

* All responses, including errors, are JSON (`Content-Type: application/json; charset=utf-8`).
* Every response carries an `X-Request-Id` header. Nginx sets it from `$request_id`. A client may send its own `X-Request-Id` (8 to 128 characters from `A-Z a-z 0-9 . _ -`); anything else is replaced with a generated UUID. Quote this id when reporting a problem; it appears in the server logs.
* Health and version responses send `Cache-Control: no-store`.
* Timestamps are ISO 8601 in UTC, with milliseconds (`2026-12-04T02:51:47.241Z`).

### Error envelope

Every error uses the same shape. `details` is present only for validation errors.

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [{ "field": "email", "message": "Must be a valid email address" }],
    "requestId": "36ddc5b11a7eeb8c4351d54f0a57d61e"
  }
}
```

| Code | HTTP status | When |
|---|---|---|
| `VALIDATION_ERROR` | 400 | A field is missing, has the wrong type, fails a limit or format check, an unknown field is present, or the body is not a JSON object |
| `INVALID_JSON` | 400 | The body is not valid JSON, or is a JSON primitive (for example `"text"`) |
| `UNSUPPORTED_MEDIA_TYPE` | 415 | `Content-Type` is not `application/json`, or the charset or content encoding is unsupported |
| `PAYLOAD_TOO_LARGE` | 413 | The body is larger than 16 kB (backend) or 32 kB (Nginx) |
| `NOT_FOUND` | 404 | Unknown path under `/api` |
| `METHOD_NOT_ALLOWED` | 405 | Known path, wrong method. The `Allow` header lists the allowed methods |
| `RATE_LIMITED` | 429 | Too many submissions from one client IP. `Retry-After` gives seconds to wait |
| `SERVICE_UNAVAILABLE` | 503 | The database (or the backend behind Nginx) is unreachable. `Retry-After: 5` |
| `INTERNAL_ERROR` | 500 | Unexpected failure. The message is always generic; details are only in the server log |

Error responses never contain stack traces, connection strings, credentials or internal file paths.

## Endpoints

### `GET /api/health`

API status plus a real database round trip (`admin.ping`, bounded to 1 second).

`200 OK` when the API and the database are both up:

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
Cache-Control: no-store
X-Request-Id: 04f51769851ffb9866bd19f22caf62ef

{"status":"ok","checks":{"database":"up"},"uptime":27.631739433,"timestamp":"2026-12-04T02:51:47.112Z"}
```

`503 Service Unavailable` when the database is unreachable. The API never reports full health in this state:

```http
HTTP/1.1 503 Service Unavailable
Content-Type: application/json; charset=utf-8
Cache-Control: no-store

{"status":"degraded","checks":{"database":"down"},"uptime":20.003574205,"timestamp":"2026-12-04T02:52:40.873Z"}
```

`uptime` is the API process uptime in seconds.

### `GET /api/health/live`

Liveness only: `200` whenever the process can serve HTTP. It never touches the database. The backend container `HEALTHCHECK` uses this endpoint, so a database outage does not cause container restarts.

```http
HTTP/1.1 200 OK

{"status":"ok","uptime":1.046674305,"timestamp":"2026-12-03T21:56:42.057Z"}
```

### `GET /api/version`

Release information, taken only from environment variables that CI/CD bakes into the image (`APP_VERSION`, `GIT_SHA`, `BUILD_TIME`) and from `NODE_ENV`. Unset values fall back to `0.0.0-dev`, `unknown` and `unknown`.

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
Cache-Control: no-store

{"version":"1.0.0","commit":"f842d14e07ab13079d00873853c82c343ba8ee95","buildTime":"2026-12-04T09:45:49Z","environment":"production"}
```

### `POST /api/submissions`

Stores a contact form submission.

Request requirements:

* `Content-Type: application/json` (a `charset=utf-8` parameter is accepted).
* Body is a JSON object with exactly these fields. Unknown fields are rejected.
* Every value must be a string. Objects, arrays, numbers, booleans and `null` are rejected, which blocks operator injection such as `{"email": {"$gt": ""}}`.

| Field | Normalisation (applied before checks) | Rules |
|---|---|---|
| `name` | Trimmed; runs of whitespace collapsed to one space | Required, 2 to 100 characters |
| `email` | Trimmed; lowercased | Required, at most 254 characters, valid email address |
| `message` | Trimmed (inner line breaks kept) | Required, 10 to 2000 characters |

Lengths are counted in UTF-16 code units (JavaScript `string.length`). The same limits are enforced by the request schema, the Mongoose model and the MongoDB collection validator. They are defined once per tier in `backend/src/validation/submissionLimits.js` and `frontend/src/validation/limits.js`.

Rate limit: `RATE_LIMIT_MAX` requests (default 10) per `RATE_LIMIT_WINDOW_MS` (default 60000 ms) per client IP. Every request to this endpoint counts, including rejected ones. Responses carry `RateLimit` and `RateLimit-Policy` headers (IETF draft 7).

#### `201 Created`

```http
POST /api/submissions HTTP/1.1
Content-Type: application/json

{"name":"  John   Doe ","email":" John@Example.COM ","message":"I would like to know more about FormFlow."}
```

```http
HTTP/1.1 201 Created
Content-Type: application/json; charset=utf-8
Location: /api/submissions/6b122ac3e0db20a6bb6a602d
RateLimit-Policy: 10;w=60
RateLimit: limit=10, remaining=9, reset=60

{"id":"6b122ac3e0db20a6bb6a602d","name":"John Doe","email":"john@example.com","message":"I would like to know more about FormFlow.","createdAt":"2026-12-04T02:51:47.241Z"}
```

`id` is the MongoDB ObjectId as a 24 character hex string. The `Location` URL identifies the record, but there is deliberately no read endpoint (see below).

#### `400 Bad Request` (validation)

```http
POST /api/submissions HTTP/1.1
Content-Type: application/json

{"name":"","email":"bad"}
```

```json
{"error":{"code":"VALIDATION_ERROR","message":"Request validation failed","details":[{"field":"name","message":"Name is required"},{"field":"email","message":"Must be a valid email address"},{"field":"message","message":"Message is required"}],"requestId":"36ddc5b11a7eeb8c4351d54f0a57d61e"}}
```

One entry per invalid field. Possible messages:

| Field | Messages |
|---|---|
| `name` | `Name is required`, `Name must be a string`, `Name must be at least 2 characters`, `Name must be at most 100 characters` |
| `email` | `Email is required`, `Email must be a string`, `Email must be at most 254 characters`, `Must be a valid email address` |
| `message` | `Message is required`, `Message must be a string`, `Message must be at least 10 characters`, `Message must be at most 2000 characters` |
| any unknown key | `Unknown field` |
| `body` | `Request body must be a JSON object` (array, `null` and similar) |

Operator injection attempt:

```http
POST /api/submissions HTTP/1.1
Content-Type: application/json

{"name":"Eve Example","email":{"$gt":""},"message":"Injection attempt payload"}
```

```json
{"error":{"code":"VALIDATION_ERROR","message":"Request validation failed","details":[{"field":"email","message":"Email must be a string"}],"requestId":"7843b1148f2ff8ea2b4b5cf9b727ce68"}}
```

#### `400 Bad Request` (malformed JSON)

```http
POST /api/submissions HTTP/1.1
Content-Type: application/json

{"name": "John",
```

```json
{"error":{"code":"INVALID_JSON","message":"Request body is not valid JSON","requestId":"3a899268-92c1-4af5-a74b-331502b3fd7e"}}
```

#### `413 Payload Too Large`

```json
{"error":{"code":"PAYLOAD_TOO_LARGE","message":"Request body is too large","requestId":"0bd26b5c1faa3adfceea34c6e3760188"}}
```

#### `415 Unsupported Media Type`

```http
POST /api/submissions HTTP/1.1
Content-Type: text/plain

hi
```

```http
HTTP/1.1 415 Unsupported Media Type
Accept-Post: application/json

{"error":{"code":"UNSUPPORTED_MEDIA_TYPE","message":"Content-Type must be application/json","requestId":"70dfa8a7-884b-45ce-8e9c-69549a6b795a"}}
```

#### `429 Too Many Requests`

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 42

{"error":{"code":"RATE_LIMITED","message":"Too many submissions. Please wait a moment and try again.","requestId":"..."}}
```

#### `503 Service Unavailable`

Returned within about 50 ms when the database is down (requests are never queued), and by Nginx when the backend container is unreachable.

```http
HTTP/1.1 503 Service Unavailable
Retry-After: 5

{"error":{"code":"SERVICE_UNAVAILABLE","message":"The service is temporarily unavailable. Please try again shortly.","requestId":"c622967c42e271264dce633ca4d6df40"}}
```

#### `500 Internal Server Error`

```json
{"error":{"code":"INTERNAL_ERROR","message":"An unexpected error occurred","requestId":"..."}}
```

### Routing errors

```http
GET /api/does-not-exist HTTP/1.1

HTTP/1.1 404 Not Found
{"error":{"code":"NOT_FOUND","message":"The requested resource was not found","requestId":"..."}}
```

```http
DELETE /api/health HTTP/1.1

HTTP/1.1 405 Method Not Allowed
Allow: GET, HEAD
{"error":{"code":"METHOD_NOT_ALLOWED","message":"Method DELETE is not allowed on this resource","requestId":"..."}}
```

| Path | Allowed methods |
|---|---|
| `/api/health`, `/api/health/live`, `/api/version` | `GET`, `HEAD` |
| `/api/submissions` | `POST` |
| `/api/submissions/<id>` | none (`405` with an empty `Allow` header) |

## Out of scope

There are no list, read, update or delete endpoints for submissions. They would expose personal data without authentication. A future authenticated admin endpoint is proposed in `docs/DECISIONS.md` (D-14).

## Stored document

Collection `submissions` in database `formflow`:

| Field | BSON type | Notes |
|---|---|---|
| `_id` | objectId | Exposed as `id` (string) |
| `name` | string | 2 to 100 |
| `email` | string | at most 254, lowercase |
| `message` | string | 10 to 2000 |
| `schemaVersion` | int | `1` |
| `createdAt` | date | UTC, set on insert |
| `updatedAt` | date | UTC |

No other fields are allowed by the collection validator (`additionalProperties: false`). Indexes: `createdAt_desc` `{ createdAt: -1 }` and `email_createdAt_desc` `{ email: 1, createdAt: -1 }`.
