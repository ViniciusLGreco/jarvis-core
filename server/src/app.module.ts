import { Inject, Module, Optional, type DynamicModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ApiAuthModule } from './auth/api-auth.module.js';
import {
  assertE2eBootstrapAuthorization,
  createE2eConfigOptions,
  createRuntimeConfigOptions,
  parseE2eApplicationConfig,
} from './config/application-config.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { KnowledgeModule } from './knowledge/knowledge.module.js';
import { AnswerGenerationModule } from './answer-generation/answer-generation.module.js';

const bootstrapMode = Symbol('application-bootstrap-mode');

// Importing this declaration performs no configuration or connection setup.
@Module({})
export class AppModule {
  constructor(@Optional() @Inject(bootstrapMode) mode?: 'runtime' | 'e2e') {
    if (!mode) throw new Error('APPLICATION_COMPOSITION_REQUIRED');
  }

  static forRuntime(): DynamicModule {
    return {
      module: AppModule,
      providers: [{ provide: bootstrapMode, useValue: 'runtime' }],
      imports: [
        ConfigModule.forRoot(createRuntimeConfigOptions()),
        DatabaseModule.forRuntime(),
        ApiAuthModule.forRuntime(),
        HealthModule,
        KnowledgeModule,
        AnswerGenerationModule,
      ],
    };
  }

  static forE2e(input: unknown, authorization?: unknown): DynamicModule {
    const config = parseE2eApplicationConfig(input);
    assertE2eBootstrapAuthorization(authorization, config);
    return {
      module: AppModule,
      providers: [{ provide: bootstrapMode, useValue: 'e2e' }],
      imports: [
        ConfigModule.forRoot(createE2eConfigOptions(config)),
        DatabaseModule.forE2e(config, authorization),
        ApiAuthModule.forE2e(),
        HealthModule,
        KnowledgeModule,
        AnswerGenerationModule,
      ],
    };
  }
}
