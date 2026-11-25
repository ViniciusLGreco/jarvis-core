import {
  Inject,
  Injectable,
  Module,
  SetMetadata,
  UnauthorizedException,
  type CanActivate,
  type DynamicModule,
  type ExecutionContext,
} from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Request, Response } from 'express';

const publicRoute = Symbol('public-api-route');
export const PublicEndpoint = () => SetMetadata(publicRoute, true);

// Registered only in the attested E2E composition; never in runtime configuration.
export const E2E_API_AUTHORIZATION = Symbol('e2e-api-authorization');

const tokenPattern = /^[A-Za-z0-9_-]{43,128}$/;
const hash = (value: string) => createHash('sha256').update(value).digest();

export class ApiTokenVerifier {
  readonly #digest: Buffer;

  constructor(token: string) {
    if (!tokenPattern.test(token))
      throw new Error('API_AUTH_CONFIGURATION_INVALID');
    this.#digest = hash(token);
  }

  accepts(authorization: string | undefined): boolean {
    const match = /^Bearer ([A-Za-z0-9_-]{43,128})$/i.exec(authorization ?? '');
    return match !== null && timingSafeEqual(hash(match[1]!), this.#digest);
  }
}

async function runtimeVerifier(
  config: ConfigService,
): Promise<ApiTokenVerifier> {
  try {
    const path = config.getOrThrow<string>('API_AUTH_TOKEN_FILE');
    if (!path.trim() || /[\0\r\n]/.test(path)) throw new Error();
    return new ApiTokenVerifier((await readFile(resolve(path), 'utf8')).trim());
  } catch {
    // Do not retain filesystem paths, file contents or native error causes.
    throw new Error('API_AUTH_CONFIGURATION_INVALID');
  }
}

@Injectable()
export class ApiAuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(ApiTokenVerifier) private readonly verifier: ApiTokenVerifier,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (
      this.reflector.getAllAndOverride<boolean>(publicRoute, [
        context.getHandler(),
        context.getClass(),
      ]) === true
    )
      return true;

    const request = context.switchToHttp().getRequest<Request>();
    let headers = 0;
    for (let i = 0; i < request.rawHeaders.length; i += 2) {
      if (request.rawHeaders[i]!.toLowerCase() === 'authorization') headers++;
    }
    if (
      headers !== 1 ||
      !this.verifier.accepts(request.headers.authorization)
    ) {
      context
        .switchToHttp()
        .getResponse<Response>()
        .setHeader('WWW-Authenticate', 'Bearer');
      throw new UnauthorizedException();
    }
    return true;
  }
}

@Module({})
export class ApiAuthModule {
  static forRuntime(): DynamicModule {
    return {
      module: ApiAuthModule,
      imports: [ConfigModule],
      providers: [
        {
          provide: ApiTokenVerifier,
          inject: [ConfigService],
          useFactory: runtimeVerifier,
        },
        { provide: APP_GUARD, useClass: ApiAuthGuard },
      ],
    };
  }

  static forE2e(): DynamicModule {
    const token = randomBytes(32).toString('base64url');
    return {
      module: ApiAuthModule,
      providers: [
        { provide: ApiTokenVerifier, useValue: new ApiTokenVerifier(token) },
        { provide: E2E_API_AUTHORIZATION, useValue: `Bearer ${token}` },
        { provide: APP_GUARD, useClass: ApiAuthGuard },
      ],
      exports: [E2E_API_AUTHORIZATION],
    };
  }
}
