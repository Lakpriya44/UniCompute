/**
 * UNICOM-98: create the first ADMIN, or promote an existing user.
 *
 *   npm run create-admin -- --email admin@uni.ac.lk --name "Admin Name" --institution "University"
 *
 * - Existing account: promoted to ADMIN (password unchanged; --name/--institution ignored).
 * - New account: created as ADMIN. Password from CREATE_ADMIN_PASSWORD (12+ characters),
 *   otherwise a random one is generated and printed once.
 *
 * Needs a reachable PostgreSQL (DATABASE_URL in backend/.env). The in-memory store lives
 * inside the running server, so this script refuses to run without Postgres.
 */
import 'dotenv/config';
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createOrPromoteAdmin } from '../src/admin/create-admin';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { UsersService } from '../src/users/users.service';
import { WalletService } from '../src/wallet/wallet.service';

@Module({ imports: [PrismaModule], providers: [UsersService, WalletService] })
class CreateAdminModule {}

function arg(argv: string[], flag: string): string | undefined {
  const i = argv.indexOf(flag);
  if (i !== -1 && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) return argv[i + 1];
  const eq = argv.find((a) => a.startsWith(`${flag}=`));
  return eq?.slice(flag.length + 1);
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  const email = arg(argv, '--email');
  if (!email || argv.includes('--help')) {
    console.log('Usage: npm run create-admin -- --email <email> [--name "<name>"] [--institution "<institution>"]');
    return email ? 0 : 1;
  }

  const app = await NestFactory.createApplicationContext(CreateAdminModule, { logger: ['error', 'warn'] });
  try {
    if (!app.get(PrismaService).isPostgresActive) {
      console.error('PostgreSQL is not reachable. Start it (docker compose up -d) and set DATABASE_URL in backend/.env.');
      return 1;
    }
    const result = await createOrPromoteAdmin(app.get(UsersService), app.get(WalletService), {
      email,
      name: arg(argv, '--name'),
      institution: arg(argv, '--institution'),
      password: process.env.CREATE_ADMIN_PASSWORD || undefined,
    });
    if (result.action === 'unchanged') console.log(`${result.email} is already an ADMIN. Nothing changed.`);
    if (result.action === 'promoted') console.log(`Promoted existing user ${result.email} to ADMIN.`);
    if (result.action === 'created') {
      console.log(`Created ADMIN account ${result.email}.`);
      if (result.generatedPassword) {
        console.log(`Generated password (shown once, store it safely): ${result.generatedPassword}`);
      }
    }
    return 0;
  } finally {
    await app.close();
  }
}

main()
  .then((code) => process.exit(code))
  .catch((err: unknown) => {
    new Logger('create-admin').error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
