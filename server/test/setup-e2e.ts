import { requireE2eContextFromEnvironment } from './support/e2e-context.js';
import { requirePrivateWorkerContext } from '../src/config/application-config.js';

try { requirePrivateWorkerContext(); }
catch { requireE2eContextFromEnvironment(); }
