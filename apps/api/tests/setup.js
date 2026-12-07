// Test environment. Integration tests need a throwaway Postgres database:
//   TEST_DATABASE_URL=postgres://postgres@localhost:54329/worli_test npm test
// Without it, integration tests are skipped and only unit tests run.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://postgres@localhost:1/not_configured';
process.env.JWT_SECRET ||= 'test-secret-at-least-16-chars';
process.env.TICK_SECRET ||= 'tick-secret-for-tests';
process.env.RAZORPAY_KEY_ID ||= 'rzp_test_dummy';
process.env.RAZORPAY_KEY_SECRET ||= 'rzp_secret_for_tests';
process.env.RAZORPAY_WEBHOOK_SECRET ||= 'webhook_secret_for_tests';
