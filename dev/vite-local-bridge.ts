import { readFile, realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, sep } from 'node:path'
import { createInterface } from 'node:readline'
import type { Plugin } from 'vite'
import { createLocalBridge, terminalCommand } from './local-bridge.ts'

export async function readAuthorizedToken(
  file: string | undefined,
  root: string,
): Promise<string> {
  try {
    if (!file || !isAbsolute(file)) throw new Error()
    const path = await realpath(file),
      base = await realpath(root),
      relation = relative(base, path)
    // Vite serves source files. Credentials must live outside that entire tree.
    if (
      !relation ||
      (relation !== '..' &&
        !relation.startsWith(`..${sep}`) &&
        !isAbsolute(relation))
    )
      throw new Error()
    const info = await stat(path)
    if (!info.isFile() || info.size > 1024) throw new Error()
    const token = (await readFile(path, 'utf8')).trim()
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(token)) throw new Error()
    return token
  } catch {
    throw new Error('LOCAL_BRIDGE_CREDENTIAL_FILE_INVALID')
  }
}

export function localBridgePlugin(): Plugin {
  return {
    name: 'jarvis-local-authenticated-bridge',
    apply: 'serve',
    configResolved(config) {
      if (
        config.server.host !== '127.0.0.1' ||
        config.server.port !== 5173 ||
        config.server.strictPort !== true ||
        config.server.cors !== false ||
        config.server.proxy ||
        config.envDir !== false ||
        !Array.isArray(config.envPrefix) ||
        config.envPrefix.length !== 0
      ) {
        throw new Error('LOCAL_BRIDGE_UNSAFE_DEV_CONFIGURATION')
      }
    },
    async configureServer(server) {
      if (!process.stdin.isTTY)
        throw new Error('LOCAL_BRIDGE_INTERACTIVE_TERMINAL_REQUIRED')
      const token = await readAuthorizedToken(
        process.env.API_AUTH_TOKEN_FILE,
        server.config.root,
      )
      const bridge = createLocalBridge({
        token,
        backendPort: 3000,
        origin: `${server.config.server.https ? 'https' : 'http'}://127.0.0.1:5173`,
        notify: (code) =>
          server.config.logger.info(
            `Biblioteca: solicitação ${code}. Confira o código no navegador e digite autorizar ${code}.`,
          ),
      })
      const terminal = createInterface({
        input: process.stdin,
        output: process.stdout,
        terminal: true,
      })
      terminal.on('line', (line) =>
        server.config.logger.info(terminalCommand(bridge, line)),
      )
      terminal.on('close', () => bridge.revoke())
      terminal.on('SIGINT', () => {
        bridge.revoke()
        void server.close()
      })
      server.httpServer?.once('close', () => {
        bridge.revoke()
        terminal.close()
      })
      server.config.logger.info(
        'Biblioteca bloqueada. Comandos: autorizar <código> | revogar. Sessão máxima: 15 minutos.',
      )
      server.middlewares.use((request, response, next) => {
        // Reserve the entire prefix; unrecognized paths never fall through to Vite.
        if ((request.url ?? '').startsWith('/__local')) {
          void bridge.handle(request, response)
          return
        }
        next()
      })
    },
  }
}
