// Isolated integration fixture: actual NestJS services, existing in-memory store,
// no database writes and no modification of backend files or environment files.
const path = require("node:path");
const fs = require("node:fs");
const { randomBytes } = require("node:crypto");
const backendRoot = path.resolve(__dirname, "../../backend");
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/isolated?connect_timeout=1";
process.env.ADMIN_EMAILS = "";
process.env.JWT_SECRET = randomBytes(48).toString("base64url");
process.env.JWT_ACCESS_TTL_SECONDS = "30";
process.env.SCHEDULER_MODE = "mock";
require(path.join(backendRoot, "node_modules/ts-node")).register({
  transpileOnly: true, skipProject: true,
  compilerOptions: { target: "ES2021", module: "CommonJS", moduleResolution: "node", experimentalDecorators: true, emitDecoratorMetadata: true, esModuleInterop: true },
});
require(path.join(backendRoot, "node_modules/reflect-metadata"));
const { NestFactory } = require(path.join(backendRoot, "node_modules/@nestjs/core"));
const { Module, Global, Controller, Get } = require(path.join(backendRoot, "node_modules/@nestjs/common"));
const { AuthModule } = require(path.join(backendRoot, "src/auth/auth.module"));
const { UsersModule } = require(path.join(backendRoot, "src/users/users.module"));
const { Roles } = require(path.join(backendRoot, "src/common/decorators"));
const { configureApp } = require(path.join(backendRoot, "src/app.setup"));
const { UsersService } = require(path.join(backendRoot, "src/users/users.service"));
const { hashPassword } = require(path.join(backendRoot, "src/auth/password"));
const { PrismaService } = require(path.join(backendRoot, "src/prisma/prisma.service"));
// The checkout also lacks PrismaModule; supply test-only dependency wiring.
class FixturePrismaModule {}
Global()(FixturePrismaModule);
Module({ providers: [PrismaService], exports: [PrismaService] })(FixturePrismaModule);
(async () => {
  // AppModule cannot boot: unrelated job DTO files are missing in this checkout.
  // Exercise the unchanged Auth/Users/Prisma/Wallet modules and actual global guards.
  class AdminProbe { check() { return { allowed: true }; } }
  Controller("admin-probe")(AdminProbe);
  Roles("ADMIN")(AdminProbe);
  Get()(AdminProbe.prototype, "check", Object.getOwnPropertyDescriptor(AdminProbe.prototype, "check"));
  class AuthFixtureModule {}
  Module({ imports: [FixturePrismaModule, UsersModule, AuthModule], controllers: [AdminProbe] })(AuthFixtureModule);
  const app = await NestFactory.create(AuthFixtureModule, { logger: ["error"] });
  configureApp(app);
  await app.init();
  if (app.get(PrismaService).isPostgresActive) throw new Error("Fixture must never use a real database.");
  // Fail before overwriting the running fixture's credential file if port is occupied.
  await app.listen(43100, "127.0.0.1");
  const account = { email: "authorized-admin@integration.test", password: randomBytes(24).toString("base64url") };
  // Provision an existing authorized admin through the server service, not public registration.
  await app.get(UsersService).create({ email: account.email, passwordHash: await hashPassword(account.password), name: "Integration Administrator", institution: "Test University", role: "ADMIN" });
  fs.mkdirSync(path.join(__dirname, "../.test-build"), { recursive: true });
  fs.writeFileSync(path.join(__dirname, "../.test-build/e2e-account.json"), JSON.stringify(account));
  console.log("Isolated NestJS auth fixture listening on http://127.0.0.1:43100/api/v1");
})().catch(error => { console.error(error); process.exit(1); });
