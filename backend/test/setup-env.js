// Runs before every test file: deterministic config, never touches real services.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-1234';
process.env.ENABLE_DEMO_TOPUP = 'true';
process.env.ADMIN_EMAILS = 'admin@test.edu';
process.env.SCHEDULER_MODE = 'mock';
process.env.STRIPE_SECRET_KEY = 'sk_test_dummy';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';
process.env.PAYPAL_CLIENT_ID = 'paypal-client';
process.env.PAYPAL_CLIENT_SECRET = 'paypal-secret';
process.env.PAYPAL_WEBHOOK_ID = 'WH-TEST';
process.env.PAYMENT_CURRENCY = 'USD';
