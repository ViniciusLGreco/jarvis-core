// Deliberately closed in 3.11.3. No Docker, SQL, filesystem or runner imports.
// No argument or environment variable enables execution in this increment.
import { parseArgs } from 'node:util';

const unavailable = 'E2E_ORCHESTRATOR_NOT_OPERATIONAL: orquestrador ainda nao operacional (Etapa 3.11.4).';

try {
  const { values } = parseArgs({
    options: {
      help: { type: 'boolean' },
      'authorize-execution': { type: 'boolean' },
      port: { type: 'string' },
      'timeout-seconds': { type: 'string' },
      'cleanup-on-success': { type: 'boolean' },
    },
    strict: true,
    allowPositionals: false,
  });
  const port = values.port === undefined ? 55433 : Number(values.port);
  const timeout = values['timeout-seconds'] === undefined ? 600 : Number(values['timeout-seconds']);
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 5432 ||
      !Number.isInteger(timeout) || timeout < 60 || timeout > 1800) {
    throw new Error();
  }
  if (values.help) {
    console.log('E2E fechado. Opcoes reservadas: --authorize-execution --port --timeout-seconds --cleanup-on-success --help.');
    console.log(unavailable);
  } else {
    console.error(unavailable);
    process.exitCode = 2;
  }
} catch {
  // Never echo rejected arguments or native errors (they may contain secrets).
  console.error(`E2E_ARGUMENTS_INVALID. ${unavailable}`);
  process.exitCode = 2;
}
