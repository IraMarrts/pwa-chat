import { z } from 'zod'

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const failure = z.object({ error: z.string().trim().min(1) })

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH'
  body?: unknown
  signal?: AbortSignal
  expireOnUnauthorized?: boolean
  onHeaders?: (headers: Headers) => void
}

/** Данные извне получают тип только после проверки схемы вызывающего модуля. */
export async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  {
    method = 'GET',
    body,
    signal,
    expireOnUnauthorized = true,
    onHeaders,
  }: RequestOptions = {},
): Promise<T> {
  const response = await fetch('/api' + path, {
    method,
    signal,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const raw: unknown =
    response.status === 204
      ? undefined
      : await response.json().catch(() => null)
  if (!response.ok) {
    if (response.status === 401 && expireOnUnauthorized && !signal?.aborted)
      window.dispatchEvent(new Event('session-expired'))
    const error = failure.safeParse(raw)
    throw new ApiError(
      response.status,
      error.success ? error.data.error : 'Сервис недоступен',
    )
  }
  const result = schema.safeParse(raw)
  if (!result.success)
    throw new ApiError(response.status, 'Некорректный ответ сервера')
  onHeaders?.(response.headers)
  return result.data
}
