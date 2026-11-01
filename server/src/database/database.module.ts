import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { readFile } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],

      useFactory: async (configService: ConfigService) => {
        const passwordFile = configService.getOrThrow<string>(
          'DATABASE_PASSWORD_FILE',
        );

        const passwordPath = isAbsolute(passwordFile)
          ? passwordFile
          : resolve(process.cwd(), passwordFile);

        const password = (
          await readFile(passwordPath, 'utf8')
        ).trim();

        if (!password) {
          throw new Error(
            'The database password file is empty.',
          );
        }

        return {
          type: 'postgres' as const,

          host: configService.getOrThrow<string>(
            'DATABASE_HOST',
          ),

          port: configService.getOrThrow<number>(
            'DATABASE_PORT',
          ),

          username: configService.getOrThrow<string>(
            'DATABASE_USER',
          ),

          password,

          database: configService.getOrThrow<string>(
            'DATABASE_NAME',
          ),

          schema: 'app',

          autoLoadEntities: true,

          synchronize: false,

          migrationsRun: false,

          retryAttempts: 5,

          retryDelay: 3000,

          poolSize: 10,

          extra: {
            connectionTimeoutMillis: 5000,
            idleTimeoutMillis: 30000,
          },

          logging:
            configService.get<string>('NODE_ENV') ===
            'development'
              ? ['error', 'warn']
              : ['error'],
        };
      },
    }),
  ],
  exports: [TypeOrmModule],
})
export class DatabaseModule {}
