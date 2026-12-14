import { useEffect, useState } from 'react'
import type { z } from 'zod'
import { request } from '@/shared/api/client'
import { snapshot } from '@/shared/lib/offline/storage'
import { errorText } from '@/shared/lib/errorText'

interface Resource<T> {
  path: string
  owner?: string
  data?: T
  offline?: boolean
  error?: string
}

/** Сменившийся запрос отменяется. Снимки проверяются по той же схеме, что и ответ HTTP. */
export function useResource<T>(
  path: string | null,
  schema: z.ZodType<T>,
  revision: number,
  owner?: string,
) {
  const [result, setResult] = useState<Resource<T>>()
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    const { signal } = controller
    request(path, schema, { signal })
      .then((data) => {
        if (!signal.aborted) setResult({ path, owner, data })
      })
      .catch(async (error: unknown) => {
        if (signal.aborted) return
        if (owner && error instanceof TypeError) {
          const cached = schema.safeParse(
            await snapshot(owner, path).catch(() => undefined),
          )
          if (!signal.aborted)
            setResult(
              cached.success
                ? { path, owner, data: cached.data, offline: true }
                : {
                    path,
                    owner,
                    error: 'Для этого раздела пока нет сохранённых данных.',
                  },
            )
        } else setResult({ path, owner, error: errorText(error) })
      })
    return () => controller.abort()
  }, [path, schema, revision, owner])
  return result?.path === path && result.owner === owner ? result : undefined
}
