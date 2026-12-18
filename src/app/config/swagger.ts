import swaggerJsdoc from 'swagger-jsdoc';

const swaggerDefinition = {
  openapi: '3.0.3',
  info: {
    title: 'Event Ticketing & Reservation API',
    version: '1.0.0',
    description:
      'Concurrency-safe event ticketing API with row-level locking, automatic hold expiration, promo usage limits, deterministic refunds, and organizer earnings reporting (10% platform fee).',
  },
  servers: [
    {
      url: 'http://localhost:5000',
      description: 'Local development server',
    },
  ],
  tags: [
    { name: 'Health', description: 'Service and dependency health checks' },
    { name: 'Auth', description: 'Authentication and registration' },
    { name: 'Users', description: 'User profile and admin management' },
    { name: 'Events', description: 'Event and VIP/REGULAR tier management' },
    { name: 'Promos', description: 'Promo code management and preview' },
    {
      name: 'Bookings',
      description: 'Concurrency-safe reservations, confirmation, and refunds',
    },
    {
      name: 'Organizer',
      description: 'Sales and net earnings reporting (10% platform fee)',
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          statusCode: { type: 'integer', example: 400 },
          message: { type: 'string', example: 'Validation Error' },
          errorSources: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                path: { type: 'string' },
                message: { type: 'string' },
              },
            },
          },
        },
      },
      RegisterInput: {
        type: 'object',
        required: ['name', 'email', 'password'],
        properties: {
          name: { type: 'string', example: 'Alice Buyer' },
          email: {
            type: 'string',
            format: 'email',
            example: 'alice@ticketing.dev',
          },
          password: { type: 'string', minLength: 6, example: 'Buyer123!' },
        },
      },
      LoginInput: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: {
            type: 'string',
            format: 'email',
            example: 'buyer@ticketing.dev',
          },
          password: { type: 'string', example: 'Buyer123!' },
        },
      },
      CreateEventInput: {
        type: 'object',
        required: ['title', 'venue', 'venueCapacity', 'startsAt', 'tiers'],
        properties: {
          title: { type: 'string', example: 'Grand Midnight Concert' },
          description: {
            type: 'string',
            example: 'Live concert in a 100-seat hall',
          },
          venue: { type: 'string', example: 'CoreCraft Main Hall' },
          venueCapacity: { type: 'integer', example: 100 },
          startsAt: { type: 'string', format: 'date-time' },
          tiers: {
            type: 'array',
            items: {
              type: 'object',
              required: ['name', 'priceCents', 'capacity'],
              properties: {
                name: { type: 'string', enum: ['VIP', 'REGULAR'] },
                priceCents: { type: 'integer', example: 12000 },
                capacity: { type: 'integer', example: 30 },
              },
            },
          },
        },
      },
      CreatePromoInput: {
        type: 'object',
        required: ['code', 'discountType', 'discountValue', 'maxUses'],
        properties: {
          code: { type: 'string', example: 'WELCOME20' },
          eventId: { type: 'string', format: 'uuid', nullable: true },
          discountType: { type: 'string', enum: ['PERCENT', 'FIXED'] },
          discountValue: { type: 'integer', example: 20 },
          maxUses: { type: 'integer', example: 10 },
          expiresAt: { type: 'string', format: 'date-time', nullable: true },
        },
      },
      CreateBookingInput: {
        type: 'object',
        required: ['eventId', 'tierId', 'quantity'],
        properties: {
          eventId: { type: 'string', format: 'uuid' },
          tierId: { type: 'string', format: 'uuid' },
          quantity: { type: 'integer', minimum: 1, maximum: 20, example: 2 },
          promoCode: { type: 'string', example: 'WELCOME20' },
        },
      },
    },
  },
  paths: {
    '/api/health': {
      get: {
        tags: ['Health'],
        summary: 'Check API, PostgreSQL, and Redis connectivity',
        responses: {
          '200': { description: 'All dependencies healthy' },
          '503': { description: 'One or more dependencies unavailable' },
        },
      },
    },
    '/api/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Register a new BUYER account',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/RegisterInput' },
            },
          },
        },
        responses: {
          '201': { description: 'Registered user with JWT token' },
          '409': { description: 'Email already exists' },
        },
      },
    },
    '/api/auth/login': {
      post: {
        tags: ['Auth'],
        summary:
          'Authenticate and receive accessToken + httpOnly refreshToken cookie',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/LoginInput' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Authenticated with accessToken and refresh cookie',
          },
          '401': { description: 'Invalid credentials' },
        },
      },
    },
    '/api/auth/refresh': {
      post: {
        tags: ['Auth'],
        summary:
          'Rotate refreshToken cookie and issue a fresh short-lived accessToken',
        responses: {
          '200': { description: 'Fresh accessToken issued' },
          '401': { description: 'Missing, invalid, or expired refresh token' },
        },
      },
    },
    '/api/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Clear httpOnly refreshToken cookie',
        responses: {
          '200': { description: 'Logged out' },
        },
      },
    },
    '/api/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Get authenticated user profile',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Authenticated user details' },
          '401': { description: 'Unauthorized' },
        },
      },
    },
    '/api/users': {
      get: {
        tags: ['Users'],
        summary: 'List all users (ADMIN only)',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Paginated user list' },
          '403': { description: 'Forbidden' },
        },
      },
    },
    '/api/users/me': {
      get: {
        tags: ['Users'],
        summary: 'Fetch own user record',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'User profile' } },
      },
      patch: {
        tags: ['Users'],
        summary: 'Update own profile name',
        security: [{ bearerAuth: [] }],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { name: { type: 'string' } },
              },
            },
          },
        },
        responses: { '200': { description: 'Profile updated' } },
      },
    },
    '/api/events': {
      get: {
        tags: ['Events'],
        summary: 'List published events with live tier availability',
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer' } },
          { name: 'limit', in: 'query', schema: { type: 'integer' } },
          { name: 'search', in: 'query', schema: { type: 'string' } },
        ],
        responses: { '200': { description: 'Paginated events list' } },
      },
      post: {
        tags: ['Events'],
        summary: 'Create an event with VIP/REGULAR tiers (ORGANIZER/ADMIN)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CreateEventInput' },
            },
          },
        },
        responses: {
          '201': { description: 'Event created' },
          '400': {
            description: 'Tier sum exceeds venueCapacity or invalid input',
          },
        },
      },
    },
    '/api/events/{id}': {
      get: {
        tags: ['Events'],
        summary: 'Get event details with tier availability',
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
        responses: {
          '200': { description: 'Event detail' },
          '404': { description: 'Event not found' },
        },
      },
      patch: {
        tags: ['Events'],
        summary:
          'Update event metadata or venue capacity (owner ORGANIZER/ADMIN)',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
        responses: { '200': { description: 'Event updated' } },
      },
    },
    '/api/events/{id}/cancel': {
      post: {
        tags: ['Events'],
        summary:
          'Cancel event, expire pending holds, and refund 100% of confirmed bookings',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
        responses: {
          '200': { description: 'Event cancelled and refunds issued' },
          '403': { description: 'Forbidden' },
        },
      },
    },
    '/api/promos': {
      get: {
        tags: ['Promos'],
        summary: 'List promo codes (ORGANIZER/ADMIN)',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Promo codes list' } },
      },
      post: {
        tags: ['Promos'],
        summary: 'Create a promo code with usage limit (ORGANIZER/ADMIN)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CreatePromoInput' },
            },
          },
        },
        responses: { '201': { description: 'Promo code created' } },
      },
    },
    '/api/promos/validate': {
      post: {
        tags: ['Promos'],
        summary: 'Preview promo discount for a booking without consuming a use',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Calculated discount breakdown' },
          '409': { description: 'Promo code exhausted' },
        },
      },
    },
    '/api/bookings': {
      post: {
        tags: ['Bookings'],
        summary:
          'Reserve seats atomically (PENDING hold with 10-minute default TTL)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CreateBookingInput' },
            },
          },
        },
        responses: {
          '201': { description: 'Seats reserved in PENDING status' },
          '409': { description: 'Insufficient seats or promo exhausted' },
        },
      },
    },
    '/api/bookings/me': {
      get: {
        tags: ['Bookings'],
        summary: 'List bookings belonging to the authenticated user',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'List of user bookings' } },
      },
    },
    '/api/bookings/{id}/confirm': {
      post: {
        tags: ['Bookings'],
        summary:
          'Confirm payment for a PENDING reservation (idempotent, computes 10% fee)',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
        responses: {
          '200': { description: 'Booking confirmed' },
          '409': { description: 'Reservation expired or invalid status' },
        },
      },
    },
    '/api/bookings/{id}/cancel': {
      post: {
        tags: ['Bookings'],
        summary:
          'Cancel an unpaid PENDING reservation, releasing seats and restoring promo use',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
        responses: { '200': { description: 'Reservation cancelled' } },
      },
    },
    '/api/bookings/{id}/refund': {
      post: {
        tags: ['Bookings'],
        summary:
          'Refund a CONFIRMED booking (>48h 100%, 24-48h 50%, <24h rejected)',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { reason: { type: 'string' } },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Booking refunded per policy' },
          '400': { description: 'Within 24h cutoff or invalid status' },
        },
      },
    },
    '/api/organizer/summary': {
      get: {
        tags: ['Organizer'],
        summary:
          'Get sales, refunds, 10% platform fee, and net payout across organizer events',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Organizer financial summary' } },
      },
    },
    '/api/organizer/events/{id}/summary': {
      get: {
        tags: ['Organizer'],
        summary: 'Get ticket sales and net payout breakdown for a single event',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
        responses: { '200': { description: 'Event financial summary' } },
      },
    },
  },
};

export const swaggerSpec = swaggerJsdoc({
  swaggerDefinition,
  apis: [],
});
