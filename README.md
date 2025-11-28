# Ranblitz Backend Core

Core Platform Microservice for Ranblitz SaaS - a multi-tenant platform with authentication, user management, tenant management, and billing capabilities.

## Features

- Multi-tenant architecture
- Authentication (JWT, Google OAuth, 2FA)
- User management
- Role-based access control
- Tenant management
- Subscription and billing
- Audit logging
- Rate limiting
- Docker support

## Tech Stack

- Node.js & Express
- PostgreSQL with Sequelize ORM
- Redis for caching and rate limiting
- JWT for authentication
- Passport.js for OAuth
- Docker & Docker Compose

## Getting Started

### Prerequisites

- Node.js 18+
- PostgreSQL
- Redis

### Installation

1. Clone the repository
```bash
git clone https://github.com/your-org/ranblitz-backend-core.git
cd ranblitz-backend-core
```

2. Install dependencies
```bash
npm install
```

3. Create a `.env` file based on `.env.example`
```bash
cp .env.example .env
```

4. Run database migrations
```bash
npm run migrate
```

5. Start the development server
```bash
npm run dev
```

### External API Configuration

The social integrations module talks to Late's API. Add the following variables to your `.env`:

| Variable | Description | Default |
| --- | --- | --- |
| `LATE_API_KEY` | API key generated in the Late dashboard (required) | – |
| `LATE_API_BASE_URL` | Late API base URL | `https://getlate.dev/api/v1` |

If `LATE_API_KEY` is missing the new endpoints will respond with a 500 error.

### Database Migrations

The project uses Sequelize CLI for database migrations. See [MIGRATIONS_GUIDE.md](./docs/MIGRATIONS_GUIDE.md) for detailed information.

**Common Commands:**
- `npm run migrate` - Run all pending migrations
- `npm run migrate:status` - Check migration status
- `npm run migrate:undo` - Rollback last migration
- `npm run migration:create <name>` - Create new migration

### Docker Setup

1. Build and run with Docker Compose
```bash
docker-compose up -d
```

## API Documentation

### Interactive Swagger Documentation

Access the full interactive API documentation at:

```
http://localhost:3000/api-docs
```

The Swagger UI provides:
- 📖 Complete API reference
- 🧪 Interactive endpoint testing
- 🔐 Built-in authentication
- 📋 Request/response examples
- 📝 Model schemas

See [SWAGGER_GUIDE.md](./docs/SWAGGER_GUIDE.md) for detailed instructions.

### API Specification

The complete OpenAPI 2.0 specification is available in `swagger.json` and can be:
- Imported into Postman
- Used to generate client SDKs
- Shared with frontend teams

## API Endpoints

### Authentication
- `POST /api/v1/auth/register` - Register a new user
- `POST /api/v1/auth/login` - Login
- `GET /api/v1/auth/google` - Google OAuth login
- `POST /api/v1/auth/enable-2fa` - Enable 2FA
- `POST /api/v1/auth/verify-2fa` - Verify and enable 2FA
- `POST /api/v1/auth/refresh` - Refresh access token
- `POST /api/v1/auth/logout` - Logout

### Users
- `GET /api/v1/users/me` - Get current user profile
- `PUT /api/v1/users/me` - Update current user profile
- `POST /api/v1/users/change-password` - Change password
- `GET /api/v1/users` - Get users in tenant (Admin only)
- `GET /api/v1/users/:id` - Get specific user (Admin only)
- `PUT /api/v1/users/:id/role` - Update user role (Admin only)
- `POST /api/v1/users/invite` - Invite user to tenant (Admin only)

### Tenants
- `GET /api/v1/tenants/:id` - Get tenant details
- `PUT /api/v1/tenants/:id` - Update tenant (Admin only)
- `GET /api/v1/tenants` - Get all tenants (Super admin only)
- `POST /api/v1/tenants/:id/change-plan` - Change tenant plan (Admin only)

### Billing
- `GET /api/v1/billing/subscription` - Get subscription details
- `PUT /api/v1/billing/subscription` - Update subscription plan (Admin only)
- `POST /api/v1/billing/checkout/stripe` - Create Stripe checkout session (Admin only)
- `POST /api/v1/billing/checkout/paypal` - Create PayPal checkout session (Admin only)
- `POST /api/v1/billing/subscription/cancel` - Cancel subscription (Admin only)

### Social Integrations
- `POST /api/v1/social/profiles` - Create a Late profile (auth & tenant scoped)
- `POST /api/v1/social/channels/connect` - Connect/share a Late channel
- `POST /api/v1/social/posts` - Schedule or publish a post via Late
- `GET /api/v1/social/posts/:postId` - Retrieve Late post status
- `GET /api/v1/social/analytics` - Fetch Late analytics (profile/account/post)

## 📚 Documentation

### Quick Start & Flow Guide
- **[Complete Application Flow](./FLOW_README.md)** - Step-by-step guide covering:
  - Super Admin setup
  - Creating plans
  - User registration
  - Purchasing plans
  - Updating details
  - Inviting members
  - Complete workflow diagrams

### Detailed Documentation
For detailed documentation, please visit the [docs](./docs) folder:
- **[Architecture](./docs/ARCHITECTURE.md)** - System architecture and design
- **[Validation](./docs/VALIDATION.md)** - API validation rules and examples
- **[Migrations Guide](./docs/MIGRATIONS_GUIDE.md)** - Database migrations guide
- **[Test Results](./docs/TEST_RESULTS.md)** - Unit test results and coverage
- **[All Documentation](./docs/README.md)** - Complete documentation index

## License

MIT