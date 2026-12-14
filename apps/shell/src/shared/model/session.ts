import { z } from 'zod'

export const accountSchema = z.object({
  id: z.uuid(),
  avatar: z.string().nullable().optional(),
  username: z.string().min(1),
  displayName: z.string().trim().min(1),
})
export type Account = z.infer<typeof accountSchema>

const sessionSchema = z.object({
  account: accountSchema,
  verified: z.int().nonnegative(),
})
export const maxAge = 24 * 60 * 60 * 1000
export function deadlineValid(expiresAt: number) {
  const remaining = expiresAt - Date.now()
  return remaining > 0 && remaining <= maxAge
}

export function activeSession(value: unknown) {
  const result = sessionSchema.safeParse(value)
  if (result.success && deadlineValid(result.data.verified + maxAge))
    return result.data
}
