import { Controller, Get } from '@nestjs/common';
import { HealthService } from './health.service.js';
import { PublicEndpoint } from '../auth/api-auth.module.js';

@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @PublicEndpoint()
  getHealth(): { status: 'ok' } {
    return this.healthService.getStatus();
  }
}
