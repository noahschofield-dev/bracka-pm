import type { UserSummary } from '../../../shared/user.ts'
import { apiRequest } from '../../lib/api'

export async function listUsers(): Promise<UserSummary[]> {
  return (await apiRequest<{ users: UserSummary[] }>('/api/users')).users
}
