import { createServer } from 'vite'

// Use the API so Vite's single-key CLI shortcuts cannot consume approval commands.
try {
  const server = await createServer()
  await server.listen()
  server.printUrls()
  const close = async () => {
    await server.close()
    process.exit(0)
  }
  process.once('SIGINT', () => {
    void close()
  })
  process.once('SIGTERM', () => {
    void close()
  })
} catch {
  console.error(
    'Não foi possível iniciar o desenvolvimento local. Use terminal interativo, porta 5173 livre e API_AUTH_TOKEN_FILE absoluto fora do repositório.',
  )
  process.exit(1)
}
