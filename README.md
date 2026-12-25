# Clinic Booking & Queue Management — Server API

Backend REST & real-time API for **CarePlus / Arogya Clinic Desk**, built with **Node.js (ES Modules)**, **Express**, **MongoDB (Mongoose)**, and **Socket.IO**.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| Runtime | Node.js (`"type": "module"`) |
| Framework | Express `^4.21.2` |
| Database & ODM | MongoDB + Mongoose `^8.9.5` |
| AI Assistant | Google Gen AI SDK (`@google/genai ^3.12.0`) with free-tier fallback chain |
| Authentication | JWT (`jsonwebtoken ^9.0.2`), `bcryptjs ^2.4.3`, `cookie-parser ^1.4.7` |
| Real-Time Updates | Socket.IO `^4.8.1` |
| CORS & Config | `cors ^2.8.5`, `dotenv ^16.4.7` |
| Dev Runner | `nodemon ^3.1.9` |

---

## Project Structure

```text
server/
├── config/
│   ├── aiConfig.js            # Gemini SDK client, fallback models & chatRouterSchema
│   └── db.js                  # MongoDB connection via MONGODB_URI
├── controllers/
│   ├── aiController.js        # Protected read-only AI router & queryPlan executor
│   ├── authController.js      # Patient OTP send & verify handlers
│   └── patientController.js   # OTP-gated family patient registration (max 4/phone)
├── middleware/
│   └── authMiddleware.js      # JWT verification (protect) & role guard (authorize)
├── models/
│   ├── Appointment.js         # Daily queue appointments & unique token index
│   ├── Bill.js                # Itemized INR (₹) invoices & payment status
│   ├── Doctor.js              # Doctor profiles, consultation fees & availability
│   ├── Medicine.js            # Clinic medicine catalog (`medicines` collection)
│   ├── OtpSession.js          # 5-minute TTL OTP hashes & attempt tracking
│   ├── Patient.js             # Family member profiles (max 4 active per mobile)
│   ├── Staff.js               # Staff accounts (ADMIN, DOCTOR, RECEPTIONIST)
│   └── VisitRecord.js         # EHR/SOAP visit records, vitals, diagnoses, Rx & orders
├── routes/
│   ├── aiRoutes.js            # /api/ai/* (protected read-only Gemini assistant)
│   ├── authRoutes.js          # /api/auth/* (OTP, staff login/logout/me, staff CRUD)
│   ├── clinicRoutes.js        # /api/clinic/* (doctors, patients, medicines, queue, visits, bills)
│   └── patientRoutes.js       # /api/patients/* (patient registration)
├── utils/
│   └── validators.js          # Indian phone regex, ISO date regex, sanitizers
├── index.js                   # Express app, Socket.IO server, middleware & error handler
├── seedMedicines.js           # Idempotent seed script for 15 clinic/dental medicines
└── package.json
```

---

## Environment Variables

Create a `.env` file in `server/` with the following variables:

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `MONGODB_URI` | Yes | — | MongoDB connection string (Atlas or local MongoDB). |
| `JWT_SECRET` | Yes | — | Secret key used to sign and verify 7-day staff JWT tokens. |
| `PORT` | No | `5000` | HTTP & Socket.IO server port. |
| `CLIENT_URL` | No | `http://localhost:3000` | Allowed CORS origin for both Express and Socket.IO (`credentials: true`). |
| `NODE_ENV` | No | `development` | When `production`, enables `secure: true` & `sameSite: 'none'` cookies and omits `devOtp` from `/api/auth/send-otp`. |
| `GEMINI_API_KEY` | For AI | — | Google AI Studio API key used by `@google/genai` on `/api/ai/*`. |
| `GEMINI_MODEL` | No | — | Optional primary model ID prepended to the free-tier fallback chain. |

---

## Getting Started

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Start in development mode (with `nodemon`):**
   ```bash
   npm run dev
   ```

3. **Seed sample medicines (optional, idempotent):**
   ```bash
   node seedMedicines.js
   ```

4. **Start in production mode:**
   ```bash
   npm start
   ```

The server listens on `http://localhost:5000` (or `process.env.PORT`) and exposes a health check at `GET /api/health`.

---

## Authentication & Authorization

### Staff Authentication (`JWT` + `httpOnly` Cookie)
- `POST /api/auth/login` validates `email` and `password` against the `Staff` collection (`bcryptjs`) and issues a 7-day JWT signed with `JWT_SECRET`.
- The token is stored in an `httpOnly` cookie named `token` (`sameSite: 'lax'` in dev, `'none'` + `secure: true` in production).
- `protect` middleware (`middleware/authMiddleware.js`) reads the JWT from `req.cookies.token` or falls back to `Authorization: Bearer <token>`, verifies it, ensures `staff.isActive === true`, and attaches `req.staff`.
- `authorize(...roles)` restricts routes to specific roles: `ADMIN`, `DOCTOR`, or `RECEPTIONIST`.

### Patient Mobile OTP Verification
- Backed by MongoDB (`OtpSession` model) rather than in-memory or client storage.
- `POST /api/auth/send-otp` generates a 6-digit OTP (`crypto.randomInt`), stores its bcrypt hash with a **5-minute TTL** (`expiresAt` TTL index), and clears any prior OTP sessions for that mobile number.
- `POST /api/auth/verify-otp` enforces a **maximum of 5 attempts** (`429` on exceed), marks the session `verified: true`, and returns up to **4 active family `Patient` profiles** linked to the phone number.
- In non-production environments (`NODE_ENV !== 'production'`), `send-otp` includes `devOtp` in the JSON response for local testing.

---

## API Reference

### Health Check
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Returns `{ status: 'ok', timestamp }`. |

### Auth & Staff (`/api/auth`)
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/send-otp` | Public | Sends a 6-digit OTP to a valid 10-digit Indian mobile (`^[6-9]\d{9}$`). |
| `POST` | `/api/auth/verify-otp` | Public | Verifies `{ phone, otp }` and returns linked family `patients` (`max 4`), `needsRegistration`, and `canAddMore`. |
| `POST` | `/api/auth/login` | Public | Authenticates staff with `{ email, password }` and sets the `token` cookie. |
| `POST` | `/api/auth/logout` | Public | Clears the `token` cookie. |
| `GET` | `/api/auth/me` | `protect` | Returns the currently authenticated `staff` profile. |
| `GET` | `/api/auth/staff` | `protect` | Lists staff members. Supports `?role=DOCTOR` and `?activeOnly=true`. |
| `POST` | `/api/auth/staff` | `protect` + `ADMIN` | Creates a new staff account (`name`, `email`, `password`, `role`, `specialization`). |
| `PATCH` | `/api/auth/staff/:id` | `protect` + `ADMIN` | Updates `name`, `role`, `specialization`, or `isActive` on a staff account. |

### Patients (`/api/patients`)
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/patients` | OTP-verified `phone` | Registers a new family member under an OTP-verified Indian mobile number. Enforces max **4 active family members** per phone and auto-generates a UHID (`CLN-YYYYMMDD-XXXXXX`). |

### Clinic Operations (`/api/clinic`)
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/clinic/doctors` | Public | Lists doctors sorted by `name`. Supports `?availableToday=true`. |
| `GET` | `/api/clinic/patients` | Public | Lists active patients with pagination (`page`, `limit`). Supports `?phone=`, `?uhid=`, and `?search=`. |
| `GET` | `/api/clinic/medicines` | Public | Searches active medicines with pagination (`page`, `limit`). Supports `?search=`, `?category=`, and `?inStockOnly=true`. |
| `GET` | `/api/clinic/appointments` | Public | Lists appointments with pagination (`page`, `limit`), populated with `patientId` and `doctorId`. Supports `?search=` (patient name/phone/UHID, doctor name, complaint, `#token`), `?doctorId=`, `?status=`, `?patientId=`, and `?date=YYYY-MM-DD`. |
| `POST` | `/api/clinic/appointments` | `protect` + `ADMIN \| DOCTOR \| RECEPTIONIST` | Creates a new appointment with auto-incremented daily `tokenNumber` per doctor, emits `queue:updated` (`CREATED`), and returns `201 { appointment }`. |
| `PATCH` | `/api/clinic/appointments/:id` | `protect` + `ADMIN \| DOCTOR \| RECEPTIONIST` | Updates `status`, `chiefComplaint`, or `timeSlot`, and emits `queue:updated` (`UPDATED`) via Socket.IO. |
| `GET` | `/api/clinic/visits/:appointmentId` | `protect` | Fetches the `VisitRecord` for a given `appointmentId`, populated with `patientId`, `doctorId`, and `prescriptions.medicineId`. |
| `POST` | `/api/clinic/visits` | `protect` + `ADMIN \| DOCTOR \| RECEPTIONIST` | Creates or updates a `VisitRecord` (vitals, SOAP, diagnoses, `prescriptions` linked to `Medicine`, lab orders, procedures, referral, follow-up, sign-off). |
| `GET` | `/api/clinic/bills` | `protect` | Lists INR (`₹`) bills (`limit 100`). Supports `?patientId=`, `?appointmentId=`, and `?paymentStatus=`. |
| `POST` | `/api/clinic/bills` | `protect` + `ADMIN \| DOCTOR \| RECEPTIONIST` | Creates or updates a bill for an `appointmentId` (accepts `items`, `discount`, `amountPaid`, `paymentStatus`, `paymentMethod`), auto-generates `invoiceNumber` (`INV-YYYYMMDD-XXXX`) on create, and authoritatively recomputes `subTotal`, `grandTotal`, `dueAmount`, and `paymentStatus` via `Bill` `pre('save')`. |

### AI Assistant (`/api/ai`) — Strictly Read-Only
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/ai/status` | `protect` + `ADMIN \| DOCTOR \| RECEPTIONIST` | Reports whether `GEMINI_API_KEY` is configured and lists the active fallback model chain. |
| `POST` | `/api/ai/chat` | `protect` + `ADMIN \| DOCTOR \| RECEPTIONIST` | Uses `@google/genai` with `chatRouterSchema` structured JSON output and automatic fallback across free-tier Gemini/Gemma models. Strictly read-only (zero write operations). Accepts `{ message, patientIds, history }`; when `patientIds` are provided (`@` mention), queries stay strictly scoped to those patients. |

---

## Data Models

- **`Staff`** (`models/Staff.js`): `name`, `email` (unique, lowercase), `password` (bcrypt-hashed via `pre('save')`, `select: false`), `role` (`ADMIN`, `DOCTOR`, `RECEPTIONIST`), `specialization`, `isActive`.
- **`Doctor`** (`models/Doctor.js`): `name`, `specialization`, `consultationFee` (INR), `availableDays` (`Mon`–`Sun`), `slotDurationMins` (default `15`), `isAvailableToday`.
- **`Patient`** (`models/Patient.js`): `phone` (10-digit Indian mobile, indexed), `uhid` (unique), `fullName`, `relation` (`Self`, `Spouse`, `Child`, `Parent`, `Sibling`, `Other`), `age` (`0–130`), `gender` (`Male`, `Female`, `Other`), `bloodGroup`, `allergies`, `chronicConditions`, `isActive`. Includes a `pre('save')` hook blocking > 4 active members per `phone`.
- **`OtpSession`** (`models/OtpSession.js`): `phone`, `otpHash`, `attempts` (max `5`), `verified`, `expiresAt` (MongoDB TTL index auto-deletes expired records).
- **`Appointment`** (`models/Appointment.js`): `patientId`, `doctorId`, `bookedByPhone`, `appointmentDate`, `timeSlot`, `tokenNumber` (`>= 1`), `bookingType` (`Online`, `Walk-In`), `status` (`Scheduled`, `Checked-In`, `In-Consultation`, `Completed`, `Cancelled`, `No-Show`), `chiefComplaint`. Unique compound index on `{ doctorId, appointmentDate, tokenNumber }`. Includes `post('save')` and `post('findOneAndUpdate')` hooks that automatically create a pending `Bill` with `dueAmount` set to the assigned `Doctor`'s `consultationFee` when `status` becomes `'In-Consultation'` (if no bill exists yet for that appointment).
- **`Medicine`** (`models/Medicine.js`, collection `medicines`): `medicineCode` (unique sparse), `name`, `genericName`, `brandName`, `category`, `dosageForm`, `strength`, `unit`, `manufacturer`, `batchNumber`, `expiryDate`, `stockQuantity`, `minimumStockThreshold`, `unitPrice` (INR), `taxPercent` (GST %), `requiresPrescription`, `isControlledSubstance`, `storageInstructions`, `sideEffects`, `isActive`. Includes text search index and `{ expiryDate, stockQuantity }` FEFO compound index.
- **`VisitRecord`** (`models/VisitRecord.js`): `appointmentId` (unique), `patientId`, `doctorId`, `encounterType`, expanded `vitals` (including `respiratoryRate`, `spo2Percent`, `heightCm`, auto-computed `bmi`, `bloodGlucoseMgDl`, `painScore`), structured `soap` (`subjective`, `objective`, `assessment`, `plan`), `diagnosis` + ICD-10-ready `diagnoses`, `clinicalNotes`, `prescriptions` (linked via `medicineId` to `Medicine`, with `frequency`, `route`, `timing`, `duration`, `quantity`, `instructions`), `labOrders`, `procedures`, `referral`, `followUpDate`, `followUpNotes`, `isSigned`, `signedAt`, `signedBy`.
- **`Bill`** (`models/Bill.js`): `invoiceNumber` (unique), `appointmentId` (unique), `patientId`, `items` (`description`, `quantity`, `unitPrice`, `amount`), `subTotal`, `discount`, `grandTotal`, `amountPaid`, `dueAmount`, `paymentStatus` (`Pending`, `Paid`, `Partially Paid`, `Refunded`), `paymentMethod` (`UPI`, `Cash`, `Card`, `None`), `paidAt`. `pre('save')` automatically recomputes line amounts, `subTotal`, `grandTotal`, clamped `amountPaid`, `dueAmount`, synchronized `paymentStatus`, and `paidAt`.

---

## Real-Time Events (Socket.IO)

Socket.IO is attached to the HTTP server in `index.js` with CORS configured for `CLIENT_URL` (`credentials: true`).

| Event | Trigger | Payload |
| :--- | :--- | :--- |
| `queue:updated` | `POST /api/clinic/appointments` or `PATCH /api/clinic/appointments/:id` | `{ type: 'CREATED' \| 'UPDATED', appointment }` |

---

## Validation & Error Handling

- **Input Helpers** (`utils/validators.js`):
  - `parseIndianPhone`: enforces `^[6-9]\d{9}$` or throws `400`.
  - `escapeRegex`: escapes regex metacharacters for safe `$regex` search queries.
  - `pickDefinedFields`: allowlists request body keys before updates.
  - `sanitizeStringList`: trims and filters empty strings in tag arrays (`allergies`, `chronicConditions`).
- **Global Error Handler** (`index.js`):
  - Mongoose `ValidationError` → `400` with first validation message
  - Mongoose `CastError` → `400` (`Invalid <path>: <value>`)
  - MongoDB duplicate key (`11000`) → `409` (`Duplicate value for <field>`)
  - Unmatched routes → `404` (`Route not found: <url>`)
  - Graceful shutdown on `SIGINT` and `SIGTERM` closes the HTTP server and MongoDB connection.
