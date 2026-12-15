import { openDatabase } from './db'
import { createService } from './service'

const db = await openDatabase()
const server = createService(db.pool)
server.listen(
  Number(process.env.PORT ?? 3001),
  process.env.HOST ?? '127.0.0.1',
  () => console.log('API готово'),
)
/** Прекращает приём HTTP-соединений, закрывает ресурсы базы и завершает процесс. */
async function stop() {
  server.close()
  await db.close()
  process.exit(0)
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
